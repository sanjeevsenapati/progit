package actions

import (
	"archive/zip"
	"bytes"
	"context"
	"fmt"
	"io"
	"log"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"sync"
	"time"

	"progit.io/progit/internal/auth"
	"progit.io/progit/internal/config"
	"progit.io/progit/internal/database"
	"progit.io/progit/internal/git"
	"progit.io/progit/internal/packages"
	"progit.io/progit/internal/security"
)

const (
	defaultJobTimeout    = 15 * time.Minute
	maxLogFlushInterval  = 500 * time.Millisecond
	maxStepBufferBytes   = 1024 * 1024
	defaultArtifactName  = "artifact"
)

var (
	cfgMu      sync.RWMutex
	activeCfg  *config.Config
	actionsSem chan struct{}

	runnerMu     sync.Mutex
	runnerCtx    context.Context
	runnerCancel context.CancelFunc
	runnerWg     sync.WaitGroup

	activeCancels sync.Map // runID (int64) -> context.CancelFunc
)

func init() {
	workers := runtime.NumCPU()
	if workers < 2 {
		workers = 2
	}
	if workers > 4 {
		workers = 4
	}
	actionsSem = make(chan struct{}, workers)
}

// Start initializes the built-in CI/CD workflow runner and registers push/PR hooks.
func Start(cfg *config.Config) {
	cfgMu.Lock()
	activeCfg = cfg
	cfgMu.Unlock()

	runnerMu.Lock()
	if runnerCancel == nil {
		runnerCtx, runnerCancel = context.WithCancel(context.Background())
	}
	runnerMu.Unlock()

	database.RegisterWorkflowTrigger(func(repoID int64, event, branch, sha, actor string, prIndex int64) {
		runnerMu.Lock()
		ctx := runnerCtx
		runnerMu.Unlock()
		if ctx != nil && ctx.Err() != nil {
			return
		}
		runnerWg.Add(1)
		defer runnerWg.Done()
		TriggerForEvent(repoID, event, branch, sha, actor, prIndex)
	})
}

// Stop cancels all active CI/CD runs and waits for clean shutdown.
func Stop() {
	database.RegisterWorkflowTrigger(nil)

	runnerMu.Lock()
	cancel := runnerCancel
	runnerCancel = nil
	runnerMu.Unlock()

	if cancel != nil {
		cancel()
	}
	activeCancels.Range(func(_, v any) bool {
		if fn, ok := v.(context.CancelFunc); ok {
			fn()
		}
		return true
	})
	runnerWg.Wait()
}

func currentConfig() *config.Config {
	cfgMu.RLock()
	c := activeCfg
	cfgMu.RUnlock()
	if c == nil {
		return config.App
	}
	return c
}

func repoDiskPath(repo *database.Repository) string {
	cfg := currentConfig()
	root := "repositories"
	if cfg != nil && cfg.Repository.Root != "" {
		root = cfg.Repository.Root
	}
	return filepath.Join(root, repo.OwnerName, repo.Name+".git")
}

func artifactsBaseDir() string {
	cfg := currentConfig()
	base := "data"
	if cfg != nil && cfg.Database.Path != "" {
		base = filepath.Dir(cfg.Database.Path)
	}
	return filepath.Join(base, "actions_artifacts")
}

// DiscoverWorkflows lists and parses .progit/workflows/*.yml and .github/workflows/*.yml at ref.
func DiscoverWorkflows(repoPath, ref string) ([]WorkflowSummary, error) {
	if ref == "" {
		ref = "HEAD"
	}
	dirs := []string{".progit/workflows", ".github/workflows"}
	seen := make(map[string]bool)
	summaries := make([]WorkflowSummary, 0)

	for _, dir := range dirs {
		entries, err := git.GetTreeEntries(repoPath, ref, dir, true)
		if err != nil {
			continue
		}
		for _, entry := range entries {
			if entry.Type != "blob" {
				continue
			}
			lower := strings.ToLower(entry.Name)
			if !strings.HasSuffix(lower, ".yml") && !strings.HasSuffix(lower, ".yaml") {
				continue
			}
			fullPath := dir + "/" + entry.Name
			if seen[fullPath] {
				continue
			}
			seen[fullPath] = true

			rawBytes, err := git.GetRaw(repoPath, ref, fullPath)
			if err != nil {
				continue
			}
			wf, parseErr := ParseWorkflow(fullPath, string(rawBytes))
			if parseErr != nil {
				summaries = append(summaries, WorkflowSummary{
					Name:       entry.Name,
					Path:       fullPath,
					ParseError: parseErr.Error(),
				})
				continue
			}
			triggers := make([]string, 0, len(wf.On))
			for ev := range wf.On {
				triggers = append(triggers, ev)
			}
			summaries = append(summaries, WorkflowSummary{
				Name:     wf.Name,
				Path:     fullPath,
				Triggers: triggers,
				JobCount: len(wf.Jobs),
			})
		}
	}
	return summaries, nil
}

// TriggerForEvent discovers matching repository workflows for event/branch and queues runs.
func TriggerForEvent(repoID int64, event, branch, sha, actor string, prIndex int64) {
	if database.DB == nil {
		return
	}
	repo, err := database.GetRepositoryByID(repoID)
	if err != nil || repo == nil || repo.IsArchived || !repo.EnableActions {
		return
	}
	if branch == "" {
		branch = repo.DefaultBranch
		if branch == "" {
			branch = "main"
		}
	}
	repoPath := repoDiskPath(repo)
	commitMsg := ""
	if sha == "" {
		if commits, err := git.GetCommits(repoPath, branch, 1, 0); err == nil && len(commits) > 0 {
			sha = commits[0].SHA
			commitMsg = commits[0].Message
		}
	} else if commits, err := git.GetCommits(repoPath, sha, 1, 0); err == nil && len(commits) > 0 {
		commitMsg = commits[0].Message
	}
	if sha == "" {
		return
	}

	summaries, err := DiscoverWorkflows(repoPath, sha)
	if err != nil || len(summaries) == 0 {
		return
	}

	for _, s := range summaries {
		if s.ParseError != "" {
			continue
		}
		rawBytes, err := git.GetRaw(repoPath, sha, s.Path)
		if err != nil {
			continue
		}
		wf, err := ParseWorkflow(s.Path, string(rawBytes))
		if err != nil || !wf.MatchesEvent(event, branch) {
			continue
		}
		if _, err := enqueueWorkflowRun(repo, wf, event, branch, sha, commitMsg, actor, prIndex); err != nil {
			log.Printf("[Actions] Failed to queue workflow %s for %s/%s: %v", s.Path, repo.OwnerName, repo.Name, err)
		}
	}
}

// DispatchWorkflow manually triggers a workflow on a specific branch.
func DispatchWorkflow(repo *database.Repository, workflowPath, branch, actor string) (*database.WorkflowRun, error) {
	if repo == nil {
		return nil, fmt.Errorf("repository required")
	}
	if repo.IsArchived {
		return nil, fmt.Errorf("repository is archived")
	}
	if branch == "" {
		branch = repo.DefaultBranch
		if branch == "" {
			branch = "main"
		}
	}

	repoPath := repoDiskPath(repo)
	commits, err := git.GetCommits(repoPath, branch, 1, 0)
	if err != nil || len(commits) == 0 {
		return nil, fmt.Errorf("branch %q has no commits", branch)
	}
	sha := commits[0].SHA
	commitMsg := commits[0].Message

	rawBytes, err := git.GetRaw(repoPath, sha, workflowPath)
	if err != nil {
		return nil, fmt.Errorf("workflow file %q not found on branch %q", workflowPath, branch)
	}
	wf, err := ParseWorkflow(workflowPath, string(rawBytes))
	if err != nil {
		return nil, err
	}
	return enqueueWorkflowRun(repo, wf, "workflow_dispatch", branch, sha, commitMsg, actor, 0)
}

