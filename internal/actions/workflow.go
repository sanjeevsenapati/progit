package actions

import (
	"fmt"
	"path"
	"strings"
)

// WorkflowSpec represents a parsed .progit/workflows/*.yml or .github/workflows/*.yml definition.
type WorkflowSpec struct {
	Name      string                 `json:"name"`
	Path      string                 `json:"path"`
	On        map[string]TriggerRule `json:"on"`
	Env       map[string]string      `json:"env,omitempty"`
	Jobs      map[string]*JobSpec    `json:"jobs"`
	JobOrder  []string               `json:"job_order"`
}

// TriggerRule defines event filter criteria for a workflow trigger.
type TriggerRule struct {
	Branches []string `json:"branches,omitempty"`
}

// JobSpec describes a single CI/CD job within a workflow.
type JobSpec struct {
	Key            string            `json:"key"`
	Name           string            `json:"name"`
	RunsOn         string            `json:"runs_on"`
	Container      string            `json:"container,omitempty"`
	Needs          []string          `json:"needs,omitempty"`
	If             string            `json:"if,omitempty"`
	TimeoutMinutes int               `json:"timeout_minutes,omitempty"`
	Env            map[string]string `json:"env,omitempty"`
	Steps          []StepSpec        `json:"steps"`
}

// StepSpec describes an individual build or deploy step inside a job.
type StepSpec struct {
	Name             string            `json:"name"`
	Uses             string            `json:"uses,omitempty"`
	Run              string            `json:"run,omitempty"`
	With             map[string]string `json:"with,omitempty"`
	Env              map[string]string `json:"env,omitempty"`
	If               string            `json:"if,omitempty"`
	WorkingDirectory string            `json:"working_directory,omitempty"`
	Shell            string            `json:"shell,omitempty"`
	ContinueOnError  bool              `json:"continue_on_error,omitempty"`
}

// WorkflowSummary describes a discovered repository workflow file for the UI.
type WorkflowSummary struct {
	Name       string   `json:"name"`
	Path       string   `json:"path"`
	Triggers   []string `json:"triggers"`
	JobCount   int      `json:"job_count"`
	ParseError string   `json:"parse_error,omitempty"`
}

// Template describes a ready-to-use CI/CD starter workflow template for developers.
type Template struct {
	ID          string `json:"id"`
	Name        string `json:"name"`
	Category    string `json:"category"`
	Description string `json:"description"`
	Filename    string `json:"filename"`
	Content     string `json:"content"`
}

type yamlLine struct {
	indent int
	raw    string
	text   string
}

func preprocessYAML(src string) []yamlLine {
	rawLines := strings.Split(strings.ReplaceAll(src, "\r\n", "\n"), "\n")
	out := make([]yamlLine, 0, len(rawLines))
	for _, r := range rawLines {
		expanded := strings.ReplaceAll(r, "\t", "  ")
		trimmed := strings.TrimSpace(expanded)
		if trimmed == "" || strings.HasPrefix(trimmed, "#") || trimmed == "---" {
			continue
		}
		indent := len(expanded) - len(strings.TrimLeft(expanded, " "))
		out = append(out, yamlLine{
			indent: indent,
			raw:    expanded,
			text:   trimmed,
		})
	}
	return out
}

func stripInlineComment(val string) string {
	val = strings.TrimSpace(val)
	if val == "" {
		return ""
	}
	inSingle := false
	inDouble := false
	for i := 0; i < len(val); i++ {
		ch := val[i]
		if ch == '\'' && !inDouble {
			inSingle = !inSingle
		} else if ch == '"' && !inSingle && (i == 0 || val[i-1] != '\\') {
			inDouble = !inDouble
		} else if ch == '#' && !inSingle && !inDouble {
			if i == 0 || val[i-1] == ' ' || val[i-1] == '\t' {
				return strings.TrimSpace(val[:i])
			}
		}
	}
	return val
}

