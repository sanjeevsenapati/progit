package actions

import (
	"archive/zip"
	"bufio"
	"bytes"
	"context"
	"crypto/ed25519"
	"crypto/rand"
	"encoding/pem"
	"fmt"
	"io"
	"net"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"testing"
	"time"

	gossh "golang.org/x/crypto/ssh"
	"progit.io/progit/internal/config"
	"progit.io/progit/internal/database"
	"progit.io/progit/internal/git"
)

func TestParseWorkflowAndJobOrder(t *testing.T) {
	yml := `
name: CI & Deploy Pipeline
on:
  push:
    branches: [main, "release/*"]
  pull_request:
    branches: [main]
  workflow_dispatch:
env:
  APP_ENV: staging
jobs:
  deploy:
    name: Deploy
    needs: [test, build]
    steps:
      - name: Deploy script
        run: echo "deploying"
  test:
    name: Run Tests
    steps:
      - uses: actions/checkout@v4
      - name: Go test
        run: |
          echo "line1"
          echo "line2"
  build:
    name: Build Binary
    needs: test
    steps:
      - name: Compile
        run: echo "compiling"
`
	wf, err := ParseWorkflow(".progit/workflows/deploy.yml", yml)
	if err != nil {
		t.Fatalf("ParseWorkflow failed: %v", err)
	}
	if wf.Name != "CI & Deploy Pipeline" {
		t.Fatalf("unexpected name: %q", wf.Name)
	}
	if !wf.MatchesEvent("push", "main") || !wf.MatchesEvent("push", "release/v2") {
		t.Fatalf("expected push on main and release/v2 to match")
	}
	if wf.MatchesEvent("push", "feature/wip") {
		t.Fatalf("did not expect push on feature/wip to match")
	}
	if !wf.MatchesEvent("workflow_dispatch", "any-branch") {
		t.Fatalf("expected manual workflow_dispatch to match")
	}

	ordered, err := wf.OrderJobs()
	if err != nil {
		t.Fatalf("OrderJobs failed: %v", err)
	}
	if len(ordered) != 3 {
		t.Fatalf("expected 3 jobs, got %d", len(ordered))
	}
	idx := map[string]int{}
	for i, j := range ordered {
		idx[j.Key] = i
	}
	if !(idx["test"] < idx["build"] && idx["build"] < idx["deploy"]) {
		t.Fatalf("invalid topological job order: %+v", idx)
	}
	if !strings.Contains(wf.Jobs["test"].Steps[1].Run, "echo \"line1\"\necho \"line2\"") {
		t.Fatalf("expected multiline run block, got %q", wf.Jobs["test"].Steps[1].Run)
	}

	containerYAML := `
name: Container Workflow
on: [push]
jobs:
  java:
    container: maven:3.9-eclipse-temurin-17-alpine
    steps:
      - run: java -version
  golang:
    container:
      image: golang:1.24-alpine
    steps:
      - run: go version
`
	cwf, err := ParseWorkflow(".progit/workflows/c.yml", containerYAML)
	if err != nil {
		t.Fatalf("ParseWorkflow container YAML failed: %v", err)
	}
	if cwf.Jobs["java"].Container != "maven:3.9-eclipse-temurin-17-alpine" {
		t.Fatalf("unexpected inline container image: %q", cwf.Jobs["java"].Container)
	}
	if cwf.Jobs["golang"].Container != "golang:1.24-alpine" {
		t.Fatalf("unexpected block container image: %q", cwf.Jobs["golang"].Container)
	}
}