// RerunWorkflow re-executes a previous run using its commit SHA and workflow path.
func RerunWorkflow(repo *database.Repository, oldRun *database.WorkflowRun, actor string) (*database.WorkflowRun, error) {
	if repo == nil || oldRun == nil {
		return nil, fmt.Errorf("repository and run required")
	}
	repoPath := repoDiskPath(repo)
	ref := oldRun.HeadSHA
	if ref == "" {
		ref = oldRun.Branch
	}
	rawBytes, err := git.GetRaw(repoPath, ref, oldRun.WorkflowPath)
	if err != nil {
		return nil, fmt.Errorf("workflow %q not found at %s", oldRun.WorkflowPath, ref)
	}
	wf, err := ParseWorkflow(oldRun.WorkflowPath, string(rawBytes))
	if err != nil {
		return nil, err
	}
	return enqueueWorkflowRun(repo, wf, oldRun.Event, oldRun.Branch, oldRun.HeadSHA, oldRun.CommitMessage, actor, oldRun.PRIndex)
}

// CancelRun cancels a queued or in-progress workflow run.
func CancelRun(runID int64) bool {
	if fn, ok := activeCancels.Load(runID); ok {
		if cancel, valid := fn.(context.CancelFunc); valid {
			cancel()
		}
	}
	_ = database.UpdateWorkflowRunStatus(runID, "completed", "cancelled")
	return true
}

func enqueueWorkflowRun(repo *database.Repository, wf *WorkflowSpec, event, branch, sha, commitMsg, actor string, prIndex int64) (*database.WorkflowRun, error) {
	orderedJobs, err := wf.OrderJobs()
	if err != nil {
		return nil, err
	}

	run, err := database.CreateWorkflowRun(repo.ID, wf.Name, wf.Path, event, branch, sha, commitMsg, actor, prIndex)
	if err != nil {
		return nil, err
	}

	jobRecords := make(map[string]*database.WorkflowJob, len(orderedJobs))
	stepRecords := make(map[string][]*database.WorkflowStep, len(orderedJobs))
	for _, jobSpec := range orderedJobs {
		jobRec, err := database.CreateWorkflowJob(run.ID, repo.ID, jobSpec.Key, jobSpec.Name)
		if err != nil {
			return nil, err
		}
		jobRecords[jobSpec.Key] = jobRec
		for idx, stepSpec := range jobSpec.Steps {
			cmdLabel := stepSpec.Uses
			if cmdLabel == "" {
				cmdLabel = stepSpec.Run
			}
			stepRec, err := database.CreateWorkflowStep(jobRec.ID, run.ID, idx+1, stepSpec.Name, cmdLabel)
			if err != nil {
				return nil, err
			}
			stepRecords[jobSpec.Key] = append(stepRecords[jobSpec.Key], stepRec)
		}
	}

	runnerMu.Lock()
	parentCtx := runnerCtx
	if parentCtx == nil {
		parentCtx = context.Background()
	}
	runnerMu.Unlock()

	runCtx, cancel := context.WithCancel(parentCtx)
	activeCancels.Store(run.ID, cancel)

	runnerWg.Add(1)
	go func() {
		defer runnerWg.Done()
		defer activeCancels.Delete(run.ID)
		defer cancel()

		executeRun(runCtx, repo, wf, orderedJobs, run, jobRecords, stepRecords)
	}()

	return run, nil
}