func unquoteYAML(val string) string {
	val = strings.TrimSpace(val)
	if len(val) >= 2 {
		if (val[0] == '"' && val[len(val)-1] == '"') || (val[0] == '\'' && val[len(val)-1] == '\'') {
			inner := val[1 : len(val)-1]
			if val[0] == '"' {
				inner = strings.ReplaceAll(inner, `\"`, `"`)
				inner = strings.ReplaceAll(inner, `\n`, "\n")
			} else {
				inner = strings.ReplaceAll(inner, `''`, `'`)
			}
			return inner
		}
	}
	return val
}

func splitKeyValue(line string) (string, string, bool) {
	inSingle := false
	inDouble := false
	for i := 0; i < len(line); i++ {
		ch := line[i]
		if ch == '\'' && !inDouble {
			inSingle = !inSingle
		} else if ch == '"' && !inSingle && (i == 0 || line[i-1] != '\\') {
			inDouble = !inDouble
		} else if ch == ':' && !inSingle && !inDouble {
			if i+1 == len(line) || line[i+1] == ' ' || line[i+1] == '\t' {
				key := unquoteYAML(strings.TrimSpace(line[:i]))
				val := ""
				if i+1 < len(line) {
					val = stripInlineComment(line[i+1:])
				}
				return key, val, true
			}
		}
	}
	return "", "", false
}

func parseFlowList(val string) []string {
	val = strings.TrimSpace(val)
	val = strings.TrimPrefix(val, "[")
	val = strings.TrimSuffix(val, "]")
	if strings.TrimSpace(val) == "" {
		return nil
	}
	parts := strings.Split(val, ",")
	out := make([]string, 0, len(parts))
	for _, p := range parts {
		item := unquoteYAML(strings.TrimSpace(p))
		if item != "" {
			out = append(out, item)
		}
	}
	return out
}

func collectYAMLBlock(lines []yamlLine, idx int, parentIndent int) ([]yamlLine, int) {
	var block []yamlLine
	for idx < len(lines) && lines[idx].indent > parentIndent {
		block = append(block, lines[idx])
		idx++
	}
	return block, idx
}

func parseScalarOrBlock(lines []yamlLine, idx int, keyIndent int, inlineVal string) (string, int) {
	if inlineVal == "|" || inlineVal == "|-" || inlineVal == "|+" || inlineVal == ">" || inlineVal == ">-" {
		folded := strings.HasPrefix(inlineVal, ">")
		var parts []string
		baseIndent := -1
		for idx < len(lines) && lines[idx].indent > keyIndent {
			if baseIndent == -1 {
				baseIndent = lines[idx].indent
			}
			lineText := lines[idx].raw
			if len(lineText) >= baseIndent {
				lineText = strings.TrimRight(lineText[baseIndent:], " \t")
			} else {
				lineText = strings.TrimSpace(lineText)
			}
			parts = append(parts, lineText)
			idx++
		}
		sep := "\n"
		if folded {
			sep = " "
		}
		return strings.Join(parts, sep), idx
	}
	return unquoteYAML(inlineVal), idx
}

func parseStringMap(lines []yamlLine) map[string]string {
	res := make(map[string]string)
	for i := 0; i < len(lines); i++ {
		k, v, ok := splitKeyValue(lines[i].text)
		if !ok {
			continue
		}
		val, next := parseScalarOrBlock(lines, i+1, lines[i].indent, v)
		i = next - 1
		if k != "" {
			res[k] = val
		}
	}
	return res
}

func parseStringListOrScalar(lines []yamlLine, idx int, keyIndent int, inlineVal string) ([]string, int) {
	if inlineVal != "" {
		if strings.HasPrefix(inlineVal, "[") {
			return parseFlowList(inlineVal), idx
		}
		return []string{unquoteYAML(inlineVal)}, idx
	}
	var items []string
	for idx < len(lines) && lines[idx].indent > keyIndent {
		t := lines[idx].text
		if strings.HasPrefix(t, "-") {
			item := unquoteYAML(stripInlineComment(strings.TrimSpace(strings.TrimPrefix(t, "-"))))
			if item != "" {
				items = append(items, item)
			}
		}
		idx++
	}
	return items, idx
}