func TestWorkflowExecutionSecretsArtifacts(t *testing.T) {
	tmpDir := t.TempDir()
	cfg := config.DefaultConfig()
	cfg.Database.Path = filepath.Join(tmpDir, "progit.db")
	cfg.Repository.Root = filepath.Join(tmpDir, "repos")
	cfg.Security.SecretKey = "test-actions-secret-encryption-key"
	config.App = cfg

	if err := database.Init(cfg); err != nil {
		t.Fatalf("database.Init: %v", err)
	}
	defer database.DB.Close()

	Start(cfg)
	defer Stop()

	owner, err := database.CreateUser("ci_owner", "ci@example.com", "hash", "CI Owner", false)
	if err != nil {
		t.Fatalf("CreateUser: %v", err)
	}
	repo, err := database.CreateRepository(owner.ID, "ci-demo", "CI demo repo", false)
	if err != nil {
		t.Fatalf("CreateRepository: %v", err)
	}

	repoDir := filepath.Join(cfg.Repository.Root, owner.Username, repo.Name+".git")
	if err := git.InitRepositoryWithReadme(repoDir, repo.Name, "CI Demo\n", "main", owner.Username, owner.Email); err != nil {
		t.Fatalf("InitRepositoryWithReadme: %v", err)
	}

	secretVal := "super-secret-value-999"
	if err := database.SetRepoSecret(repo.ID, "API_KEY", secretVal, owner.Username); err != nil {
		t.Fatalf("SetRepoSecret: %v", err)
	}

	wfContent := `name: Build and Package
on: [push, workflow_dispatch]
jobs:
  build:
    name: Build & Verify
    steps:
      - name: Checkout code
        uses: actions/checkout@v4
      - name: Produce output & verify secret masking
        env:
          MY_SECRET: ${{ secrets.API_KEY }}
        run: |
          mkdir -p out
          echo "built sha=$PROGIT_SHA branch=$PROGIT_BRANCH" > out/hello.txt
          echo "token-check=$MY_SECRET"
      - name: Upload build output
        uses: actions/upload-artifact@v4
        with:
          name: build-out
          path: out/hello.txt
`
	if _, _, err := git.SaveFile(repoDir, "main", ".progit/workflows/ci.yml", wfContent, owner.Username, owner.Email, "Add CI workflow", ""); err != nil {
		t.Fatalf("SaveFile workflow: %v", err)
	}

	run, err := DispatchWorkflow(repo, ".progit/workflows/ci.yml", "main", owner.Username)
	if err != nil {
		t.Fatalf("DispatchWorkflow: %v", err)
	}

	var finalRun *database.WorkflowRun
	deadline := time.Now().Add(20 * time.Second)
	for time.Now().Before(deadline) {
		r, err := database.GetWorkflowRun(run.ID)
		if err == nil && r != nil && r.Status == "completed" {
			finalRun = r
			break
		}
		time.Sleep(100 * time.Millisecond)
	}
	if finalRun == nil {
		t.Fatalf("workflow run %d did not complete within deadline", run.ID)
	}
	if finalRun.Conclusion != "success" {
		jobs, _ := database.ListWorkflowJobs(run.ID)
		for _, j := range jobs {
			for _, s := range j.Steps {
				t.Logf("Step %s (%s): %s", s.Name, s.Conclusion, s.LogOutput)
			}
		}
		t.Fatalf("expected conclusion=success, got %q", finalRun.Conclusion)
	}

	jobs, err := database.ListWorkflowJobs(run.ID)
	if err != nil || len(jobs) != 1 || len(jobs[0].Steps) != 3 {
		t.Fatalf("unexpected jobs/steps: err=%v jobs=%+v", err, jobs)
	}
	stepLog := jobs[0].Steps[1].LogOutput
	if strings.Contains(stepLog, secretVal) {
		t.Fatalf("plaintext secret leaked in step log: %q", stepLog)
	}
	if !strings.Contains(stepLog, "token-check=***") {
		t.Fatalf("expected masked secret output token-check=***, got: %q", stepLog)
	}

	arts, err := database.ListWorkflowArtifacts(run.ID)
	if err != nil || len(arts) != 1 {
		t.Fatalf("expected 1 artifact, got err=%v arts=%+v", err, arts)
	}
	zr, err := zip.OpenReader(arts[0].FilePath)
	if err != nil {
		t.Fatalf("open artifact zip: %v", err)
	}
	defer zr.Close()
	if len(zr.File) != 1 || zr.File[0].Name != "hello.txt" {
		t.Fatalf("unexpected zip entries: %+v", zr.File)
	}
	if _, err := os.Stat(arts[0].FilePath); err != nil {
		t.Fatalf("artifact missing on disk: %v", err)
	}
}

