package actions

import (
	"bufio"
	"bytes"
	"context"
	"fmt"
	"io"
	"net"
	"os"
	"os/exec"
	"path"
	"path/filepath"
	"strings"
	"sync"
	"time"

	gossh "golang.org/x/crypto/ssh"
)

func shellSingleQuote(s string) string {
	return "'" + strings.ReplaceAll(s, "'", `'\''`) + "'"
}

func resolveWithExpr(step *StepSpec, key string, ctxVars, secrets map[string]string) string {
	return strings.TrimSpace(interpolateExpr(step.With[key], ctxVars, secrets))
}

func resolveWorkspacePath(workDir, relPath string) (string, error) {
	cleaned := filepath.Clean(relPath)
	joined := filepath.Join(workDir, cleaned)
	rel, err := filepath.Rel(workDir, joined)
	if err != nil || strings.HasPrefix(rel, "..") {
		return "", fmt.Errorf("path %q escapes workspace bounds", relPath)
	}
	return joined, nil
}

// ==============================================================================
// Pure-Go SSH / SCP Client & Ansible-Style Remote Configuration
// ==============================================================================

type sshTargetConfig struct {
	Host       string
	Port       string
	User       string
	PrivateKey string
	Passphrase string
	Password   string
	KnownHosts string
}

func parseSSHTargetFromWith(step *StepSpec, ctxVars, secrets map[string]string) sshTargetConfig {
	port := resolveWithExpr(step, "port", ctxVars, secrets)
	if port == "" {
		port = "22"
	}
	key := resolveWithExpr(step, "key", ctxVars, secrets)
	if key == "" {
		key = resolveWithExpr(step, "ssh_key", ctxVars, secrets)
	}
	user := resolveWithExpr(step, "user", ctxVars, secrets)
	if user == "" {
		user = resolveWithExpr(step, "username", ctxVars, secrets)
	}
	return sshTargetConfig{
		Host:       resolveWithExpr(step, "host", ctxVars, secrets),
		Port:       port,
		User:       user,
		PrivateKey: key,
		Passphrase: resolveWithExpr(step, "passphrase", ctxVars, secrets),
		Password:   resolveWithExpr(step, "password", ctxVars, secrets),
		KnownHosts: resolveWithExpr(step, "known_hosts", ctxVars, secrets),
	}
}

func dialSSHClient(ctx context.Context, cfg sshTargetConfig) (*gossh.Client, error) {
	if cfg.Host == "" || cfg.User == "" {
		return nil, fmt.Errorf("ssh host and user are required")
	}

	var authMethods []gossh.AuthMethod
	if cfg.PrivateKey != "" {
		var signer gossh.Signer
		var err error
		if cfg.Passphrase != "" {
			signer, err = gossh.ParsePrivateKeyWithPassphrase([]byte(cfg.PrivateKey), []byte(cfg.Passphrase))
		} else {
			signer, err = gossh.ParsePrivateKey([]byte(cfg.PrivateKey))
		}
		if err != nil {
			return nil, fmt.Errorf("parse SSH private key: %w", err)
		}
		authMethods = append(authMethods, gossh.PublicKeys(signer))
	}
	if cfg.Password != "" {
		authMethods = append(authMethods, gossh.Password(cfg.Password))
	}
	if len(authMethods) == 0 {
		return nil, fmt.Errorf("SSH authentication requires with.key or with.password")
	}

	hostKeyCB := gossh.InsecureIgnoreHostKey()
	if cfg.KnownHosts != "" {
		pk, _, _, _, err := gossh.ParseAuthorizedKey([]byte(cfg.KnownHosts))
		if err != nil {
			// Also try full known_hosts format: "<host> <type> <base64>"
			fields := strings.Fields(cfg.KnownHosts)
			if len(fields) >= 3 {
				pk, _, _, _, err = gossh.ParseAuthorizedKey([]byte(strings.Join(fields[1:], " ")))
			}
		}
		if err != nil {
			return nil, fmt.Errorf("parse known_hosts key: %w", err)
		}
		hostKeyCB = gossh.FixedHostKey(pk)
	}

	sshCfg := &gossh.ClientConfig{
		User:            cfg.User,
		Auth:            authMethods,
		HostKeyCallback: hostKeyCB,
		Timeout:         20 * time.Second,
	}

	addr := net.JoinHostPort(cfg.Host, cfg.Port)
	dialer := &net.Dialer{Timeout: 20 * time.Second}
	conn, err := dialer.DialContext(ctx, "tcp", addr)
	if err != nil {
		return nil, fmt.Errorf("tcp dial %s: %w", addr, err)
	}

	c, chans, reqs, err := gossh.NewClientConn(conn, addr, sshCfg)
	if err != nil {
		_ = conn.Close()
		return nil, fmt.Errorf("ssh handshake %s: %w", addr, err)
	}
	return gossh.NewClient(c, chans, reqs), nil
}

type syncWriter struct {
	mu sync.Mutex
	w  io.Writer
}