func executeRun(
	ctx context.Context,
	repo *database.Repository,
	wf *WorkflowSpec,
	orderedJobs []*JobSpec,
	run *database.WorkflowRun,
	jobRecords map[string]*database.WorkflowJob,
	stepRecords map[string][]*database.WorkflowStep,
) {
	select {
	case actionsSem <- struct{}{}:
		defer func() { <-actionsSem }()
	case <-ctx.Done():
		_ = database.UpdateWorkflowRunStatus(run.ID, "completed", "cancelled")
		return
	}

	if ctx.Err() != nil {
		_ = database.UpdateWorkflowRunStatus(run.ID, "completed", "cancelled")
		return
	}

	_ = database.UpdateWorkflowRunStatus(run.ID, "in_progress", "")

	repoPath := repoDiskPath(repo)
	absRepoPath, err := filepath.Abs(repoPath)
	if err == nil {
		repoPath = absRepoPath
	}

	workDir, err := os.MkdirTemp("", fmt.Sprintf("progit-action-%d-*", run.ID))
	if err != nil {
		_ = database.UpdateWorkflowRunStatus(run.ID, "completed", "failure")
		return
	}
	defer os.RemoveAll(workDir)

	// Fast local checkout of the exact commit SHA into isolated temp workspace
	checkoutLog, checkoutErr := checkoutWorkspace(ctx, repoPath, workDir, run.Branch, run.HeadSHA)

	secrets, _ := database.GetDecryptedRepoSecrets(repo.ID)
	jobUserID := repo.OwnerID
	if actorUser, uErr := database.GetUserByUsername(run.Actor); uErr == nil && actorUser != nil {
		jobUserID = actorUser.ID
	}
	jobToken := auth.IssueEphemeralJobToken(jobUserID, 1*time.Hour)
	if jobToken != "" {
		defer auth.RevokeEphemeralJobToken(jobToken)
	}
	progitRegistry, progitRegistryScheme := currentRegistryEndpoint()

	secretValues := make([]string, 0, len(secrets)+1)
	if len(jobToken) >= 3 {
		secretValues = append(secretValues, jobToken)
	}
	for _, v := range secrets {
		if len(v) >= 3 {
			secretValues = append(secretValues, v)
		}
	}

	jobOutcomes := make(map[string]string, len(orderedJobs))
	runFailed := false
	runCancelled := false

	for _, jobSpec := range orderedJobs {
		jobRec := jobRecords[jobSpec.Key]
		steps := stepRecords[jobSpec.Key]

		if ctx.Err() != nil {
			runCancelled = true
			_ = database.UpdateWorkflowJobStatus(jobRec.ID, "completed", "cancelled")
			for _, s := range steps {
				_ = database.UpdateWorkflowStepStatus(s.ID, "completed", "cancelled")
			}
			continue
		}

		// Verify `needs` dependencies succeeded
		depsOK := true
		for _, dep := range jobSpec.Needs {
			if jobOutcomes[dep] != "success" {
				depsOK = false
				break
			}
		}

		baseCtx := buildExpressionContext(repo, run, wf.Env, jobSpec.Env, nil, secrets, progitRegistry, progitRegistryScheme, jobToken)
		if !depsOK || !evalIfCondition(jobSpec.If, baseCtx, !runFailed) {
			jobOutcomes[jobSpec.Key] = "skipped"
			_ = database.UpdateWorkflowJobStatus(jobRec.ID, "completed", "skipped")
			for _, s := range steps {
				_ = database.UpdateWorkflowStepStatus(s.ID, "completed", "skipped")
			}
			continue
		}

		if checkoutErr != nil {
			_ = database.UpdateWorkflowJobStatus(jobRec.ID, "in_progress", "")
			if len(steps) > 0 {
				_ = database.SetWorkflowStepLog(steps[0].ID, maskSecrets(checkoutLog+"\nCheckout error: "+checkoutErr.Error()+"\n", secretValues))
				_ = database.UpdateWorkflowStepStatus(steps[0].ID, "completed", "failure")
			}
			_ = database.UpdateWorkflowJobStatus(jobRec.ID, "completed", "failure")
			jobOutcomes[jobSpec.Key] = "failure"
			runFailed = true
			continue
		}

		_ = database.UpdateWorkflowJobStatus(jobRec.ID, "in_progress", "")

		jobTimeout := time.Duration(jobSpec.TimeoutMinutes) * time.Minute
		if jobTimeout <= 0 {
			jobTimeout = defaultJobTimeout
		}
		jobCtx, jobCancel := context.WithTimeout(ctx, jobTimeout)

		var jc *jobContainerSession
		containerInitNote := ""
		if containerImg := strings.TrimSpace(interpolateExpr(jobSpec.Container, baseCtx, secrets)); containerImg != "" {
			var pullOut bytes.Buffer
			startedJC, cErr := startJobContainer(jobCtx, containerImg, workDir, run.ID, jobSpec.Key, &pullOut)
			if cErr != nil {
				if len(steps) > 0 {
					msg := maskSecrets(pullOut.String()+"\nContainer start failed: "+cErr.Error()+"\n", secretValues)
					_ = database.SetWorkflowStepLog(steps[0].ID, msg)
					_ = database.UpdateWorkflowStepStatus(steps[0].ID, "completed", "failure")
					for k := 1; k < len(steps); k++ {
						_ = database.UpdateWorkflowStepStatus(steps[k].ID, "completed", "skipped")
					}
				}
				_ = database.UpdateWorkflowJobStatus(jobRec.ID, "completed", "failure")
				jobOutcomes[jobSpec.Key] = "failure"
				runFailed = true
				jobCancel()
				continue
			}
			jc = startedJC
			_ = database.SetWorkflowJobRunner(jobRec.ID, jc.runnerLabel)
			containerInitNote = pullOut.String()
		}

		jobFailed := false
		for i, stepSpec := range jobSpec.Steps {
			stepRec := steps[i]
			if ctx.Err() != nil {
				runCancelled = true
				_ = database.UpdateWorkflowStepStatus(stepRec.ID, "completed", "cancelled")
				continue
			}

			stepCtxVars := buildExpressionContext(repo, run, wf.Env, jobSpec.Env, stepSpec.Env, secrets, progitRegistry, progitRegistryScheme, jobToken)
			if !evalIfCondition(stepSpec.If, stepCtxVars, !jobFailed) {
				_ = database.UpdateWorkflowStepStatus(stepRec.ID, "completed", "skipped")
				continue
			}

			note := checkoutLog
			if i == 0 && containerInitNote != "" {
				note = containerInitNote + note
			}

			_ = database.UpdateWorkflowStepStatus(stepRec.ID, "in_progress", "")
			stepErr := runSingleStep(jobCtx, jc, workDir, repoPath, repo, run, &stepSpec, stepRec, stepCtxVars, secrets, secretValues, note)
			if stepErr != nil {
				if ctx.Err() != nil {
					runCancelled = true
					_ = database.UpdateWorkflowStepStatus(stepRec.ID, "completed", "cancelled")
					jobFailed = true
					break
				}
				if stepSpec.ContinueOnError {
					_ = database.UpdateWorkflowStepStatus(stepRec.ID, "completed", "failure")
				} else {
					_ = database.UpdateWorkflowStepStatus(stepRec.ID, "completed", "failure")
					jobFailed = true
					// Mark remaining steps skipped
					for k := i + 1; k < len(steps); k++ {
						_ = database.UpdateWorkflowStepStatus(steps[k].ID, "completed", "skipped")
					}
					break
				}
			} else {
				_ = database.UpdateWorkflowStepStatus(stepRec.ID, "completed", "success")
			}
		}
		if jc != nil {
			jc.cleanup()
		}
		jobCancel()

		if runCancelled {
			jobOutcomes[jobSpec.Key] = "cancelled"
			_ = database.UpdateWorkflowJobStatus(jobRec.ID, "completed", "cancelled")
		} else if jobFailed {
			jobOutcomes[jobSpec.Key] = "failure"
			runFailed = true
			_ = database.UpdateWorkflowJobStatus(jobRec.ID, "completed", "failure")
		} else {
			jobOutcomes[jobSpec.Key] = "success"
			_ = database.UpdateWorkflowJobStatus(jobRec.ID, "completed", "success")
		}
	}

	switch {
	case runCancelled || ctx.Err() != nil:
		_ = database.UpdateWorkflowRunStatus(run.ID, "completed", "cancelled")
	case runFailed:
		_ = database.UpdateWorkflowRunStatus(run.ID, "completed", "failure")
	default:
		_ = database.UpdateWorkflowRunStatus(run.ID, "completed", "success")
	}
}

func checkoutWorkspace(ctx context.Context, repoPath, workDir, branch, sha string) (string, error) {
	cloneCmd := exec.CommandContext(ctx, "git", "-c", "maintenance.autoDetach=false", "clone", "--quiet", "--no-checkout", repoPath, workDir)
	git.ConfigureGitCmd(cloneCmd)
	var out bytes.Buffer
	cloneCmd.Stdout = &out
	cloneCmd.Stderr = &out
	if err := cloneCmd.Run(); err != nil {
		return out.String(), fmt.Errorf("git clone failed: %w", err)
	}

	target := sha
	if target == "" {
		target = branch
	}
	if target == "" {
		target = "HEAD"
	}

	chkCmd := exec.CommandContext(ctx, "git", "-C", workDir, "checkout", "-q", "--detach", target)
	git.ConfigureGitCmd(chkCmd)
	chkCmd.Stdout = &out
	chkCmd.Stderr = &out
	if err := chkCmd.Run(); err != nil {
		return out.String(), fmt.Errorf("git checkout %s failed: %w", target, err)
	}
	return fmt.Sprintf("Checked out %s (%s) into isolated workspace\n", branch, sha), nil
}