// ParseWorkflow parses a ProGit/GitHub Actions YAML workflow definition.
func ParseWorkflow(workflowPath, src string) (*WorkflowSpec, error) {
	wf := &WorkflowSpec{
		Path: workflowPath,
		On:   make(map[string]TriggerRule),
		Env:  make(map[string]string),
		Jobs: make(map[string]*JobSpec),
	}

	lines := preprocessYAML(src)
	for i := 0; i < len(lines); i++ {
		ln := lines[i]
		if ln.indent != 0 {
			continue
		}
		key, val, ok := splitKeyValue(ln.text)
		if !ok {
			continue
		}
		switch key {
		case "name":
			wf.Name = unquoteYAML(val)
		case "env":
			block, next := collectYAMLBlock(lines, i+1, ln.indent)
			wf.Env = parseStringMap(block)
			i = next - 1
		case "on":
			if val != "" {
				if strings.HasPrefix(val, "[") {
					for _, ev := range parseFlowList(val) {
						wf.On[strings.ToLower(ev)] = TriggerRule{}
					}
				} else {
					wf.On[strings.ToLower(unquoteYAML(val))] = TriggerRule{}
				}
			} else {
				block, next := collectYAMLBlock(lines, i+1, ln.indent)
				parseOnBlock(block, wf.On)
				i = next - 1
			}
		case "jobs":
			block, next := collectYAMLBlock(lines, i+1, ln.indent)
			parseJobsBlock(block, wf)
			i = next - 1
		}
	}

	if wf.Name == "" {
		wf.Name = strings.TrimSuffix(path.Base(workflowPath), path.Ext(workflowPath))
		if wf.Name == "" || wf.Name == "." {
			wf.Name = "Workflow"
		}
	}
	if len(wf.On) == 0 {
		wf.On["push"] = TriggerRule{}
	}
	if len(wf.Jobs) == 0 {
		return nil, fmt.Errorf("workflow defines no jobs")
	}
	for _, j := range wf.Jobs {
		if j.Name == "" {
			j.Name = j.Key
		}
		if j.TimeoutMinutes <= 0 || j.TimeoutMinutes > 60 {
			j.TimeoutMinutes = 15
		}
	}
	return wf, nil
}

func parseOnBlock(lines []yamlLine, out map[string]TriggerRule) {
	for i := 0; i < len(lines); i++ {
		ln := lines[i]
		k, _, ok := splitKeyValue(ln.text)
		if !ok {
			if strings.HasPrefix(ln.text, "-") {
				ev := strings.ToLower(unquoteYAML(stripInlineComment(strings.TrimSpace(strings.TrimPrefix(ln.text, "-")))))
				if ev != "" {
					out[ev] = TriggerRule{}
				}
			}
			continue
		}
		evName := strings.ToLower(k)
		rule := TriggerRule{}
		sub, next := collectYAMLBlock(lines, i+1, ln.indent)
		for j := 0; j < len(sub); j++ {
			sk, sv, sok := splitKeyValue(sub[j].text)
			if !sok {
				continue
			}
			if sk == "branches" || sk == "branches-ignore" {
				items, nidx := parseStringListOrScalar(sub, j+1, sub[j].indent, sv)
				if sk == "branches" {
					rule.Branches = append(rule.Branches, items...)
				}
				j = nidx - 1
			}
		}
		out[evName] = rule
		i = next - 1
	}
}