func (s *syncWriter) Write(p []byte) (int, error) {
	if s.w == nil {
		return len(p), nil
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.w.Write(p)
}

func runSSHCommand(ctx context.Context, client *gossh.Client, script string, stdin io.Reader, out io.Writer) error {
	session, err := client.NewSession()
	if err != nil {
		return err
	}
	defer session.Close()

	sw := &syncWriter{w: out}
	session.Stdout = sw
	session.Stderr = sw
	if stdin != nil {
		session.Stdin = stdin
	}

	done := make(chan error, 1)
	go func() {
		done <- session.Run(script)
	}()

	select {
	case <-ctx.Done():
		_ = session.Signal(gossh.SIGTERM)
		_ = session.Close()
		return ctx.Err()
	case runErr := <-done:
		return runErr
	}
}

func scpCheckAck(r *bufio.Reader) error {
	b, err := r.ReadByte()
	if err != nil {
		return err
	}
	if b == 0 {
		return nil
	}
	line, _ := r.ReadString('\n')
	return fmt.Errorf("scp error (%d): %s", b, strings.TrimSpace(line))
}

func scpSendFileFrame(w io.Writer, r *bufio.Reader, localPath, remoteFilename, mode string) error {
	st, err := os.Stat(localPath)
	if err != nil {
		return err
	}
	if mode == "" {
		if st.Mode()&0111 != 0 {
			mode = "0755"
		} else {
			mode = "0644"
		}
	}
	if !strings.HasPrefix(mode, "0") {
		mode = "0" + mode
	}
	if _, err := fmt.Fprintf(w, "C%s %d %s\n", mode, st.Size(), remoteFilename); err != nil {
		return err
	}
	if err := scpCheckAck(r); err != nil {
		return err
	}
	f, err := os.Open(localPath)
	if err != nil {
		return err
	}
	_, copyErr := io.Copy(w, f)
	_ = f.Close()
	if copyErr != nil {
		return copyErr
	}
	if _, err := w.Write([]byte{0}); err != nil {
		return err
	}
	return scpCheckAck(r)
}

func scpSendDirRecursive(w io.Writer, r *bufio.Reader, localDir, mode string) error {
	entries, err := os.ReadDir(localDir)
	if err != nil {
		return err
	}
	for _, entry := range entries {
		full := filepath.Join(localDir, entry.Name())
		if entry.IsDir() {
			if _, err := fmt.Fprintf(w, "D0755 0 %s\n", entry.Name()); err != nil {
				return err
			}
			if err := scpCheckAck(r); err != nil {
				return err
			}
			if err := scpSendDirRecursive(w, r, full, mode); err != nil {
				return err
			}
			if _, err := fmt.Fprint(w, "E\n"); err != nil {
				return err
			}
			if err := scpCheckAck(r); err != nil {
				return err
			}
		} else {
			if err := scpSendFileFrame(w, r, full, entry.Name(), mode); err != nil {
				return err
			}
		}
	}
	return nil
}

func scpUploadPath(ctx context.Context, client *gossh.Client, localPath, remoteTarget, mode string) error {
	st, err := os.Stat(localPath)
	if err != nil {
		return err
	}

	if st.IsDir() {
		if err := runSSHCommand(ctx, client, "mkdir -p "+shellSingleQuote(remoteTarget), nil, io.Discard); err != nil {
			return fmt.Errorf("prepare remote directory %s: %w", remoteTarget, err)
		}
		session, err := client.NewSession()
		if err != nil {
			return err
		}
		defer session.Close()
		w, err := session.StdinPipe()
		if err != nil {
			return err
		}
		stdout, err := session.StdoutPipe()
		if err != nil {
			return err
		}
		var stderr bytes.Buffer
		session.Stderr = &stderr
		if err := session.Start("scp -rt " + shellSingleQuote(remoteTarget)); err != nil {
			return err
		}
		r := bufio.NewReader(stdout)
		if err := scpCheckAck(r); err != nil {
			return fmt.Errorf("scp dir handshake failed (%s): %w", strings.TrimSpace(stderr.String()), err)
		}
		if err := scpSendDirRecursive(w, r, localPath, mode); err != nil {
			return err
		}
		_ = w.Close()
		return session.Wait()
	}

	remoteDir := path.Dir(remoteTarget)
	if remoteDir != "" && remoteDir != "." {
		if err := runSSHCommand(ctx, client, "mkdir -p "+shellSingleQuote(remoteDir), nil, io.Discard); err != nil {
			return fmt.Errorf("prepare parent dir %s: %w", remoteDir, err)
		}
	}

	session, err := client.NewSession()
	if err != nil {
		return err
	}
	defer session.Close()

	w, err := session.StdinPipe()
	if err != nil {
		return err
	}
	stdout, err := session.StdoutPipe()
	if err != nil {
		return err
	}
	var stderr bytes.Buffer
	session.Stderr = &stderr
	if err := session.Start("scp -t " + shellSingleQuote(remoteTarget)); err != nil {
		return err
	}
	r := bufio.NewReader(stdout)
	if err := scpCheckAck(r); err != nil {
		return fmt.Errorf("scp handshake failed (%s): %w", strings.TrimSpace(stderr.String()), err)
	}
	if err := scpSendFileFrame(w, r, localPath, path.Base(remoteTarget), mode); err != nil {
		return err
	}
	_ = w.Close()
	return session.Wait()
}

func runSSHDeployAction(
	ctx context.Context,
	workDir string,
	run *databaseRunRef,
	step *StepSpec,
	ctxVars, secrets map[string]string,
	out io.Writer,
) error {
	sshCfg := parseSSHTargetFromWith(step, ctxVars, secrets)

	// Optional real ansible-playbook execution when `playbook:` is provided and ansible-playbook exists locally
	if playbookRel := resolveWithExpr(step, "playbook", ctxVars, secrets); playbookRel != "" {
		pbPath, err := resolveWorkspacePath(workDir, playbookRel)
		if err != nil {
			return err
		}
		if _, err := exec.LookPath("ansible-playbook"); err == nil {
			return runLocalAnsiblePlaybook(ctx, workDir, pbPath, sshCfg, step, ctxVars, secrets, out)
		}
		fmt.Fprintf(out, "[ssh-deploy] `ansible-playbook` not installed; running built-in pure-Go Ansible/SSH task engine on %s\n", playbookRel)
	}

	fmt.Fprintf(out, "[ssh-deploy] Connecting to %s@%s:%s (pure-Go SSH)...\n", sshCfg.User, sshCfg.Host, sshCfg.Port)
	client, err := dialSSHClient(ctx, sshCfg)
	if err != nil {
		return err
	}
	defer client.Close()

	if preScript := resolveWithExpr(step, "pre_script", ctxVars, secrets); preScript != "" {
		fmt.Fprintln(out, "[ssh-deploy] Running pre_script...")
		if err := runSSHCommand(ctx, client, preScript, nil, out); err != nil {
			return fmt.Errorf("pre_script failed: %w", err)
		}
	}

	sourceRel := resolveWithExpr(step, "source", ctxVars, secrets)
	targetPath := resolveWithExpr(step, "target", ctxVars, secrets)
	mode := resolveWithExpr(step, "mode", ctxVars, secrets)
	atomic := !strings.EqualFold(resolveWithExpr(step, "atomic", ctxVars, secrets), "false")

	if sourceRel != "" && targetPath != "" {
		srcPath, err := resolveWorkspacePath(workDir, sourceRel)
		if err != nil {
			return err
		}
		st, err := os.Stat(srcPath)
		if err != nil {
			return fmt.Errorf("source path %q not found: %w", sourceRel, err)
		}
		if !st.IsDir() && atomic {
			tmpRemote := fmt.Sprintf("%s.tmp.%d", targetPath, run.ID)
			fmt.Fprintf(out, "[ssh-deploy] SCP uploading %s -> %s (atomic swap -> %s)...\n", sourceRel, tmpRemote, targetPath)
			if err := scpUploadPath(ctx, client, srcPath, tmpRemote, mode); err != nil {
				return err
			}
			swapCmd := fmt.Sprintf(
				"set -eu; if [ -f %s ]; then cp -f %s %s.bak || true; fi; mv -f %s %s",
				shellSingleQuote(targetPath),
				shellSingleQuote(targetPath),
				shellSingleQuote(targetPath),
				shellSingleQuote(tmpRemote),
				shellSingleQuote(targetPath),
			)
			if err := runSSHCommand(ctx, client, swapCmd, nil, out); err != nil {
				return fmt.Errorf("atomic swap failed: %w", err)
			}
		} else {
			fmt.Fprintf(out, "[ssh-deploy] SCP uploading %s -> %s...\n", sourceRel, targetPath)
			if err := scpUploadPath(ctx, client, srcPath, targetPath, mode); err != nil {
				return err
			}
		}
		fmt.Fprintln(out, "[ssh-deploy] File transfer completed.")
	}

	// Built-in declarative Ansible-style systemd service configuration
	if svcName := resolveWithExpr(step, "systemd_service", ctxVars, secrets); svcName != "" {
		svcExec := resolveWithExpr(step, "systemd_exec", ctxVars, secrets)
		if svcExec != "" {
			svcUser := resolveWithExpr(step, "systemd_user", ctxVars, secrets)
			if svcUser == "" {
				svcUser = sshCfg.User
			}
			svcWorkdir := resolveWithExpr(step, "systemd_workdir", ctxVars, secrets)
			if svcWorkdir == "" {
				svcWorkdir = path.Dir(targetPath)
				if svcWorkdir == "." || svcWorkdir == "" {
					svcWorkdir = "/srv/" + svcName
				}
			}
			unitContent := fmt.Sprintf(`[Unit]
Description=%s (managed by ProGit Actions)
After=network.target

[Service]
Type=simple
User=%s
WorkingDirectory=%s
ExecStart=%s
Restart=always
RestartSec=3

[Install]
WantedBy=multi-user.target
`, svcName, svcUser, svcWorkdir, svcExec)

			unitPath := "/etc/systemd/system/" + svcName + ".service"
			fmt.Fprintf(out, "[ssh-deploy] Configuring systemd service %s...\n", svcName)
			cfgCmd := fmt.Sprintf(
				"set -eu; sudo tee %s >/dev/null <<'PROGIT_UNIT'\n%s\nPROGIT_UNIT\nsudo systemctl daemon-reload && sudo systemctl enable %s && sudo systemctl restart %s",
				shellSingleQuote(unitPath),
				strings.TrimSpace(unitContent),
				shellSingleQuote(svcName),
				shellSingleQuote(svcName),
			)
			if err := runSSHCommand(ctx, client, cfgCmd, nil, out); err != nil {
				return fmt.Errorf("systemd configure/restart failed: %w", err)
			}
		}
	}

	if playbookRel := resolveWithExpr(step, "playbook", ctxVars, secrets); playbookRel != "" {
		pbPath, err := resolveWorkspacePath(workDir, playbookRel)
		if err != nil {
			return err
		}
		if err := runLightweightPlaybook(ctx, client, workDir, pbPath, out); err != nil {
			return err
		}
	}

	postScript := resolveWithExpr(step, "script", ctxVars, secrets)
	if postScript == "" {
		postScript = resolveWithExpr(step, "post_script", ctxVars, secrets)
	}
	if postScript != "" {
		fmt.Fprintln(out, "[ssh-deploy] Running remote configuration / deploy script...")
		if err := runSSHCommand(ctx, client, postScript, nil, out); err != nil {
			return fmt.Errorf("remote script failed: %w", err)
		}
	}

	if healthURL := resolveWithExpr(step, "health_url", ctxVars, secrets); healthURL != "" {
		fmt.Fprintf(out, "[ssh-deploy] Verifying health endpoint %s...\n", healthURL)
		hCmd := fmt.Sprintf("curl -fsS --retry 5 --retry-delay 2 %s >/dev/null", shellSingleQuote(healthURL))
		if err := runSSHCommand(ctx, client, hCmd, nil, out); err != nil {
			return fmt.Errorf("health check failed (%s): %w", healthURL, err)
		}
		fmt.Fprintln(out, "[ssh-deploy] Health check passed.")
	}

	return nil
}

func runLocalAnsiblePlaybook(
	ctx context.Context,
	workDir, pbPath string,
	sshCfg sshTargetConfig,
	step *StepSpec,
	ctxVars, secrets map[string]string,
	out io.Writer,
) error {
	args := []string{pbPath, "-i", sshCfg.Host + ",", "-u", sshCfg.User}
	if sshCfg.Port != "" && sshCfg.Port != "22" {
		args = append(args, "--extra-vars", "ansible_port="+sshCfg.Port)
	}
	var keyFilePath string
	if sshCfg.PrivateKey != "" {
		kf, err := os.CreateTemp("", "progit-ansible-key-*")
		if err != nil {
			return err
		}
		keyFilePath = kf.Name()
		_ = os.Chmod(keyFilePath, 0600)
		_, _ = kf.WriteString(strings.TrimSpace(sshCfg.PrivateKey) + "\n")
		_ = kf.Close()
		defer os.Remove(keyFilePath)
		args = append(args, "--private-key", keyFilePath)
	}
	if extra := resolveWithExpr(step, "extra_vars", ctxVars, secrets); extra != "" {
		args = append(args, "--extra-vars", extra)
	}

	cmd := exec.CommandContext(ctx, "ansible-playbook", args...)
	cmd.Dir = workDir
	cmd.Env = append(os.Environ(), "ANSIBLE_HOST_KEY_CHECKING=False")
	cmd.Stdout = out
	cmd.Stderr = out
	return cmd.Run()
}

// runLightweightPlaybook interprets basic Ansible-style YAML task plays natively over pure-Go SSH.
func runLightweightPlaybook(ctx context.Context, client *gossh.Client, workDir, pbPath string, out io.Writer) error {
	raw, err := os.ReadFile(pbPath)
	if err != nil {
		return fmt.Errorf("read playbook: %w", err)
	}
	lines := preprocessYAML(string(raw))
	for i := 0; i < len(lines); i++ {
		ln := lines[i]
		if !strings.HasPrefix(ln.text, "-") {
			continue
		}
		rest := strings.TrimSpace(strings.TrimPrefix(ln.text, "-"))
		if k, _, ok := splitKeyValue(rest); ok && k == "hosts" {
			continue
		}
		// Collect task block entries
		taskIndent := ln.indent
		task := map[string]string{}
		taskName := "Playbook Task"
		if rest != "" {
			if k, v, ok := splitKeyValue(rest); ok {
				val, next := parseScalarOrBlock(lines, i+1, taskIndent, v)
				if k == "name" {
					taskName = val
				} else {
					task[k] = val
				}
				i = next - 1
			}
		}
		for i+1 < len(lines) && lines[i+1].indent > taskIndent {
			i++
			k, v, ok := splitKeyValue(lines[i].text)
			if !ok {
				continue
			}
			switch k {
			case "copy", "file", "systemd", "service":
				blk, next := collectYAMLBlock(lines, i+1, lines[i].indent)
				m := parseStringMap(blk)
				task[k+"_src"] = m["src"]
				task[k+"_dest"] = m["dest"]
				task[k+"_path"] = m["path"]
				task[k+"_mode"] = m["mode"]
				task[k+"_state"] = m["state"]
				task[k+"_name"] = m["name"]
				task[k+"_enabled"] = m["enabled"]
				i = next - 1
			default:
				val, next := parseScalarOrBlock(lines, i+1, lines[i].indent, v)
				if k == "name" {
					taskName = val
				} else {
					task[k] = val
				}
				i = next - 1
			}
		}

		if task["shell"] != "" || task["command"] != "" {
			cmdStr := task["shell"]
			if cmdStr == "" {
				cmdStr = task["command"]
			}
			fmt.Fprintf(out, "[playbook] TASK [%s]\n", taskName)
			if err := runSSHCommand(ctx, client, cmdStr, nil, out); err != nil {
				return fmt.Errorf("task %q failed: %w", taskName, err)
			}
		} else if task["copy_src"] != "" && task["copy_dest"] != "" {
			fmt.Fprintf(out, "[playbook] TASK [%s] (copy %s -> %s)\n", taskName, task["copy_src"], task["copy_dest"])
			src, err := resolveWorkspacePath(workDir, task["copy_src"])
			if err != nil {
				return err
			}
			if err := scpUploadPath(ctx, client, src, task["copy_dest"], task["copy_mode"]); err != nil {
				return err
			}
		} else if task["file_path"] != "" {
			fmt.Fprintf(out, "[playbook] TASK [%s] (file %s)\n", taskName, task["file_path"])
			cmdStr := "mkdir -p " + shellSingleQuote(task["file_path"])
			if task["file_state"] == "absent" {
				cmdStr = "rm -rf " + shellSingleQuote(task["file_path"])
			}
			if err := runSSHCommand(ctx, client, cmdStr, nil, out); err != nil {
				return err
			}
		} else if task["systemd_name"] != "" || task["service_name"] != "" {
			svc := task["systemd_name"]
			if svc == "" {
				svc = task["service_name"]
			}
			state := task["systemd_state"]
			if state == "" {
				state = task["service_state"]
			}
			action := "restart"
			if state == "stopped" {
				action = "stop"
			} else if state == "started" {
				action = "start"
			}
			fmt.Fprintf(out, "[playbook] TASK [%s] (%s %s)\n", taskName, action, svc)
			if err := runSSHCommand(ctx, client, "sudo systemctl "+action+" "+shellSingleQuote(svc), nil, out); err != nil {
				return err
			}
		}
	}
	return nil
}

// ==============================================================================
// Docker / Podman Container Build, Registry Push & Local/Remote Deploy
// ==============================================================================

func selectContainerRuntime(preferred string) (string, error) {
	if preferred != "" && preferred != "auto" {
		if _, err := exec.LookPath(preferred); err != nil {
			return "", fmt.Errorf("container runtime %q not found on host", preferred)
		}
		return preferred, nil
	}
	return detectContainerRuntime()
}

func runContainerDeployAction(
	ctx context.Context,
	workDir string,
	run *databaseRunRef,
	step *StepSpec,
	ctxVars, secrets map[string]string,
	out io.Writer,
) error {
	runtimePref := resolveWithExpr(step, "runtime", ctxVars, secrets)
	rt, err := selectContainerRuntime(runtimePref)
	if err != nil {
		return err
	}

	image := resolveWithExpr(step, "image", ctxVars, secrets)
	if image == "" {
		image = fmt.Sprintf("localhost/%s-%s:latest", strings.ToLower(run.Owner), strings.ToLower(run.Repo))
	}
	if strings.ContainsAny(image, " \t\r\n") || strings.HasPrefix(image, "-") {
		return fmt.Errorf("invalid image name %q", image)
	}

	buildContextRel := resolveWithExpr(step, "context", ctxVars, secrets)
	if buildContextRel == "" {
		buildContextRel = "."
	}
	buildContext, err := resolveWorkspacePath(workDir, buildContextRel)
	if err != nil {
		return err
	}

	dockerfileRel := resolveWithExpr(step, "dockerfile", ctxVars, secrets)
	if dockerfileRel == "" {
		if _, err := os.Stat(filepath.Join(buildContext, "Containerfile")); err == nil {
			dockerfileRel = "Containerfile"
		} else if _, err := os.Stat(filepath.Join(buildContext, "Dockerfile")); err == nil {
			dockerfileRel = "Dockerfile"
		}
	}

	shouldBuild := !strings.EqualFold(resolveWithExpr(step, "build", ctxVars, secrets), "false")
	if shouldBuild && dockerfileRel != "" {
		dfPath, err := resolveWorkspacePath(workDir, dockerfileRel)
		if err != nil {
			dfPath = filepath.Join(buildContext, dockerfileRel)
		}
		fmt.Fprintf(out, "[container-deploy] Building image %s using %s (%s)...\n", image, rt, dockerfileRel)
		buildCmd := exec.CommandContext(ctx, rt, "build", "-t", image, "-f", dfPath, buildContext)
		buildCmd.Stdout = out
		buildCmd.Stderr = out
		if err := buildCmd.Run(); err != nil {
			return fmt.Errorf("image build failed: %w", err)
		}
	}

	registry := resolveWithExpr(step, "registry", ctxVars, secrets)
	regUser := resolveWithExpr(step, "registry_user", ctxVars, secrets)
	if regUser == "" {
		regUser = resolveWithExpr(step, "username", ctxVars, secrets)
	}
	regPass := resolveWithExpr(step, "registry_token", ctxVars, secrets)
	if regPass == "" {
		regPass = resolveWithExpr(step, "password", ctxVars, secrets)
	}

	pushFlag := resolveWithExpr(step, "push", ctxVars, secrets)
	shouldPush := strings.EqualFold(pushFlag, "true") || (pushFlag == "" && regPass != "")

	// Auto-authenticate to built-in ProGit Registry using ephemeral PROGIT_JOB_TOKEN when omitted
	progitReg := ctxVars["PROGIT_REGISTRY"]
	isProgitRegistry := progitReg != "" && (strings.HasPrefix(image, progitReg+"/") || strings.EqualFold(registry, progitReg))
	if shouldPush && isProgitRegistry && regPass == "" && ctxVars["PROGIT_JOB_TOKEN"] != "" {
		registry = progitReg
		if regUser == "" {
			regUser = ctxVars["PROGIT_ACTOR"]
			if regUser == "" {
				regUser = ctxVars["PROGIT_OWNER"]
			}
		}
		regPass = ctxVars["PROGIT_JOB_TOKEN"]
	}

	tlsVerifyFalse := rt == "podman" && isProgitRegistry && strings.EqualFold(ctxVars["PROGIT_REGISTRY_SCHEME"], "http")

	if regPass != "" && regUser != "" {
		if registry == "" {
			if parts := strings.Split(image, "/"); len(parts) > 1 && strings.Contains(parts[0], ".") {
				registry = parts[0]
			} else {
				registry = "ghcr.io"
			}
		}
		fmt.Fprintf(out, "[container-deploy] Logging in to registry %s...\n", registry)
		loginArgs := []string{"login", "-u", regUser, "--password-stdin"}
		if tlsVerifyFalse {
			loginArgs = append(loginArgs, "--tls-verify=false")
		}
		loginArgs = append(loginArgs, registry)
		loginCmd := exec.CommandContext(ctx, rt, loginArgs...)
		loginCmd.Stdin = strings.NewReader(regPass + "\n")
		loginCmd.Stdout = out
		loginCmd.Stderr = out
		if err := loginCmd.Run(); err != nil {
			return fmt.Errorf("registry login failed: %w", err)
		}
	}

	if shouldPush {
		fmt.Fprintf(out, "[container-deploy] Pushing %s to registry...\n", image)
		pushArgs := []string{"push"}
		if tlsVerifyFalse {
			pushArgs = append(pushArgs, "--tls-verify=false")
		}
		pushArgs = append(pushArgs, image)
		pushCmd := exec.CommandContext(ctx, rt, pushArgs...)
		pushCmd.Stdout = out
		pushCmd.Stderr = out
		if err := pushCmd.Run(); err != nil {
			return fmt.Errorf("registry push failed: %w", err)
		}
	}

	if strings.EqualFold(resolveWithExpr(step, "deploy", ctxVars, secrets), "false") {
		return nil
	}

	cname := resolveWithExpr(step, "container_name", ctxVars, secrets)
	if cname == "" {
		cname = sanitizeContainerNamePart(run.Repo)
	}
	restartPolicy := resolveWithExpr(step, "restart", ctxVars, secrets)
	if restartPolicy == "" {
		restartPolicy = "always"
	}

	runArgs := []string{"run", "-d", "--name", cname, "--restart", restartPolicy}
	for _, p := range splitCommaList(resolveWithExpr(step, "ports", ctxVars, secrets)) {
		runArgs = append(runArgs, "-p", p)
	}
	for _, v := range splitCommaList(resolveWithExpr(step, "volumes", ctxVars, secrets)) {
		runArgs = append(runArgs, "-v", v)
	}
	if netName := resolveWithExpr(step, "network", ctxVars, secrets); netName != "" {
		runArgs = append(runArgs, "--network", netName)
	}
	for _, kv := range splitCommaList(resolveWithExpr(step, "env", ctxVars, secrets)) {
		runArgs = append(runArgs, "-e", kv)
	}
	runArgs = append(runArgs, image)

	sshCfg := parseSSHTargetFromWith(step, ctxVars, secrets)
	if sshCfg.Host == "" {
		// Local container deploy on host
		fmt.Fprintf(out, "[container-deploy] Replacing local container %s with %s...\n", cname, image)
		_ = exec.CommandContext(ctx, rt, "rm", "-f", cname).Run()
		cmd := exec.CommandContext(ctx, rt, runArgs...)
		cmd.Stdout = out
		cmd.Stderr = out
		return cmd.Run()
	}

	// Remote host container deploy over pure-Go SSH
	fmt.Fprintf(out, "[container-deploy] Deploying container %s to %s@%s...\n", cname, sshCfg.User, sshCfg.Host)
	client, err := dialSSHClient(ctx, sshCfg)
	if err != nil {
		return err
	}
	defer client.Close()

	remoteRT := resolveWithExpr(step, "remote_runtime", ctxVars, secrets)
	if remoteRT == "" {
		remoteRT = "podman"
	}
	rtDetect := fmt.Sprintf("RT=$(command -v %s || command -v podman || command -v docker)", shellSingleQuote(remoteRT))

	if shouldPush {
		if regPass != "" && regUser != "" && registry != "" {
			loginRemote := fmt.Sprintf("%s; printf '%%s\\n' %s | \"$RT\" login -u %s --password-stdin %s",
				rtDetect, shellSingleQuote(regPass), shellSingleQuote(regUser), shellSingleQuote(registry))
			if err := runSSHCommand(ctx, client, loginRemote, nil, out); err != nil {
				return fmt.Errorf("remote registry login failed: %w", err)
			}
		}
		if err := runSSHCommand(ctx, client, rtDetect+`; "$RT" pull `+shellSingleQuote(image), nil, out); err != nil {
			return fmt.Errorf("remote pull failed: %w", err)
		}
	} else {
		// Stream built image directly over SSH without needing a registry
		fmt.Fprintf(out, "[container-deploy] Streaming image archive %s over SSH directly to remote host...\n", image)
		tmpTar, err := os.CreateTemp("", "progit-img-*.tar")
		if err != nil {
			return err
		}
		tmpTarPath := tmpTar.Name()
		_ = tmpTar.Close()
		defer os.Remove(tmpTarPath)

		saveCmd := exec.CommandContext(ctx, rt, "save", "-o", tmpTarPath, image)
		saveCmd.Stdout = out
		saveCmd.Stderr = out
		if err := saveCmd.Run(); err != nil {
			return fmt.Errorf("save image tar failed: %w", err)
		}
		f, err := os.Open(tmpTarPath)
		if err != nil {
			return err
		}
		loadErr := runSSHCommand(ctx, client, rtDetect+`; "$RT" load`, f, out)
		_ = f.Close()
		if loadErr != nil {
			return fmt.Errorf("remote image load failed: %w", loadErr)
		}
	}

	var quotedArgs []string
	for _, a := range runArgs {
		quotedArgs = append(quotedArgs, shellSingleQuote(a))
	}
	deployScript := fmt.Sprintf(
		"%s; \"$RT\" rm -f %s >/dev/null 2>&1 || true; \"$RT\" %s && \"$RT\" ps --filter name=%s",
		rtDetect,
		shellSingleQuote(cname),
		strings.Join(quotedArgs, " "),
		shellSingleQuote(cname),
	)
	return runSSHCommand(ctx, client, deployScript, nil, out)
}

// ==============================================================================
// Kubernetes Pod / Deployment Rollout (`progit/k8s-deploy@v1`)
// ==============================================================================

func runKubernetesDeployAction(
	ctx context.Context,
	workDir string,
	step *StepSpec,
	ctxVars, secrets map[string]string,
	out io.Writer,
) error {
	manifestsRel := resolveWithExpr(step, "manifests", ctxVars, secrets)
	if manifestsRel == "" {
		manifestsRel = resolveWithExpr(step, "manifest", ctxVars, secrets)
	}
	inlineYAML := resolveWithExpr(step, "yaml", ctxVars, secrets)
	if manifestsRel == "" && inlineYAML == "" {
		return fmt.Errorf("k8s-deploy requires with.manifests or with.yaml")
	}

	renderedBundle, err := renderK8sManifestBundle(workDir, manifestsRel, inlineYAML, ctxVars, secrets)
	if err != nil {
		return err
	}

	namespace := resolveWithExpr(step, "namespace", ctxVars, secrets)
	k8sContext := resolveWithExpr(step, "context", ctxVars, secrets)
	rolloutTarget := resolveWithExpr(step, "rollout", ctxVars, secrets)
	timeoutStr := resolveWithExpr(step, "timeout", ctxVars, secrets)
	if timeoutStr == "" {
		timeoutStr = "120s"
	}

	kubeconfigRaw := resolveWithExpr(step, "kubeconfig", ctxVars, secrets)
	sshCfg := parseSSHTargetFromWith(step, ctxVars, secrets)

	// Remote cluster apply via SSH when targeting control-plane / bastion over SSH
	if sshCfg.Host != "" && kubeconfigRaw == "" {
		fmt.Fprintf(out, "[k8s-deploy] Applying manifests on cluster via SSH (%s@%s)...\n", sshCfg.User, sshCfg.Host)
		client, err := dialSSHClient(ctx, sshCfg)
		if err != nil {
			return err
		}
		defer client.Close()

		kctlDetect := `KCTL=$(command -v kubectl || echo "k3s kubectl")`
		nsFlag := ""
		if namespace != "" {
			nsFlag = " -n " + shellSingleQuote(namespace)
		}
		if err := runSSHCommand(ctx, client, kctlDetect+"; $KCTL apply"+nsFlag+" -f -", strings.NewReader(renderedBundle), out); err != nil {
			return fmt.Errorf("remote kubectl apply failed: %w", err)
		}
		if rolloutTarget != "" {
			waitCmd := fmt.Sprintf("%s; $KCTL rollout status %s%s --timeout=%s",
				kctlDetect, shellSingleQuote(rolloutTarget), nsFlag, shellSingleQuote(timeoutStr))
			if err := runSSHCommand(ctx, client, waitCmd, nil, out); err != nil {
				return fmt.Errorf("remote rollout wait failed: %w", err)
			}
		}
		return nil
	}

	kctlBin, err := exec.LookPath("kubectl")
	if err != nil {
		return fmt.Errorf("kubectl not found on host; install kubectl or pass ssh host/user/key to apply on cluster control-plane")
	}

	var extraKubeArgs []string
	if kubeconfigRaw != "" {
		kf, err := os.CreateTemp("", "progit-kubeconfig-*")
		if err != nil {
			return err
		}
		kcPath := kf.Name()
		_ = os.Chmod(kcPath, 0600)
		_, _ = kf.WriteString(kubeconfigRaw)
		_ = kf.Close()
		defer os.Remove(kcPath)
		extraKubeArgs = append(extraKubeArgs, "--kubeconfig", kcPath)
	}
	if k8sContext != "" {
		extraKubeArgs = append(extraKubeArgs, "--context", k8sContext)
	}
	if namespace != "" {
		extraKubeArgs = append(extraKubeArgs, "--namespace", namespace)
	}

	applyArgs := append(append([]string{}, extraKubeArgs...), "apply", "-f", "-")
	fmt.Fprintln(out, "[k8s-deploy] Running kubectl apply...")
	applyCmd := exec.CommandContext(ctx, kctlBin, applyArgs...)
	applyCmd.Stdin = strings.NewReader(renderedBundle)
	applyCmd.Stdout = out
	applyCmd.Stderr = out
	if err := applyCmd.Run(); err != nil {
		return fmt.Errorf("kubectl apply failed: %w", err)
	}

	if imageOverride := resolveWithExpr(step, "image", ctxVars, secrets); imageOverride != "" && rolloutTarget != "" {
		setArgs := append(append([]string{}, extraKubeArgs...), "set", "image", rolloutTarget, imageOverride)
		fmt.Fprintf(out, "[k8s-deploy] Updating image on %s...\n", rolloutTarget)
		setCmd := exec.CommandContext(ctx, kctlBin, setArgs...)
		setCmd.Stdout = out
		setCmd.Stderr = out
		if err := setCmd.Run(); err != nil {
			return fmt.Errorf("kubectl set image failed: %w", err)
		}
	}

	if rolloutTarget != "" {
		fmt.Fprintf(out, "[k8s-deploy] Waiting for rollout %s (timeout %s)...\n", rolloutTarget, timeoutStr)
		statusArgs := append(append([]string{}, extraKubeArgs...), "rollout", "status", rolloutTarget, "--timeout="+timeoutStr)
		statusCmd := exec.CommandContext(ctx, kctlBin, statusArgs...)
		statusCmd.Stdout = out
		statusCmd.Stderr = out
		if err := statusCmd.Run(); err != nil {
			return fmt.Errorf("kubectl rollout status failed: %w", err)
		}
	}
	return nil
}

func renderK8sManifestBundle(workDir, manifestsRel, inlineYAML string, ctxVars, secrets map[string]string) (string, error) {
	if inlineYAML != "" {
		return inlineYAML + "\n", nil
	}
	target, err := resolveWorkspacePath(workDir, manifestsRel)
	if err != nil {
		return "", err
	}
	info, err := os.Stat(target)
	if err != nil {
		return "", fmt.Errorf("manifest path %q not found: %w", manifestsRel, err)
	}

	var docs []string
	if !info.IsDir() {
		raw, err := os.ReadFile(target)
		if err != nil {
			return "", err
		}
		docs = append(docs, interpolateExpr(string(raw), ctxVars, secrets))
	} else {
		walkErr := filepath.Walk(target, func(p string, fi os.FileInfo, werr error) error {
			if werr != nil || fi.IsDir() {
				return werr
			}
			lower := strings.ToLower(fi.Name())
			if !strings.HasSuffix(lower, ".yml") && !strings.HasSuffix(lower, ".yaml") {
				return nil
			}
			raw, err := os.ReadFile(p)
			if err != nil {
				return err
			}
			docs = append(docs, interpolateExpr(string(raw), ctxVars, secrets))
			return nil
		})
		if walkErr != nil {
			return "", walkErr
		}
	}
	if len(docs) == 0 {
		return "", fmt.Errorf("no YAML manifests found in %q", manifestsRel)
	}
	return strings.Join(docs, "\n---\n") + "\n", nil
}

func splitCommaList(val string) []string {
	if strings.TrimSpace(val) == "" {
		return nil
	}
	parts := strings.Split(val, ",")
	out := make([]string, 0, len(parts))
	for _, p := range parts {
		if trimmed := strings.TrimSpace(p); trimmed != "" {
			out = append(out, trimmed)
		}
	}
	return out
}

type databaseRunRef struct {
	ID    int64
	Owner string
	Repo  string
}