func runSingleStep(
	ctx context.Context,
	jc *jobContainerSession,
	workDir, repoPath string,
	repo *database.Repository,
	run *database.WorkflowRun,
	step *StepSpec,
	stepRec *database.WorkflowStep,
	ctxVars map[string]string,
	secrets map[string]string,
	secretValues []string,
	checkoutSummary string,
) error {
	// 1. Built-in actions (`uses:`)
	usesLower := strings.ToLower(strings.TrimSpace(step.Uses))
	if usesLower != "" {
		switch {
		case strings.HasPrefix(usesLower, "actions/checkout"):
			logMsg := fmt.Sprintf("Syncing repository %s/%s at ref refs/heads/%s (%s)\n%s",
				repo.OwnerName, repo.Name, run.Branch, run.HeadSHA, checkoutSummary)
			_ = database.SetWorkflowStepLog(stepRec.ID, maskSecrets(logMsg, secretValues))
			return nil

		case strings.HasPrefix(usesLower, "actions/upload-artifact"):
			name := interpolateExpr(step.With["name"], ctxVars, secrets)
			if name == "" {
				name = defaultArtifactName
			}
			relPath := interpolateExpr(step.With["path"], ctxVars, secrets)
			if relPath == "" {
				return fmt.Errorf("upload-artifact requires with.path")
			}
			artPath, size, logMsg, err := packageUploadArtifact(run.ID, repo.ID, workDir, name, relPath)
			_ = database.SetWorkflowStepLog(stepRec.ID, maskSecrets(logMsg, secretValues))
			if err != nil {
				return err
			}
			_, err = database.CreateWorkflowArtifact(run.ID, repo.ID, filepath.Base(artPath), artPath, size)
			return err

		case strings.HasPrefix(usesLower, "progit/deploy-pages"):
			srcRel := interpolateExpr(step.With["path"], ctxVars, secrets)
			if srcRel == "" {
				srcRel = "dist"
			}
			targetBranch := interpolateExpr(step.With["branch"], ctxVars, secrets)
			if targetBranch == "" {
				targetBranch = "gh-pages"
			}
			logMsg, err := deployDirectoryToPages(ctx, workDir, repoPath, repo, run, srcRel, targetBranch)
			_ = database.SetWorkflowStepLog(stepRec.ID, maskSecrets(logMsg, secretValues))
			return err

		case strings.HasPrefix(usesLower, "progit/ssh-deploy"),
			strings.HasPrefix(usesLower, "progit/scp-deploy"),
			strings.HasPrefix(usesLower, "progit/ansible-deploy"):
			lw := &liveStepLogger{stepID: stepRec.ID, secretValues: secretValues, stopCh: make(chan struct{})}
			lw.startFlusher()
			runRef := &databaseRunRef{ID: run.ID, Owner: repo.OwnerName, Repo: repo.Name}
			err := runSSHDeployAction(ctx, workDir, runRef, step, ctxVars, secrets, lw)
			lw.stopAndFlush(err)
			return err

		case strings.HasPrefix(usesLower, "progit/container-deploy"):
			lw := &liveStepLogger{stepID: stepRec.ID, secretValues: secretValues, stopCh: make(chan struct{})}
			lw.startFlusher()
			runRef := &databaseRunRef{ID: run.ID, Owner: repo.OwnerName, Repo: repo.Name}
			err := runContainerDeployAction(ctx, workDir, runRef, step, ctxVars, secrets, lw)
			lw.stopAndFlush(err)
			return err

		case strings.HasPrefix(usesLower, "progit/k8s-deploy"):
			lw := &liveStepLogger{stepID: stepRec.ID, secretValues: secretValues, stopCh: make(chan struct{})}
			lw.startFlusher()
			err := runKubernetesDeployAction(ctx, workDir, step, ctxVars, secrets, lw)
			lw.stopAndFlush(err)
			return err

		case strings.HasPrefix(usesLower, "progit/publish-package"),
			strings.HasPrefix(usesLower, "progit/artifactory-push"),
			strings.HasPrefix(usesLower, "progit/maven-deploy"):
			lw := &liveStepLogger{stepID: stepRec.ID, secretValues: secretValues, stopCh: make(chan struct{})}
			lw.startFlusher()
			err := runPublishPackageAction(ctx, workDir, repo, run, step, ctxVars, secrets, lw)
			lw.stopAndFlush(err)
			return err

		case strings.HasPrefix(usesLower, "progit/secret-scan"),
			strings.HasPrefix(usesLower, "progit/leak-scan"),
			strings.HasPrefix(usesLower, "progit/security-scan"):
			lw := &liveStepLogger{stepID: stepRec.ID, secretValues: secretValues, stopCh: make(chan struct{})}
			lw.startFlusher()
			err := runSecretScanAction(workDir, repo, run, step, ctxVars, secrets, lw)
			lw.stopAndFlush(err)
			return err

		default:
			msg := fmt.Sprintf("Unsupported external action %q — use a shell `run:` step or built-in action (actions/checkout, actions/upload-artifact, progit/deploy-pages, progit/ssh-deploy, progit/container-deploy, progit/k8s-deploy, progit/publish-package, progit/secret-scan).\n", step.Uses)
			_ = database.SetWorkflowStepLog(stepRec.ID, msg)
			return fmt.Errorf("unsupported action: %s", step.Uses)
		}
	}

	// 2. Shell command (`run:`)
	script := interpolateExpr(step.Run, ctxVars, secrets)
	if strings.TrimSpace(script) == "" {
		_ = database.SetWorkflowStepLog(stepRec.ID, "(no command specified)\n")
		return nil
	}

	execDir := workDir
	containerRelDir := "."
	if step.WorkingDirectory != "" {
		subDir := interpolateExpr(step.WorkingDirectory, ctxVars, secrets)
		joined := filepath.Clean(filepath.Join(workDir, subDir))
		rel, err := filepath.Rel(workDir, joined)
		if err != nil || strings.HasPrefix(rel, "..") {
			_ = database.SetWorkflowStepLog(stepRec.ID, "Error: working-directory escapes workspace bounds\n")
			return fmt.Errorf("invalid working-directory")
		}
		execDir = joined
		containerRelDir = filepath.ToSlash(rel)
	}

	lw := &liveStepLogger{
		stepID:       stepRec.ID,
		secretValues: secretValues,
		stopCh:       make(chan struct{}),
	}

	if jc != nil {
		lw.startFlusher()
		err := execInJobContainer(ctx, jc, containerRelDir, ctxVars, step.Shell, script, lw)
		lw.stopAndFlush(err)
		return err
	}

	var cmd *exec.Cmd
	if runtime.GOOS == "windows" {
		if strings.EqualFold(step.Shell, "bash") || strings.EqualFold(step.Shell, "sh") {
			cmd = exec.CommandContext(ctx, step.Shell, "-e", "-c", script)
		} else {
			cmd = exec.CommandContext(ctx, "cmd", "/C", script)
		}
	} else {
		shellBin := "/bin/sh"
		if step.Shell != "" {
			shellBin = step.Shell
		} else if _, err := exec.LookPath("bash"); err == nil {
			shellBin = "bash"
		}
		cmd = exec.CommandContext(ctx, shellBin, "-e", "-c", script)
	}
	git.ConfigureGitCmd(cmd)
	cmd.Dir = execDir
	cmd.Env = buildCmdEnv(ctxVars, workDir)

	cmd.Stdout = lw
	cmd.Stderr = lw
	lw.startFlusher()

	err := cmd.Run()
	lw.stopAndFlush(err)
	return err
}

type jobContainerSession struct {
	runtimeBin    string
	containerName string
	image         string
	runnerLabel   string
	workDir       string
}

func detectContainerRuntime() (string, error) {
	for _, candidate := range []string{"podman", "docker"} {
		if path, err := exec.LookPath(candidate); err == nil && path != "" {
			return candidate, nil
		}
	}
	return "", fmt.Errorf("neither podman nor docker CLI found on host for containerized job execution")
}

func sanitizeContainerNamePart(s string) string {
	return strings.Map(func(r rune) rune {
		if (r >= 'a' && r <= 'z') || (r >= 'A' && r <= 'Z') || (r >= '0' && r <= '9') || r == '-' || r == '_' {
			return r
		}
		return '-'
	}, s)
}