func TestPureGoSSHDeploySCPAndPlaybook(t *testing.T) {
	// Generate server host key and client auth key
	_, hostPriv, err := ed25519.GenerateKey(rand.Reader)
	if err != nil {
		t.Fatalf("gen host key: %v", err)
	}
	hostSigner, err := gossh.NewSignerFromKey(hostPriv)
	if err != nil {
		t.Fatalf("signer host: %v", err)
	}

	clientPub, clientPriv, err := ed25519.GenerateKey(rand.Reader)
	if err != nil {
		t.Fatalf("gen client key: %v", err)
	}
	privBlock, err := gossh.MarshalPrivateKey(clientPriv, "")
	if err != nil {
		t.Fatalf("marshal client key: %v", err)
	}
	clientKeyPEM := string(pem.EncodeToMemory(privBlock))
	sshClientPub, err := gossh.NewPublicKey(clientPub)
	if err != nil {
		t.Fatalf("ssh pub key: %v", err)
	}

	var mu sync.Mutex
	uploadedFiles := map[string][]byte{}
	executedCmds := []string{}

	srvCfg := &gossh.ServerConfig{
		PublicKeyCallback: func(c gossh.ConnMetadata, pub gossh.PublicKey) (*gossh.Permissions, error) {
			if c.User() == "deploy" && bytes.Equal(pub.Marshal(), sshClientPub.Marshal()) {
				return &gossh.Permissions{}, nil
			}
			return nil, fmt.Errorf("unauthorized")
		},
	}
	srvCfg.AddHostKey(hostSigner)

	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatalf("listen: %v", err)
	}
	defer ln.Close()

	go func() {
		for {
			nc, err := ln.Accept()
			if err != nil {
				return
			}
			go func(conn net.Conn) {
				defer conn.Close()
				sConn, chans, reqs, err := gossh.NewServerConn(conn, srvCfg)
				if err != nil {
					return
				}
				defer sConn.Close()
				go gossh.DiscardRequests(reqs)
				for chReq := range chans {
					if chReq.ChannelType() != "session" {
						_ = chReq.Reject(gossh.UnknownChannelType, "unsupported")
						continue
					}
					ch, sReqs, err := chReq.Accept()
					if err != nil {
						continue
					}
					go func() {
						defer ch.Close()
						for req := range sReqs {
							if req.Type != "exec" || len(req.Payload) < 4 {
								if req.WantReply {
									_ = req.Reply(false, nil)
								}
								continue
							}
							cmdLen := int(req.Payload[0])<<24 | int(req.Payload[1])<<16 | int(req.Payload[2])<<8 | int(req.Payload[3])
							cmdStr := string(req.Payload[4 : 4+cmdLen])
							_ = req.Reply(true, nil)

							if strings.HasPrefix(cmdStr, "scp -t ") {
								target := strings.Trim(strings.TrimPrefix(cmdStr, "scp -t "), "'")
								_, _ = ch.Write([]byte{0})
								br := bufio.NewReader(ch)
								hdr, _ := br.ReadString('\n')
								fields := strings.Fields(strings.TrimSpace(hdr))
								sz, _ := strconv.Atoi(fields[1])
								_, _ = ch.Write([]byte{0})
								payload := make([]byte, sz)
								_, _ = io.ReadFull(br, payload)
								_, _ = br.ReadByte()
								_, _ = ch.Write([]byte{0})
								mu.Lock()
								uploadedFiles[target] = payload
								mu.Unlock()
							} else {
								mu.Lock()
								executedCmds = append(executedCmds, cmdStr)
								mu.Unlock()
							}
							_, _ = ch.SendRequest("exit-status", false, []byte{0, 0, 0, 0})
							return
						}
					}()
				}
			}(nc)
		}
	}()

	workDir := t.TempDir()
	_ = os.MkdirAll(filepath.Join(workDir, "dist"), 0755)
	_ = os.WriteFile(filepath.Join(workDir, "dist/app.jar"), []byte("FAKE_JAR_BYTES"), 0644)
	_ = os.WriteFile(filepath.Join(workDir, "playbook.yml"), []byte(`
- hosts: all
  tasks:
    - name: Create config dir
      file:
        path: /etc/myapp
    - name: Verify service config
      shell: echo "ansible-task-ok"
`), 0644)

	host, port, _ := net.SplitHostPort(ln.Addr().String())
	step := &StepSpec{
		Uses: "progit/ssh-deploy@v1",
		With: map[string]string{
			"host":            "${{ secrets.DEPLOY_HOST }}",
			"port":            port,
			"user":            "deploy",
			"key":             "${{ secrets.SSH_KEY }}",
			"known_hosts":     strings.TrimSpace(string(gossh.MarshalAuthorizedKey(hostSigner.PublicKey()))),
			"source":          "dist/app.jar",
			"target":          "/srv/myapp/app.jar",
			"atomic":          "true",
			"systemd_service": "myapp",
			"systemd_exec":    "/usr/bin/java -jar /srv/myapp/app.jar",
			"playbook":        "playbook.yml",
			"script":          "echo 'post-deploy-done'",
		},
	}
	secrets := map[string]string{
		"DEPLOY_HOST": host,
		"SSH_KEY":     clientKeyPEM,
	}
	var out bytes.Buffer
	err = runSSHDeployAction(context.Background(), workDir, &databaseRunRef{ID: 42, Owner: "admin", Repo: "app"}, step, map[string]string{}, secrets, &out)
	if err != nil {
		t.Fatalf("runSSHDeployAction failed: %v\nLog:\n%s", err, out.String())
	}

	mu.Lock()
	defer mu.Unlock()
	if got := string(uploadedFiles["/srv/myapp/app.jar.tmp.42"]); got != "FAKE_JAR_BYTES" {
		t.Fatalf("expected atomic SCP payload on /srv/myapp/app.jar.tmp.42, got %q (keys=%v)", got, uploadedFiles)
	}
	joined := strings.Join(executedCmds, "\n")
	for _, want := range []string{"mv -f '/srv/myapp/app.jar.tmp.42' '/srv/myapp/app.jar'", "systemctl enable 'myapp'", "mkdir -p '/etc/myapp'", "echo \"ansible-task-ok\"", "echo 'post-deploy-done'"} {
		if !strings.Contains(joined, want) {
			t.Errorf("expected executed SSH commands to include %q\nGot:\n%s", want, joined)
		}
	}
}