func parseJobsBlock(lines []yamlLine, wf *WorkflowSpec) {
	if len(lines) == 0 {
		return
	}
	jobIndent := lines[0].indent
	for i := 0; i < len(lines); i++ {
		ln := lines[i]
		if ln.indent != jobIndent {
			continue
		}
		jobKey, _, ok := splitKeyValue(ln.text)
		if !ok || jobKey == "" {
			continue
		}
		job := &JobSpec{
			Key:    jobKey,
			RunsOn: "progit-local",
			Env:    make(map[string]string),
		}
		block, next := collectYAMLBlock(lines, i+1, ln.indent)
		for j := 0; j < len(block); j++ {
			subLn := block[j]
			sk, sv, sok := splitKeyValue(subLn.text)
			if !sok {
				continue
			}
			switch sk {
			case "name":
				job.Name = unquoteYAML(sv)
			case "runs-on":
				job.RunsOn = unquoteYAML(sv)
			case "container":
				if sv != "" {
					job.Container = unquoteYAML(sv)
				} else {
					cBlock, nidx := collectYAMLBlock(block, j+1, subLn.indent)
					cMap := parseStringMap(cBlock)
					if img := strings.TrimSpace(cMap["image"]); img != "" {
						job.Container = img
					}
					j = nidx - 1
				}
			case "if":
				job.If = unquoteYAML(sv)
			case "timeout-minutes":
				var tm int
				_, _ = fmt.Sscanf(unquoteYAML(sv), "%d", &tm)
				job.TimeoutMinutes = tm
			case "needs":
				items, nidx := parseStringListOrScalar(block, j+1, subLn.indent, sv)
				job.Needs = append(job.Needs, items...)
				j = nidx - 1
			case "env":
				envBlock, nidx := collectYAMLBlock(block, j+1, subLn.indent)
				job.Env = parseStringMap(envBlock)
				j = nidx - 1
			case "steps":
				stepsBlock, nidx := collectYAMLBlock(block, j+1, subLn.indent)
				job.Steps = parseStepsBlock(stepsBlock)
				j = nidx - 1
			}
		}
		wf.Jobs[jobKey] = job
		wf.JobOrder = append(wf.JobOrder, jobKey)
		i = next - 1
	}
}

func parseStepsBlock(lines []yamlLine) []StepSpec {
	var steps []StepSpec
	var cur *StepSpec
	baseIndent := -1

	flush := func() {
		if cur != nil {
			if cur.Name == "" {
				if cur.Uses != "" {
					cur.Name = "Run " + cur.Uses
				} else {
					firstLine := strings.SplitN(strings.TrimSpace(cur.Run), "\n", 2)[0]
					if len(firstLine) > 48 {
						firstLine = firstLine[:48] + "..."
					}
					if firstLine == "" {
						firstLine = fmt.Sprintf("Step %d", len(steps)+1)
					}
					cur.Name = firstLine
				}
			}
			steps = append(steps, *cur)
			cur = nil
		}
	}

	for i := 0; i < len(lines); i++ {
		ln := lines[i]
		if strings.HasPrefix(ln.text, "-") && (baseIndent == -1 || ln.indent <= baseIndent) {
			if baseIndent == -1 {
				baseIndent = ln.indent
			}
			flush()
			cur = &StepSpec{
				With: make(map[string]string),
				Env:  make(map[string]string),
			}
			rest := strings.TrimSpace(strings.TrimPrefix(ln.text, "-"))
			if rest != "" {
				if k, v, ok := splitKeyValue(rest); ok {
					val, next := parseScalarOrBlock(lines, i+1, ln.indent, v)
					applyStepField(cur, k, val, lines, &i, next, ln.indent)
					continue
				}
			}
			continue
		}

		if cur == nil {
			continue
		}

		k, v, ok := splitKeyValue(ln.text)
		if !ok {
			continue
		}
		switch k {
		case "env":
			blk, next := collectYAMLBlock(lines, i+1, ln.indent)
			cur.Env = parseStringMap(blk)
			i = next - 1
		case "with":
			blk, next := collectYAMLBlock(lines, i+1, ln.indent)
			cur.With = parseStringMap(blk)
			i = next - 1
		default:
			val, next := parseScalarOrBlock(lines, i+1, ln.indent, v)
			applyStepField(cur, k, val, lines, &i, next, ln.indent)
		}
	}
	flush()
	return steps
}

func applyStepField(step *StepSpec, key, val string, lines []yamlLine, i *int, next int, indent int) {
	switch key {
	case "name":
		step.Name = val
	case "uses":
		step.Uses = val
	case "run":
		step.Run = val
	case "if":
		step.If = val
	case "working-directory":
		step.WorkingDirectory = val
	case "shell":
		step.Shell = val
	case "continue-on-error":
		step.ContinueOnError = strings.EqualFold(val, "true")
	case "env":
		blk, n := collectYAMLBlock(lines, *i+1, indent)
		step.Env = parseStringMap(blk)
		next = n
	case "with":
		blk, n := collectYAMLBlock(lines, *i+1, indent)
		step.With = parseStringMap(blk)
		next = n
	}
	if next > *i+1 {
		*i = next - 1
	}
}