func qualifyContainerImage(image string) string {
	parts := strings.Split(image, "/")
	if len(parts) == 1 {
		return "docker.io/library/" + image
	}
	if !strings.Contains(parts[0], ".") && !strings.Contains(parts[0], ":") && parts[0] != "localhost" {
		return "docker.io/" + image
	}
	return image
}

func startJobContainer(ctx context.Context, image, workDir string, runID int64, jobKey string, out io.Writer) (*jobContainerSession, error) {
	image = strings.TrimSpace(image)
	if image == "" || strings.HasPrefix(image, "-") || strings.ContainsAny(image, " \t\r\n") {
		return nil, fmt.Errorf("invalid container image %q", image)
	}

	rt, err := detectContainerRuntime()
	if err != nil {
		return nil, err
	}
	qualifiedImage := qualifyContainerImage(image)

	inspectCmd := exec.CommandContext(ctx, rt, "image", "inspect", qualifiedImage)
	if err := inspectCmd.Run(); err != nil {
		fmt.Fprintf(out, "[container] Pulling image %s using %s...\n", qualifiedImage, rt)
		pullCmd := exec.CommandContext(ctx, rt, "pull", qualifiedImage)
		pullCmd.Stdout = out
		pullCmd.Stderr = out
		if pullErr := pullCmd.Run(); pullErr != nil {
			return nil, fmt.Errorf("failed to pull image %s: %w", qualifiedImage, pullErr)
		}
	} else {
		fmt.Fprintf(out, "[container] Using cached image %s (%s)\n", qualifiedImage, rt)
	}

	cname := fmt.Sprintf("progit-act-%d-%s-%d", runID, sanitizeContainerNamePart(jobKey), time.Now().UnixNano()%100000)
	runCmd := exec.CommandContext(ctx, rt,
		"run", "-d", "--rm",
		"--name", cname,
		"-v", workDir+":/workspace:Z",
		"-w", "/workspace",
		"--entrypoint", "",
		qualifiedImage,
		"sh", "-c", "trap 'exit 0' TERM INT; while true; do sleep 30; done",
	)
	var runOut bytes.Buffer
	runCmd.Stdout = &runOut
	runCmd.Stderr = &runOut
	if err := runCmd.Run(); err != nil {
		return nil, fmt.Errorf("failed to start container %s: %v (%s)", image, err, strings.TrimSpace(runOut.String()))
	}

	fmt.Fprintf(out, "[container] Started ephemeral build container %s\n", cname)
	return &jobContainerSession{
		runtimeBin:    rt,
		containerName: cname,
		image:         image,
		runnerLabel:   fmt.Sprintf("%s (%s)", image, rt),
		workDir:       workDir,
	}, nil
}

func execInJobContainer(ctx context.Context, jc *jobContainerSession, relDir string, ctxVars map[string]string, shell, script string, out io.Writer) error {
	envFile, err := os.CreateTemp("", "progit-act-env-*")
	if err != nil {
		return err
	}
	envPath := envFile.Name()
	_ = os.Chmod(envPath, 0600)
	defer os.Remove(envPath)

	var multilineArgs []string
	var envBuf strings.Builder
	envBuf.WriteString("GITHUB_WORKSPACE=/workspace\n")
	envBuf.WriteString("PROGIT_WORKSPACE=/workspace\n")
	for k, v := range ctxVars {
		if strings.ContainsAny(k, "=\r\n\x00") {
			continue
		}
		if strings.ContainsAny(v, "\r\n") {
			multilineArgs = append(multilineArgs, "-e", k+"="+v)
		} else {
			envBuf.WriteString(k)
			envBuf.WriteByte('=')
			envBuf.WriteString(v)
			envBuf.WriteByte('\n')
		}
	}
	if _, err := envFile.WriteString(envBuf.String()); err != nil {
		_ = envFile.Close()
		return err
	}
	_ = envFile.Close()

	containerCwd := "/workspace"
	if relDir != "" && relDir != "." {
		containerCwd = "/workspace/" + strings.TrimPrefix(relDir, "/")
	}

	shellBin := "sh"
	if strings.TrimSpace(shell) != "" {
		shellBin = strings.TrimSpace(shell)
	}

	args := []string{"exec", "-w", containerCwd, "--env-file", envPath}
	args = append(args, multilineArgs...)
	args = append(args, jc.containerName, shellBin, "-e", "-c", script)

	cmd := exec.CommandContext(ctx, jc.runtimeBin, args...)
	git.ConfigureGitCmd(cmd)
	cmd.Stdout = out
	cmd.Stderr = out
	return cmd.Run()
}

func (jc *jobContainerSession) cleanup() {
	cleanCtx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()
	_ = exec.CommandContext(cleanCtx, jc.runtimeBin, "rm", "-f", jc.containerName).Run()
}

func packageUploadArtifact(runID, repoID int64, workDir, name, relPath string) (string, int64, string, error) {
	cleanRel := filepath.Clean(relPath)
	srcPath := filepath.Join(workDir, cleanRel)
	relCheck, err := filepath.Rel(workDir, srcPath)
	if err != nil || strings.HasPrefix(relCheck, "..") {
		return "", 0, "Error: artifact path escapes workspace\n", fmt.Errorf("invalid artifact path")
	}
	info, err := os.Stat(srcPath)
	if err != nil {
		return "", 0, fmt.Sprintf("Artifact path %q not found: %v\n", relPath, err), err
	}

	safeName := strings.Map(func(r rune) rune {
		if (r >= 'a' && r <= 'z') || (r >= 'A' && r <= 'Z') || (r >= '0' && r <= '9') || r == '-' || r == '_' || r == '.' {
			return r
		}
		return '_'
	}, name)
	if safeName == "" {
		safeName = defaultArtifactName
	}

	destDir := filepath.Join(artifactsBaseDir(), fmt.Sprintf("run_%d", runID))
	if err := os.MkdirAll(destDir, 0750); err != nil {
		return "", 0, err.Error() + "\n", err
	}
	zipPath := filepath.Join(destDir, safeName+".zip")
	f, err := os.Create(zipPath)
	if err != nil {
		return "", 0, err.Error() + "\n", err
	}
	zw := zip.NewWriter(f)

	fileCount := 0
	walkErr := filepath.Walk(srcPath, func(p string, fi os.FileInfo, werr error) error {
		if werr != nil {
			return werr
		}
		if fi.IsDir() {
			return nil
		}
		arcName := fi.Name()
		if info.IsDir() {
			r, _ := filepath.Rel(srcPath, p)
			arcName = filepath.ToSlash(r)
		}
		hdr, err := zip.FileInfoHeader(fi)
		if err != nil {
			return err
		}
		hdr.Name = arcName
		hdr.Method = zip.Deflate
		w, err := zw.CreateHeader(hdr)
		if err != nil {
			return err
		}
		in, err := os.Open(p)
		if err != nil {
			return err
		}
		_, copyErr := io.Copy(w, in)
		_ = in.Close()
		fileCount++
		return copyErr
	})
	_ = zw.Close()
	_ = f.Close()
	if walkErr != nil || fileCount == 0 {
		_ = os.Remove(zipPath)
		if walkErr == nil {
			walkErr = fmt.Errorf("no files matched artifact path %q", relPath)
		}
		return "", 0, walkErr.Error() + "\n", walkErr
	}
	st, _ := os.Stat(zipPath)
	size := int64(0)
	if st != nil {
		size = st.Size()
	}
	msg := fmt.Sprintf("Packaged %d file(s) from %q into artifact %s.zip (%d bytes)\n", fileCount, relPath, safeName, size)
	return zipPath, size, msg, nil
}