func TestK8sManifestRenderAndImageQualify(t *testing.T) {
	if got := qualifyContainerImage("maven:3.9-eclipse-temurin-17"); got != "docker.io/library/maven:3.9-eclipse-temurin-17" {
		t.Fatalf("unexpected qualifyContainerImage: %q", got)
	}
	if got := qualifyContainerImage("ghcr.io/org/app:v1"); got != "ghcr.io/org/app:v1" {
		t.Fatalf("unexpected ghcr image: %q", got)
	}

	workDir := t.TempDir()
	_ = os.MkdirAll(filepath.Join(workDir, "k8s"), 0755)
	_ = os.WriteFile(filepath.Join(workDir, "k8s/pod.yaml"), []byte("image: ghcr.io/${{ github.repository }}:${{ github.sha }}\n"), 0644)

	bundle, err := renderK8sManifestBundle(workDir, "k8s", "", map[string]string{
		"GITHUB_REPOSITORY": "admin/demo",
		"GITHUB_SHA":        "abc1234",
	}, nil)
	if err != nil {
		t.Fatalf("renderK8sManifestBundle: %v", err)
	}
	if !strings.Contains(bundle, "image: ghcr.io/admin/demo:abc1234") {
		t.Fatalf("unexpected rendered bundle: %q", bundle)
	}
}

func TestRunPublishPackageAction(t *testing.T) {
	tmpDir := t.TempDir()
	cfg := config.DefaultConfig()
	cfg.Database.Path = filepath.Join(tmpDir, "progit.db")
	cfg.Repository.Root = filepath.Join(tmpDir, "repos")
	config.App = cfg

	if err := database.Init(cfg); err != nil {
		t.Fatalf("database.Init: %v", err)
	}
	defer database.DB.Close()

	Start(cfg)
	defer Stop()

	owner, _ := database.CreateUser("ci_pkg_owner", "ci@example.com", "hash", "CI Owner", false)
	repo, _ := database.CreateRepository(owner.ID, "billing-jar", "Maven service", true)
	run, _ := database.CreateWorkflowRun(repo.ID, "Maven Build", ".progit/workflows/ci.yml", "push", "main", "deadbeef1234", "build jar", "ci_pkg_owner", 0)
	_ = database.UpdateWorkflowRunStatus(run.ID, "running", "in_progress")

	workDir := filepath.Join(tmpDir, "work")
	_ = os.MkdirAll(filepath.Join(workDir, "target"), 0o755)
	_ = os.WriteFile(filepath.Join(workDir, "target", "billing-1.0.jar"), []byte("COMPILED_JAR_BYTES"), 0o644)

	jobRec, _ := database.CreateWorkflowJob(run.ID, repo.ID, "build", "Build")
	stepRec, _ := database.CreateWorkflowStep(jobRec.ID, run.ID, 1, "Publish JAR", "progit/publish-package@v1")
	lw := &liveStepLogger{stepID: stepRec.ID, stopCh: make(chan struct{})}
	lw.startFlusher()

	step := &StepSpec{
		Uses: "progit/publish-package@v1",
		With: map[string]string{
			"type":        "maven",
			"group_id":    "com.example",
			"artifact_id": "billing",
			"version":     "1.0.${{ github.run_number }}",
			"path":        "target/*.jar",
			"visibility":  "internal",
		},
	}
	ctxVars := map[string]string{
		"GITHUB_RUN_NUMBER": fmt.Sprintf("%d", run.RunNumber),
	}
	err := runPublishPackageAction(context.Background(), workDir, repo, run, step, ctxVars, nil, lw)
	lw.stopAndFlush(err)
	if err != nil {
		t.Fatalf("runPublishPackageAction failed: %v", err)
	}

	pkg, err := database.GetPackageByKey("ci_pkg_owner", "maven", "com.example:billing")
	if err != nil || pkg.Visibility != "internal" || pkg.LinkedRepoID != repo.ID {
		t.Fatalf("unexpected created package: %+v err=%v", pkg, err)
	}
	vers, _ := database.ListPackageVersions(pkg.ID, true)
	expectedVer := fmt.Sprintf("1.0.%d", run.RunNumber)
	if len(vers) != 1 || vers[0].Version != expectedVer || vers[0].CommitSHA != "deadbeef1234" || vers[0].WorkflowRunID != run.ID {
		t.Fatalf("unexpected package versions: %+v", vers)
	}
	if len(vers[0].Files) != 1 || vers[0].Files[0].Filename != "billing-1.0.jar" {
		t.Fatalf("unexpected files: %+v", vers[0].Files)
	}
}