// MatchesEvent returns true when the workflow should execute for event and branch.
func (wf *WorkflowSpec) MatchesEvent(event, branch string) bool {
	ev := strings.ToLower(strings.TrimSpace(event))
	if ev == "workflow_dispatch" || ev == "manual" {
		return true
	}
	rule, ok := wf.On[ev]
	if !ok {
		return false
	}
	if len(rule.Branches) == 0 || branch == "" {
		return true
	}
	for _, pat := range rule.Branches {
		if matchBranchPattern(pat, branch) {
			return true
		}
	}
	return false
}

func matchBranchPattern(pattern, branch string) bool {
	pattern = strings.TrimSpace(pattern)
	if pattern == "" || pattern == "*" || pattern == "**" || pattern == branch {
		return true
	}
	if strings.HasSuffix(pattern, "/**") {
		prefix := strings.TrimSuffix(pattern, "**")
		return strings.HasPrefix(branch, prefix)
	}
	matched, err := path.Match(pattern, branch)
	return err == nil && matched
}

// OrderJobs returns jobs sorted respecting `needs` dependencies while preserving YAML order.
func (wf *WorkflowSpec) OrderJobs() ([]*JobSpec, error) {
	state := make(map[string]int, len(wf.Jobs)) // 0=unvisited, 1=visiting, 2=visited
	ordered := make([]*JobSpec, 0, len(wf.Jobs))

	var visit func(key string) error
	visit = func(key string) error {
		switch state[key] {
		case 1:
			return fmt.Errorf("cyclic job dependency involving %q", key)
		case 2:
			return nil
		}
		job, ok := wf.Jobs[key]
		if !ok {
			return nil
		}
		state[key] = 1
		for _, dep := range job.Needs {
			if _, exists := wf.Jobs[dep]; !exists {
				return fmt.Errorf("job %q depends on unknown job %q", key, dep)
			}
			if err := visit(dep); err != nil {
				return err
			}
		}
		state[key] = 2
		ordered = append(ordered, job)
		return nil
	}

	for _, key := range wf.JobOrder {
		if err := visit(key); err != nil {
			return nil, err
		}
	}
	return ordered, nil
}