func deployDirectoryToPages(
	ctx context.Context,
	workDir, bareRepoPath string,
	repo *database.Repository,
	run *database.WorkflowRun,
	srcRel, targetBranch string,
) (string, error) {
	srcDir := filepath.Clean(filepath.Join(workDir, srcRel))
	relCheck, err := filepath.Rel(workDir, srcDir)
	if err != nil || strings.HasPrefix(relCheck, "..") {
		return "Error: pages source directory escapes workspace\n", fmt.Errorf("invalid pages source")
	}
	if st, err := os.Stat(srcDir); err != nil || !st.IsDir() {
		return fmt.Sprintf("Pages source directory %q not found\n", srcRel), fmt.Errorf("pages dir missing")
	}

	tmpIdx, err := os.CreateTemp("", "progit-pages-idx-*")
	if err != nil {
		return err.Error() + "\n", err
	}
	tmpIdxPath := tmpIdx.Name()
	_ = tmpIdx.Close()
	_ = os.Remove(tmpIdxPath)
	defer os.Remove(tmpIdxPath)

	env := append(os.Environ(),
		"GIT_DIR="+bareRepoPath,
		"GIT_WORK_TREE="+srcDir,
		"GIT_INDEX_FILE="+tmpIdxPath,
	)

	addCmd := exec.CommandContext(ctx, "git", "add", "--all")
	addCmd.Env = env
	if out, err := addCmd.CombinedOutput(); err != nil {
		return string(out) + "\n", err
	}

	treeCmd := exec.CommandContext(ctx, "git", "write-tree")
	treeCmd.Env = env
	treeOut, err := treeCmd.Output()
	if err != nil {
		return string(treeOut) + "\n", err
	}
	treeSHA := strings.TrimSpace(string(treeOut))

	commitArgs := []string{"commit-tree", treeSHA, "-m", fmt.Sprintf("Deploy ProGit Pages from %s (%s)", run.Branch, run.HeadSHA[:minLen(len(run.HeadSHA), 7)])}
	parentCmd := exec.CommandContext(ctx, "git", "rev-parse", "--verify", "refs/heads/"+targetBranch)
	parentCmd.Env = env
	if pOut, pErr := parentCmd.Output(); pErr == nil {
		parentSHA := strings.TrimSpace(string(pOut))
		if parentSHA != "" {
			commitArgs = append(commitArgs, "-p", parentSHA)
		}
	}

	commitCmd := exec.CommandContext(ctx, "git", commitArgs...)
	commitCmd.Env = append(env,
		"GIT_AUTHOR_NAME=ProGit Actions",
		"GIT_AUTHOR_EMAIL=actions@progit.local",
		"GIT_COMMITTER_NAME=ProGit Actions",
		"GIT_COMMITTER_EMAIL=actions@progit.local",
	)
	commitOut, err := commitCmd.CombinedOutput()
	if err != nil {
		return string(commitOut) + "\n", err
	}
	newCommitSHA := strings.TrimSpace(string(commitOut))

	refCmd := exec.CommandContext(ctx, "git", "update-ref", "refs/heads/"+targetBranch, newCommitSHA)
	refCmd.Env = env
	if out, err := refCmd.CombinedOutput(); err != nil {
		return string(out) + "\n", err
	}

	if database.DB != nil {
		_, _ = database.DB.Exec(`UPDATE repositories SET enable_pages = 1, pages_branch = ?, pages_folder = '/' WHERE id = ?`, targetBranch, repo.ID)
	}

	return fmt.Sprintf("Published %s to branch %q at commit %s and enabled ProGit Pages (/pages/%s/%s/)\n",
		srcRel, targetBranch, newCommitSHA[:minLen(len(newCommitSHA), 7)], repo.OwnerName, repo.Name), nil
}

func minLen(a, b int) int {
	if a < b {
		return a
	}
	return b
}

func currentRegistryEndpoint() (hostPort, scheme string) {
	cfg := currentConfig()
	if cfg == nil {
		return "localhost:3000", "http"
	}
	scheme = strings.ToLower(cfg.Server.Protocol)
	if scheme == "" {
		scheme = "http"
	}
	if u, err := url.Parse(cfg.Server.RootURL); err == nil && u.Host != "" {
		if u.Scheme != "" {
			scheme = u.Scheme
		}
		return u.Host, scheme
	}
	port := cfg.Server.HTTPPort
	if scheme == "https" {
		port = cfg.Server.HTTPSPort
	}
	domain := cfg.Server.Domain
	if domain == "" {
		domain = "localhost"
	}
	return fmt.Sprintf("%s:%d", domain, port), scheme
}

func buildExpressionContext(
	repo *database.Repository,
	run *database.WorkflowRun,
	wfEnv, jobEnv, stepEnv map[string]string,
	secrets map[string]string,
	progitRegistry, progitRegistryScheme, jobToken string,
) map[string]string {
	pkgBase := fmt.Sprintf("%s://%s/api/v1/packages/%s", progitRegistryScheme, progitRegistry, repo.OwnerName)
	m := map[string]string{
		"CI":                       "true",
		"PROGIT":                   "true",
		"PROGIT_OWNER":             repo.OwnerName,
		"PROGIT_REPO":              repo.Name,
		"PROGIT_REPOSITORY":        repo.OwnerName + "/" + repo.Name,
		"PROGIT_SHA":               run.HeadSHA,
		"PROGIT_REF":               "refs/heads/" + run.Branch,
		"PROGIT_BRANCH":            run.Branch,
		"PROGIT_EVENT":             run.Event,
		"PROGIT_RUN_ID":            fmt.Sprintf("%d", run.ID),
		"PROGIT_RUN_NUMBER":        fmt.Sprintf("%d", run.RunNumber),
		"PROGIT_ACTOR":             run.Actor,
		"PROGIT_REGISTRY":          progitRegistry,
		"PROGIT_REGISTRY_SCHEME":   progitRegistryScheme,
		"PROGIT_JOB_TOKEN":         jobToken,
		"PROGIT_PACKAGES_BASE_URL": pkgBase,
		"PROGIT_GENERIC_REPO_URL":  pkgBase + "/generic",
		"PROGIT_MAVEN_REPO_URL":    pkgBase + "/maven",
		"PROGIT_NPM_REGISTRY":      pkgBase + "/npm",
		"PROGIT_PYPI_URL":          pkgBase + "/pypi/",
		"PROGIT_GOPROXY":           pkgBase + "/go",
		"GITHUB_SHA":               run.HeadSHA,
		"GITHUB_REF":               "refs/heads/" + run.Branch,
		"GITHUB_REF_NAME":          run.Branch,
		"GITHUB_REPOSITORY":        repo.OwnerName + "/" + repo.Name,
		"GITHUB_EVENT_NAME":        run.Event,
		"GITHUB_RUN_ID":            fmt.Sprintf("%d", run.ID),
		"GITHUB_RUN_NUMBER":        fmt.Sprintf("%d", run.RunNumber),
		"GITHUB_ACTOR":             run.Actor,
	}
	for _, layer := range []map[string]string{wfEnv, jobEnv, stepEnv} {
		for k, v := range layer {
			m[k] = interpolateExpr(v, m, secrets)
		}
	}
	return m
}