func TestSecretScanActionFailsOnLeaksAndPassesClean(t *testing.T) {
	workDir := t.TempDir()
	leakToken := "ghp_" + strings.Repeat("Z9x8Y7w6V5", 4)
	_ = os.WriteFile(filepath.Join(workDir, "config.env"), []byte("GITHUB_TOKEN="+leakToken+"\n"), 0o644)

	var logBuf bytes.Buffer
	step := &StepSpec{
		Uses: "progit/secret-scan@v1",
		With: map[string]string{
			"path":             ".",
			"fail_on_findings": "true",
			"report_path":      "dist/secret-scan-report.txt",
		},
	}

	err := runSecretScanAction(workDir, nil, nil, step, nil, nil, &logBuf)
	if err == nil {
		t.Fatalf("expected secret scan action to fail when secret is present")
	}
	if strings.Contains(logBuf.String(), leakToken) {
		t.Fatalf("secret scan log exposed raw token")
	}
	if !strings.Contains(logBuf.String(), "github-token") {
		t.Fatalf("expected github-token rule in log, got:\n%s", logBuf.String())
	}
	if _, statErr := os.Stat(filepath.Join(workDir, "dist", "secret-scan-report.txt")); statErr != nil {
		t.Fatalf("expected generated report artifact file: %v", statErr)
	}

	// Remove leaked token and verify clean pass
	_ = os.WriteFile(filepath.Join(workDir, "config.env"), []byte("GITHUB_TOKEN=${{ secrets.GITHUB_TOKEN }}\n"), 0o644)
	logBuf.Reset()
	if err := runSecretScanAction(workDir, nil, nil, step, nil, nil, &logBuf); err != nil {
		t.Fatalf("expected clean secret scan to pass, got %v\nlog:\n%s", err, logBuf.String())
	}
	if !strings.Contains(logBuf.String(), "PASS") {
		t.Fatalf("expected PASS message, got:\n%s", logBuf.String())
	}

	// Repo policy disabled -> skips cleanly even with leak present
	_ = os.WriteFile(filepath.Join(workDir, "config.env"), []byte("GITHUB_TOKEN="+leakToken+"\n"), 0o644)
	logBuf.Reset()
	disabledRepo := &database.Repository{SecretScanEnabled: false, SecretScanSeverity: "medium", SecretScanBlock: true}
	if err := runSecretScanAction(workDir, disabledRepo, &database.WorkflowRun{Branch: "main"}, step, nil, nil, &logBuf); err != nil {
		t.Fatalf("expected disabled repo scan to skip cleanly, got %v", err)
	}
	if !strings.Contains(logBuf.String(), "Skipped") {
		t.Fatalf("expected Skipped log message, got:\n%s", logBuf.String())
	}

	// Repo policy enabled with warn-only (`SecretScanBlock=false`) -> passes despite leak
	logBuf.Reset()
	warnRepo := &database.Repository{SecretScanEnabled: true, SecretScanSeverity: "medium", SecretScanBlock: false}
	if err := runSecretScanAction(workDir, warnRepo, &database.WorkflowRun{Branch: "main"}, step, nil, nil, &logBuf); err != nil {
		t.Fatalf("expected warn-only repo scan not to error, got %v", err)
	}
	if !strings.Contains(logBuf.String(), "ALERT") {
		t.Fatalf("expected ALERT warning in warn-only mode, got:\n%s", logBuf.String())
	}
}