// StarterTemplates returns built-in, ready-to-use CI/CD templates for developers.
func StarterTemplates() []Template {
	return []Template{
		{
			ID:          "hello-ci",
			Name:        "Quickstart / Hello World CI (Works on Any Repo)",
			Category:    "Starter",
			Description: "Runs on any repository immediately, prints pipeline environment details, and uploads a build report artifact.",
			Filename:    ".progit/workflows/quickstart.yml",
			Content: `name: Quickstart CI
on:
  push:
    branches: [main]
  pull_request:
    branches: [main]
  workflow_dispatch:

jobs:
  verify:
    name: Build & Package Summary
    steps:
      - name: Checkout repository
        uses: actions/checkout@v4
      - name: Inspect repository & build info
        run: |
          mkdir -p dist
          echo "Repository: $PROGIT_OWNER/$PROGIT_REPO" | tee dist/build-report.txt
          echo "Branch:     $PROGIT_BRANCH ($PROGIT_SHA)" | tee -a dist/build-report.txt
          echo "Triggered:  $PROGIT_EVENT by $PROGIT_ACTOR" | tee -a dist/build-report.txt
          ls -la
      - name: Upload build report
        uses: actions/upload-artifact@v4
        with:
          name: build-report
          path: dist/build-report.txt
`,
		},
		{
			ID:          "go-ci",
			Name:        "Go Build, Test & Binary Artifact",
			Category:    "Backend",
			Description: "Runs go test, builds a static binary, and saves it as a downloadable artifact (requires go.mod).",
			Filename:    ".progit/workflows/go-ci.yml",
			Content: `name: Go Build & Test
on:
  push:
    branches: [main]
  pull_request:
    branches: [main]
  workflow_dispatch:

jobs:
  build:
    name: Test & Compile
    steps:
      - name: Checkout code
        uses: actions/checkout@v4
      - name: Run unit tests
        run: |
          if [ ! -f go.mod ]; then
            echo "Error: go.mod not found. Add Go source files or try the Quickstart CI template."
            exit 1
          fi
          go test -v ./...
      - name: Build binary
        run: |
          mkdir -p dist
          go build -o dist/app .
      - name: Save binary artifact
        uses: actions/upload-artifact@v4
        with:
          name: app-binary
          path: dist/app
`,
		},
		{
			ID:          "java-ci",
			Name:        "Java Build, Test & JAR Artifact (Maven / Gradle / JDK)",
			Category:    "Backend",
			Description: "Builds and tests Java projects via Maven (pom.xml), Gradle, or javac/jar and uploads JAR artifacts.",
			Filename:    ".progit/workflows/java-ci.yml",
			Content: `name: Java Build & Test
on:
  push:
    branches: [main]
  pull_request:
    branches: [main]
  workflow_dispatch:

jobs:
  build:
    name: Compile, Test & Package JAR
    steps:
      - name: Checkout code
        uses: actions/checkout@v4
      - name: Check Java toolchain
        run: java -version && javac -version
      - name: Build, test & package
        run: |
          set -eu
          mkdir -p dist
          if [ -f pom.xml ]; then
            mvn -B test package
            cp target/*.jar dist/
          elif [ -f gradlew ]; then
            chmod +x gradlew
            ./gradlew test build
            cp build/libs/*.jar dist/
          else
            mkdir -p build/classes
            find src -name "*.java" > sources.txt || find . -name "*.java" > sources.txt
            javac -d build/classes @sources.txt
            jar --create --file dist/app.jar --main-class com.progit.App -C build/classes . 2>/dev/null || jar -cf dist/app.jar -C build/classes .
          fi
      - name: Upload JAR artifact
        uses: actions/upload-artifact@v4
        with:
          name: java-jar
          path: dist
`,
		},
		{
			ID:          "java-maven-container",
			Name:        "Java Maven Container Build (Podman / Docker)",
			Category:    "Containers",
			Description: "Pulls/uses maven:3.9-eclipse-temurin-17 multi-arch container automatically, compiles & tests Java, and extracts JAR artifacts.",
			Filename:    ".progit/workflows/java-maven-container.yml",
			Content: `name: Java Maven Container Build
on:
  push:
    branches: [main]
  pull_request:
    branches: [main]
  workflow_dispatch:

jobs:
  build:
    name: Containerized Maven Build
    container: maven:3.9-eclipse-temurin-17
    steps:
      - name: Checkout code
        uses: actions/checkout@v4
      - name: Compile, test & package inside container
        run: |
          set -eu
          java -version
          mvn -version
          mkdir -p dist
          if [ -f pom.xml ]; then
            mvn -B test package
            cp target/*.jar dist/
          else
            mkdir -p build/classes
            find src -name "*.java" > sources.txt || find . -name "*.java" > sources.txt
            javac -d build/classes @sources.txt
            jar --create --file dist/app.jar --main-class com.progit.App -C build/classes . 2>/dev/null || jar -cf dist/app.jar -C build/classes .
          fi
      - name: Upload JAR artifact
        uses: actions/upload-artifact@v4
        with:
          name: java-jar
          path: dist
`,
		},
		{
			ID:          "node-vite-pages",
			Name:        "Node.js / Vite Build & ProGit Pages Deploy",
			Category:    "Frontend",
			Description: "Installs npm dependencies, runs Vite production build, and deploys directly to ProGit Pages.",
			Filename:    ".progit/workflows/web-deploy.yml",
			Content: `name: Web Build & Deploy
on:
  push:
    branches: [main]
  workflow_dispatch:

jobs:
  build-and-deploy:
    name: Build & Publish to Pages
    steps:
      - name: Checkout repository
        uses: actions/checkout@v4
      - name: Install & Build
        run: |
          npm ci || npm install
          npm run build
      - name: Deploy to ProGit Pages
        if: github.ref == 'refs/heads/main'
        uses: progit/deploy-pages@v1
        with:
          path: dist
          branch: gh-pages
`,
		},
		{
			ID:          "python-ci",
			Name:        "Python Test & Package",
			Category:    "Backend",
			Description: "Creates a virtual environment, installs requirements, and executes pytest/unittest.",
			Filename:    ".progit/workflows/python-ci.yml",
			Content: `name: Python CI
on:
  push:
    branches: [main]
  pull_request:
    branches: [main]
  workflow_dispatch:

jobs:
  test:
    name: Install & Run Tests
    steps:
      - name: Checkout repository
        uses: actions/checkout@v4
      - name: Install dependencies & test
        run: |
          python3 -m venv .venv
          . .venv/bin/activate
          if [ -f requirements.txt ]; then pip install -r requirements.txt; fi
          if command -v pytest >/dev/null 2>&1; then pytest; else python3 -m unittest discover; fi
`,
		},
		{
			ID:          "ssh-deploy",
			Name:        "SCP & Configure Server (Ansible-Style Pure-Go SSH + Systemd)",
			Category:    "Deploy",
			Description: "Builds your artifact, uploads atomically via built-in SCP, configures systemd/playbook tasks, and verifies service health.",
			Filename:    ".progit/workflows/ssh-deploy.yml",
			Content: `name: SCP & Configure Server Deploy
on:
  push:
    branches: [main]
  workflow_dispatch:

jobs:
  build-and-deploy:
    name: Build, SCP Upload & Configure Service
    steps:
      - name: Checkout repository
        uses: actions/checkout@v4
      - name: Build release package
        run: |
          mkdir -p dist
          # Example: replace with mvn package / go build / npm run build
          cp -r . dist/ 2>/dev/null || true
          echo "Build SHA=$PROGIT_SHA" > dist/BUILD_INFO
      - name: Upload & configure remote server via SSH/SCP
        if: github.ref == 'refs/heads/main'
        uses: progit/ssh-deploy@v1
        with:
          host: ${{ secrets.DEPLOY_HOST }}
          user: ${{ secrets.DEPLOY_USER }}
          key: ${{ secrets.SSH_PRIVATE_KEY }}
          source: dist/app.jar
          target: /srv/myapp/app.jar
          atomic: "true"
          systemd_service: myapp
          systemd_exec: /usr/bin/java -jar /srv/myapp/app.jar
          health_url: http://localhost:8080/health
          # Optional: run an Ansible playbook file in your repo instead of/with systemd:
          # playbook: deploy/playbook.yml
`,
		},
		{
			ID:          "container-build",
			Name:        "Docker / Podman Build, Push & Deploy Container",
			Category:    "Containers",
			Description: "Builds OCI image with Docker/Podman, pushes to registry (or streams directly over SSH), and restarts container.",
			Filename:    ".progit/workflows/container-deploy.yml",
			Content: `name: Container Build & Deploy
on:
  push:
    branches: [main]
  workflow_dispatch:

jobs:
  deploy:
    name: Build & Deploy Container
    steps:
      - name: Checkout repository
        uses: actions/checkout@v4
      - name: Build, push & deploy container (Docker / Podman)
        uses: progit/container-deploy@v1
        with:
          runtime: auto
          image: ghcr.io/${{ github.repository }}:latest
          registry_user: ${{ secrets.REGISTRY_USER }}
          registry_token: ${{ secrets.REGISTRY_TOKEN }}
          # Optional: omit host/user/key to deploy locally, or set them to deploy to a remote server:
          host: ${{ secrets.DEPLOY_HOST }}
          user: ${{ secrets.DEPLOY_USER }}
          key: ${{ secrets.SSH_PRIVATE_KEY }}
          container_name: myapp
          ports: "8080:8080"
          restart: always
`,
		},
		{
			ID:          "k8s-deploy",
			Name:        "Kubernetes Pod / Deployment Rollout",
			Category:    "Deploy",
			Description: "Builds container image and deploys Pods/Deployments to Kubernetes via KUBECONFIG or control-plane SSH.",
			Filename:    ".progit/workflows/k8s-deploy.yml",
			Content: `name: Kubernetes Deploy
on:
  push:
    branches: [main]
  workflow_dispatch:

jobs:
  deploy-k8s:
    name: Build Image & Rollout to Kubernetes
    steps:
      - name: Checkout repository
        uses: actions/checkout@v4
      - name: Build & push image to registry
        uses: progit/container-deploy@v1
        with:
          runtime: auto
          image: ghcr.io/${{ github.repository }}:latest
          registry_user: ${{ secrets.REGISTRY_USER }}
          registry_token: ${{ secrets.REGISTRY_TOKEN }}
          deploy: "false"
      - name: Apply manifests & wait for rollout
        uses: progit/k8s-deploy@v1
        with:
          manifests: deploy/k8s
          namespace: default
          kubeconfig: ${{ secrets.KUBECONFIG }}
          rollout: deployment/myapp
          timeout: 120s
          # Alternatively, omit kubeconfig and target a cluster node over SSH:
          # host: ${{ secrets.K8S_SSH_HOST }}
          # user: ${{ secrets.K8S_SSH_USER }}
          # key: ${{ secrets.SSH_PRIVATE_KEY }}
`,
		},
		{
			ID:          "webhook-deploy",
			Name:        "Build, Archive & Webhook Deploy",
			Category:    "Deploy",
			Description: "Builds your application, uploads a downloadable release artifact, and notifies your deploy webhook.",
			Filename:    ".progit/workflows/build-and-webhook.yml",
			Content: `name: Build & Trigger Deploy
on:
  push:
    branches: [main]
  workflow_dispatch:

jobs:
  package:
    name: Package Build
    steps:
      - name: Checkout repository
        uses: actions/checkout@v4
      - name: Build package
        run: |
          mkdir -p dist
          tar -czf dist/release.tar.gz --exclude=.git --exclude=dist .
      - name: Upload release bundle
        uses: actions/upload-artifact@v4
        with:
          name: release-bundle
          path: dist/release.tar.gz
  deploy:
    name: Notify Deployment Endpoint
    needs: [package]
    steps:
      - name: Call deploy webhook
        env:
          DEPLOY_WEBHOOK_URL: ${{ secrets.DEPLOY_WEBHOOK_URL }}
        run: |
          curl -fsSL -X POST "$DEPLOY_WEBHOOK_URL" \
            -H "Content-Type: application/json" \
            -d "{\"repo\":\"$PROGIT_OWNER/$PROGIT_REPO\",\"sha\":\"$PROGIT_SHA\",\"branch\":\"$PROGIT_BRANCH\"}"
`,
		},
		{
			ID:          "secret-scan",
			Name:        "Security & Secret Leak Scan (Preconfigured)",
			Category:    "Security",
			Description: "Scans commits and files for plaintext passwords, private keys, API tokens, JWTs, and DB URLs before code merges.",
			Filename:    ".progit/workflows/security-scan.yml",
			Content: `name: Security & Secret Leak Scan
on:
  push:
    branches: [main, dev]
  pull_request:
    branches: [main]
  workflow_dispatch:

jobs:
  secret-leak-check:
    name: Secret & Plaintext Password Scan
    steps:
      - name: Checkout repository
        uses: actions/checkout@v4
      - name: Scan source code for secrets and password leaks
        uses: progit/secret-scan@v1
        with:
          path: .
          min_severity: medium
          fail_on_findings: "true"
          ignore_placeholders: "true"
          report_path: dist/secret-scan-report.txt
      - name: Upload redacted scan report
        uses: actions/upload-artifact@v4
        with:
          name: secret-scan-report
          path: dist/secret-scan-report.txt
`,
		},
		{
			ID:          "maven-artifactory",
			Name:        "Java Maven Build & Publish to ProGit Artifactory",
			Category:    "Packages",
			Description: "Builds a Maven JAR inside maven:3.9-eclipse-temurin-17 and publishes the versioned artifact to ProGit's built-in Package Artifactory.",
			Filename:    ".progit/workflows/maven-artifactory.yml",
			Content: `name: Maven Build & Artifactory Publish
on:
  push:
    branches: [main]
  workflow_dispatch:

jobs:
  build-and-publish:
    name: Maven Build & Publish Package
    container: maven:3.9-eclipse-temurin-17
    steps:
      - name: Checkout repository
        uses: actions/checkout@v4
      - name: Build & test with Maven
        run: mvn -B test package
      - name: Publish JAR to ProGit Artifactory
        uses: progit/publish-package@v1
        with:
          type: generic
          version: 1.0.${{ github.run_number }}
          path: target/*.jar
`,
		},
	}
}