func buildCmdEnv(ctxVars map[string]string, workDir string) []string {
	env := append([]string{}, os.Environ()...)
	env = append(env, "GITHUB_WORKSPACE="+workDir, "PROGIT_WORKSPACE="+workDir)
	for k, v := range ctxVars {
		env = append(env, k+"="+v)
	}
	return env
}

func interpolateExpr(input string, ctxVars, secrets map[string]string) string {
	var b strings.Builder
	pos := 0
	for pos < len(input) {
		relStart := strings.Index(input[pos:], "${{")
		if relStart == -1 {
			b.WriteString(input[pos:])
			break
		}
		start := pos + relStart
		relEnd := strings.Index(input[start+3:], "}}")
		if relEnd == -1 {
			b.WriteString(input[pos:])
			break
		}
		end := start + 3 + relEnd
		b.WriteString(input[pos:start])
		expr := strings.TrimSpace(input[start+3 : end])
		b.WriteString(resolveExprToken(expr, ctxVars, secrets))
		pos = end + 2
	}
	return b.String()
}

func resolveExprToken(expr string, ctxVars, secrets map[string]string) string {
	switch {
	case strings.HasPrefix(expr, "secrets."):
		key := strings.ToUpper(strings.TrimSpace(strings.TrimPrefix(expr, "secrets.")))
		return secrets[key]
	case strings.HasPrefix(expr, "env."):
		key := strings.TrimSpace(strings.TrimPrefix(expr, "env."))
		return ctxVars[key]
	case expr == "github.sha" || expr == "progit.sha":
		return ctxVars["GITHUB_SHA"]
	case expr == "github.ref" || expr == "progit.ref":
		return ctxVars["GITHUB_REF"]
	case expr == "github.ref_name" || expr == "progit.branch":
		return ctxVars["GITHUB_REF_NAME"]
	case expr == "github.repository" || expr == "progit.repository":
		return ctxVars["GITHUB_REPOSITORY"]
	case expr == "github.event_name" || expr == "progit.event":
		return ctxVars["GITHUB_EVENT_NAME"]
	case expr == "github.actor" || expr == "progit.actor":
		return ctxVars["GITHUB_ACTOR"]
	case expr == "github.run_id" || expr == "progit.run_id":
		return ctxVars["GITHUB_RUN_ID"]
	case expr == "github.run_number" || expr == "progit.run_number":
		return ctxVars["GITHUB_RUN_NUMBER"]
	default:
		return ""
	}
}

func evalIfCondition(cond string, ctxVars map[string]string, prevOK bool) bool {
	cond = strings.TrimSpace(cond)
	if cond == "" {
		return prevOK
	}
	cond = strings.TrimSpace(strings.TrimSuffix(strings.TrimPrefix(cond, "${{"), "}}"))
	lower := strings.ToLower(cond)
	switch lower {
	case "always()":
		return true
	case "success()":
		return prevOK
	case "failure()":
		return !prevOK
	case "true":
		return true
	case "false":
		return false
	}
	if !prevOK {
		return false
	}
	if strings.Contains(cond, "==") {
		parts := strings.SplitN(cond, "==", 2)
		l := evalTerm(parts[0], ctxVars)
		r := evalTerm(parts[1], ctxVars)
		return l == r
	}
	if strings.Contains(cond, "!=") {
		parts := strings.SplitN(cond, "!=", 2)
		l := evalTerm(parts[0], ctxVars)
		r := evalTerm(parts[1], ctxVars)
		return l != r
	}
	return true
}

func evalTerm(term string, ctxVars map[string]string) string {
	t := strings.TrimSpace(term)
	if len(t) >= 2 && ((t[0] == '\'' && t[len(t)-1] == '\'') || (t[0] == '"' && t[len(t)-1] == '"')) {
		return t[1 : len(t)-1]
	}
	return resolveExprToken(t, ctxVars, nil)
}

func maskSecrets(text string, secretValues []string) string {
	masked := text
	for _, s := range secretValues {
		if s != "" {
			masked = strings.ReplaceAll(masked, s, "***")
		}
	}
	return masked
}

type liveStepLogger struct {
	stepID       int64
	secretValues []string
	mu           sync.Mutex
	buf          bytes.Buffer
	dirty        bool
	stopCh       chan struct{}
	doneCh       chan struct{}
}

func (l *liveStepLogger) Write(p []byte) (int, error) {
	l.mu.Lock()
	if l.buf.Len() < maxStepBufferBytes {
		remaining := maxStepBufferBytes - l.buf.Len()
		if len(p) > remaining {
			l.buf.Write(p[:remaining])
		} else {
			l.buf.Write(p)
		}
		l.dirty = true
	}
	l.mu.Unlock()
	return len(p), nil
}

func (l *liveStepLogger) flushSnapshot() {
	l.mu.Lock()
	if !l.dirty {
		l.mu.Unlock()
		return
	}
	snapshot := maskSecrets(l.buf.String(), l.secretValues)
	l.dirty = false
	l.mu.Unlock()
	_ = database.SetWorkflowStepLog(l.stepID, snapshot)
}

func (l *liveStepLogger) startFlusher() {
	l.doneCh = make(chan struct{})
	go func() {
		defer close(l.doneCh)
		ticker := time.NewTicker(maxLogFlushInterval)
		defer ticker.Stop()
		for {
			select {
			case <-l.stopCh:
				return
			case <-ticker.C:
				l.flushSnapshot()
			}
		}
	}()
}

func (l *liveStepLogger) stopAndFlush(runErr error) {
	close(l.stopCh)
	<-l.doneCh
	if runErr != nil {
		l.mu.Lock()
		fmt.Fprintf(&l.buf, "\n[progit-actions] Step exited with error: %v\n", runErr)
		l.dirty = true
		l.mu.Unlock()
	}
	l.flushSnapshot()
}

func runPublishPackageAction(
	ctx context.Context,
	workDir string,
	repo *database.Repository,
	run *database.WorkflowRun,
	step *StepSpec,
	ctxVars, secrets map[string]string,
	lw *liveStepLogger,
) error {
	_ = ctx
	rawPath := resolveWithExpr(step, "path", ctxVars, secrets)
	if rawPath == "" {
		rawPath = resolveWithExpr(step, "file", ctxVars, secrets)
	}
	if rawPath == "" {
		return fmt.Errorf("progit/publish-package requires with.path (file or glob pattern)")
	}

	pkgType := resolveWithExpr(step, "type", ctxVars, secrets)
	if pkgType == "" {
		pkgType = resolveWithExpr(step, "ecosystem", ctxVars, secrets)
	}
	if pkgType == "" {
		if strings.HasPrefix(strings.ToLower(step.Uses), "progit/maven-deploy") {
			pkgType = packages.TypeMaven
		} else {
			pkgType = packages.TypeGeneric
		}
	}

	pkgName := resolveWithExpr(step, "name", ctxVars, secrets)
	if strings.HasPrefix(strings.ToLower(pkgName), strings.ToLower(repo.OwnerName)+"/") && !strings.HasPrefix(pkgName, "@") {
		pkgName = pkgName[len(repo.OwnerName)+1:]
	}
	if pkgType == packages.TypeMaven || pkgType == "maven2" || pkgType == "mvn" {
		groupID := resolveWithExpr(step, "group_id", ctxVars, secrets)
		artifactID := resolveWithExpr(step, "artifact_id", ctxVars, secrets)
		if groupID != "" && artifactID != "" {
			pkgName = groupID + ":" + artifactID
		}
	}
	if pkgName == "" {
		pkgName = repo.Name
	}

	version := resolveWithExpr(step, "version", ctxVars, secrets)
	if version == "" {
		if len(run.HeadSHA) >= 7 {
			version = fmt.Sprintf("0.0.%d-%s", run.RunNumber, run.HeadSHA[:7])
		} else {
			version = fmt.Sprintf("0.0.%d", run.RunNumber)
		}
	}

	visibility := resolveWithExpr(step, "visibility", ctxVars, secrets)
	description := resolveWithExpr(step, "description", ctxVars, secrets)
	customFilename := resolveWithExpr(step, "filename", ctxVars, secrets)

	pattern := filepath.Join(workDir, filepath.Clean(rawPath))
	matches, err := filepath.Glob(pattern)
	if err != nil {
		return fmt.Errorf("invalid path pattern %q: %w", rawPath, err)
	}
	if len(matches) == 0 {
		return fmt.Errorf("no package files matched %q", rawPath)
	}

	var filesToPublish []string
	for _, m := range matches {
		rel, relErr := filepath.Rel(workDir, m)
		if relErr != nil || strings.HasPrefix(rel, "..") {
			return fmt.Errorf("path %q escapes workspace bounds", m)
		}
		if fi, statErr := os.Stat(m); statErr == nil && !fi.IsDir() {
			filesToPublish = append(filesToPublish, m)
		}
	}
	if len(filesToPublish) == 0 {
		return fmt.Errorf("matched paths contain no regular files for %q", rawPath)
	}

	cfg := currentConfig()
	for _, fp := range filesToPublish {
		fn := filepath.Base(fp)
		if len(filesToPublish) == 1 && customFilename != "" {
			fn = customFilename
		}
		pkg, ver, pf, pubErr := packages.PublishFromFile(cfg, packages.PublishInput{
			OwnerName:     repo.OwnerName,
			PkgType:       pkgType,
			Name:          pkgName,
			Version:       version,
			Filename:      fn,
			FilePath:      fp,
			LinkedRepoID:  repo.ID,
			CommitSHA:     run.HeadSHA,
			WorkflowRunID: run.ID,
			Visibility:    visibility,
			Description:   description,
		})
		if pubErr != nil {
			return pubErr
		}
		_, _ = fmt.Fprintf(lw, "Published %s [%s] v%s (%s, %d bytes, %s)\n",
			pkg.FullName, pkg.PkgType, ver.Version, pf.Filename, pf.SizeBytes, pf.BlobDigest)
	}
	return nil
}

func withinWorkspace(workDir, target string) bool {
	rel, err := filepath.Rel(workDir, target)
	return err == nil && rel != ".." && !strings.HasPrefix(rel, ".."+string(filepath.Separator))
}

func runSecretScanAction(
	workDir string,
	repo *database.Repository,
	run *database.WorkflowRun,
	step *StepSpec,
	ctxVars, secrets map[string]string,
	lw io.Writer,
) error {
	targetRel := strings.TrimSpace(interpolateExpr(step.With["path"], ctxVars, secrets))
	if targetRel == "" {
		targetRel = "."
	}
	scanRoot := workDir
	if targetRel != "." {
		candidate := filepath.Join(workDir, filepath.FromSlash(targetRel))
		if !withinWorkspace(workDir, candidate) {
			return fmt.Errorf("scan path %q escapes workspace bounds", targetRel)
		}
		scanRoot = candidate
	}

	var allowPaths []string
	if rawAllow := strings.TrimSpace(interpolateExpr(step.With["allow_paths"], ctxVars, secrets)); rawAllow != "" {
		for _, p := range strings.Split(rawAllow, ",") {
			if trimmed := strings.TrimSpace(p); trimmed != "" {
				allowPaths = append(allowPaths, trimmed)
			}
		}
	}

	minSev := security.ParseSeverity(interpolateExpr(step.With["min_severity"], ctxVars, secrets))
	ignorePlaceholders := !strings.EqualFold(strings.TrimSpace(interpolateExpr(step.With["ignore_placeholders"], ctxVars, secrets)), "false")
	failOnFindings := !strings.EqualFold(strings.TrimSpace(interpolateExpr(step.With["fail_on_findings"], ctxVars, secrets)), "false")
	reportRel := strings.TrimSpace(interpolateExpr(step.With["report_path"], ctxVars, secrets))

	writeReport := func(body string) error {
		if reportRel == "" {
			return nil
		}
		outFile := filepath.Join(workDir, filepath.FromSlash(reportRel))
		if !withinWorkspace(workDir, outFile) {
			return fmt.Errorf("report_path %q escapes workspace bounds", reportRel)
		}
		if mkErr := os.MkdirAll(filepath.Dir(outFile), 0o755); mkErr == nil {
			_ = os.WriteFile(outFile, []byte(body), 0o644)
		}
		return nil
	}

	// Apply Repository & Branch Protection secret scan policies
	policySource := "workflow"
	if repo != nil {
		var branchMode string
		if run != nil && run.Branch != "" {
			if bp, bpErr := database.GetBranchProtection(repo.ID, run.Branch); bpErr == nil && bp != nil {
				branchMode = database.NormalizeBranchScanMode(bp.SecretScanMode)
			}
		}
		switch branchMode {
		case "disabled":
			skipMsg := fmt.Sprintf("[progit/secret-scan] Skipped — Secret & Leak Scan is disabled for branch %q in Branch Protection settings.\n", run.Branch)
			_, _ = io.WriteString(lw, skipMsg)
			return writeReport(skipMsg)
		case "medium", "high", "critical":
			minSev = security.ParseSeverity(branchMode)
			policySource = fmt.Sprintf("branch:%s(%s)", run.Branch, branchMode)
		default:
			if !repo.SecretScanEnabled {
				skipMsg := "[progit/secret-scan] Skipped — Secret & Leak Scan is disabled in Repository Settings -> Features.\n"
				_, _ = io.WriteString(lw, skipMsg)
				return writeReport(skipMsg)
			}
			if sev := strings.TrimSpace(repo.SecretScanSeverity); sev != "" {
				minSev = security.ParseSeverity(sev)
			}
			policySource = fmt.Sprintf("repo(%s)", minSev)
		}
		if !repo.SecretScanBlock {
			failOnFindings = false
		}
	}

	rep, err := security.ScanDirectory(scanRoot, security.ScanOptions{
		MinSeverity:        minSev,
		AllowPaths:         allowPaths,
		IgnorePlaceholders: ignorePlaceholders,
	})
	if err != nil {
		return fmt.Errorf("secret scan failed: %w", err)
	}

	formatted := security.FormatReport(rep, targetRel)
	_, _ = fmt.Fprintf(lw, "[progit/secret-scan] Policy: %s | min_severity=%s | fail_on_findings=%v\n%s", policySource, minSev, failOnFindings, formatted)

	if err := writeReport(formatted); err != nil {
		return err
	}

	if len(rep.Findings) > 0 && failOnFindings {
		return fmt.Errorf("secret scan blocked pipeline: %d leaked credential(s) found", len(rep.Findings))
	}
	return nil
}
