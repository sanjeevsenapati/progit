package api

import (
	"bytes"
	"encoding/csv"
	"encoding/json"
	"fmt"
	"net/http"
	"strconv"
	"strings"

	"progit.io/progit/internal/auth"
	"progit.io/progit/internal/database"
)

func (r *Router) requireSprintsEnabled(w http.ResponseWriter) bool {
	if !r.cfg.Features.EnableSprints {
		jsonError(w, http.StatusForbidden, "Sprints & Project Management is disabled by administrator")
		return false
	}
	return true
}

func (r *Router) handleListSprints(w http.ResponseWriter, req *http.Request) {
	if !r.requireSprintsEnabled(w) {
		return
	}
	user := auth.AuthenticateRequest(req)
	owner := req.PathValue("owner")
	repoName := req.PathValue("repo")

	repo, err := database.GetRepositoryByName(owner, repoName)
	if err != nil || repo == nil {
		jsonError(w, http.StatusNotFound, "Repository not found")
		return
	}
	if user == nil || !database.IsUserPartOfRepo(user, repo) {
		jsonError(w, http.StatusForbidden, "Organization or repository membership required to access sprints")
		return
	}

	sprints, err := database.ListSprintsByRepo(repo.ID)
	if err != nil {
		jsonError(w, http.StatusInternalServerError, "Failed to load sprints")
		return
	}
	issues, err := database.ListIssuesFiltered(repo.ID, false, "all", "")
	if err != nil {
		jsonError(w, http.StatusInternalServerError, "Failed to load tickets")
		return
	}

	jsonResponse(w, http.StatusOK, map[string]any{
		"sprints": sprints,
		"issues":  issues,
	})
}

func (r *Router) handleCreateSprint(w http.ResponseWriter, req *http.Request) {
	if !r.requireSprintsEnabled(w) {
		return
	}
	user := auth.AuthenticateRequest(req)
	if user == nil {
		jsonError(w, http.StatusUnauthorized, "Unauthorized")
		return
	}
	owner := req.PathValue("owner")
	repoName := req.PathValue("repo")
	repo, err := database.GetRepositoryByName(owner, repoName)
	if err != nil || repo == nil {
		jsonError(w, http.StatusNotFound, "Repository not found")
		return
	}
	if !database.CanUserAccessRepo(user, repo, true) {
		jsonError(w, http.StatusForbidden, "Write access required")
		return
	}
	if repo.IsArchived {
		jsonError(w, http.StatusBadRequest, "Repository is archived and read-only")
		return
	}

	var body struct {
		Name      string `json:"name"`
		Goal      string `json:"goal"`
		StartDate string `json:"start_date"`
		EndDate   string `json:"end_date"`
	}
	if err := json.NewDecoder(req.Body).Decode(&body); err != nil {
		jsonError(w, http.StatusBadRequest, "Invalid JSON payload")
		return
	}
	name := strings.TrimSpace(body.Name)
	if name == "" {
		jsonError(w, http.StatusBadRequest, "Sprint name is required")
		return
	}

	sprint, err := database.CreateSprint(repo.ID, name, body.Goal, body.StartDate, body.EndDate, user.ID)
	if err != nil {
		jsonError(w, http.StatusInternalServerError, "Failed to create sprint: "+err.Error())
		return
	}

	database.CreateActivity(user.ID, user.Username, &repo.ID, owner+"/"+repoName, "sprint_create", sprint.Name)
	jsonResponse(w, http.StatusCreated, sprint)
}

func (r *Router) handleStartSprint(w http.ResponseWriter, req *http.Request) {
	if !r.requireSprintsEnabled(w) {
		return
	}
	user := auth.AuthenticateRequest(req)
	if user == nil {
		jsonError(w, http.StatusUnauthorized, "Unauthorized")
		return
	}
	owner := req.PathValue("owner")
	repoName := req.PathValue("repo")
	sprintID, _ := strconv.ParseInt(req.PathValue("id"), 10, 64)

	repo, err := database.GetRepositoryByName(owner, repoName)
	if err != nil || repo == nil {
		jsonError(w, http.StatusNotFound, "Repository not found")
		return
	}
	if !database.CanUserAccessRepo(user, repo, true) {
		jsonError(w, http.StatusForbidden, "Write access required")
		return
	}

	existing, err := database.GetSprintByID(repo.ID, sprintID)
	if err != nil || existing == nil {
		jsonError(w, http.StatusNotFound, "Sprint not found")
		return
	}
	if existing.Status == "completed" {
		jsonError(w, http.StatusBadRequest, "Closed sprint cannot be reopened")
		return
	}

	updated, err := database.StartSprint(repo.ID, sprintID)
	if err != nil {
		jsonError(w, http.StatusInternalServerError, "Failed to start sprint")
		return
	}

	database.CreateActivity(user.ID, user.Username, &repo.ID, owner+"/"+repoName, "sprint_start", updated.Name)
	jsonResponse(w, http.StatusOK, updated)
}

func (r *Router) handleCompleteSprint(w http.ResponseWriter, req *http.Request) {
	if !r.requireSprintsEnabled(w) {
		return
	}
	user := auth.AuthenticateRequest(req)
	if user == nil {
		jsonError(w, http.StatusUnauthorized, "Unauthorized")
		return
	}
	owner := req.PathValue("owner")
	repoName := req.PathValue("repo")
	sprintID, _ := strconv.ParseInt(req.PathValue("id"), 10, 64)

	repo, err := database.GetRepositoryByName(owner, repoName)
	if err != nil || repo == nil {
		jsonError(w, http.StatusNotFound, "Repository not found")
		return
	}
	if !database.CanUserAccessRepo(user, repo, true) {
		jsonError(w, http.StatusForbidden, "Write access required")
		return
	}

	existing, err := database.GetSprintByID(repo.ID, sprintID)
	if err != nil || existing == nil {
		jsonError(w, http.StatusNotFound, "Sprint not found")
		return
	}
	if existing.Status == "completed" {
		jsonError(w, http.StatusBadRequest, "Closed sprint cannot be reopened")
		return
	}

	var body struct {
		RolloverSprintID *int64 `json:"rollover_sprint_id"`
	}
	_ = json.NewDecoder(req.Body).Decode(&body)

	updated, err := database.CompleteSprint(repo.ID, sprintID, body.RolloverSprintID)
	if err != nil {
		jsonError(w, http.StatusInternalServerError, "Failed to complete sprint")
		return
	}

	database.CreateActivity(user.ID, user.Username, &repo.ID, owner+"/"+repoName, "sprint_complete", updated.Name)
	jsonResponse(w, http.StatusOK, updated)
}

func formatStatusColumnLabel(col string) string {
	switch database.NormalizeStatusColumn(col) {
	case "todo":
		return "To Do"
	case "in_progress":
		return "In Progress"
	case "in_review":
		return "In Review"
	case "done":
		return "Done"
	default:
		return col
	}
}

func (r *Router) handleUpdateIssueTicket(w http.ResponseWriter, req *http.Request) {
	user := auth.AuthenticateRequest(req)
	if user == nil {
		jsonError(w, http.StatusUnauthorized, "Unauthorized")
		return
	}
	owner := req.PathValue("owner")
	repoName := req.PathValue("repo")
	index, _ := strconv.ParseInt(req.PathValue("index"), 10, 64)

	repo, err := database.GetRepositoryByName(owner, repoName)
	if err != nil || repo == nil {
		jsonError(w, http.StatusNotFound, "Repository not found")
		return
	}
	if !database.CanUserAccessRepo(user, repo, true) {
		jsonError(w, http.StatusForbidden, "Write access required")
		return
	}
	if repo.IsArchived {
		jsonError(w, http.StatusBadRequest, "Repository is archived and read-only")
		return
	}

	issue, err := database.GetIssueByIndex(repo.ID, index)
	if err != nil || issue == nil {
		jsonError(w, http.StatusNotFound, "Issue not found")
		return
	}
	if err := database.CheckIssueTaskMutable(issue); err != nil {
		jsonError(w, http.StatusBadRequest, err.Error())
		return
	}

	var body struct {
		IssueType    *string `json:"issue_type"`
		Priority     *string `json:"priority"`
		StoryPoints  *int    `json:"story_points"`
		SprintID     *int64  `json:"sprint_id"`
		ClearSprint  bool    `json:"clear_sprint"`
		StatusColumn *string `json:"status_column"`
		DueDate      *string `json:"due_date"`
		Labels       *string `json:"labels"`
		Reviewer     *string `json:"reviewer"`
	}
	if err := json.NewDecoder(req.Body).Decode(&body); err != nil {
		jsonError(w, http.StatusBadRequest, "Invalid JSON payload")
		return
	}

	if body.StatusColumn != nil {
		nextCol := database.NormalizeStatusColumn(*body.StatusColumn)
		if nextCol == "done" && issue.StatusColumn != "done" && !issue.ReviewApproved {
			jsonError(w, http.StatusBadRequest, "Task cannot move to Done until reviewed and approved")
			return
		}
	}

	var reviewerUpdated *database.Issue
	var reviewerHistoryMsg string
	if body.Reviewer != nil {
		trimmed := strings.TrimSpace(*body.Reviewer)
		if trimmed == "" {
			if issue.ReviewerID != nil {
				prevName := issue.ReviewerName
				reviewerUpdated, err = database.UpdateIssueReviewer(issue.ID, nil)
				if err != nil {
					jsonError(w, http.StatusInternalServerError, "Failed to update reviewer")
					return
				}
				if prevName != "" {
					reviewerHistoryMsg = fmt.Sprintf("removed reviewer @%s", prevName)
				} else {
					reviewerHistoryMsg = "cleared reviewer"
				}
			}
		} else {
			targetReviewer, uErr := database.GetUserByUsername(trimmed)
			if uErr != nil || targetReviewer == nil {
				jsonError(w, http.StatusBadRequest, "Reviewer user not found")
				return
			}
			if !database.IsEligibleAssignee(repo, targetReviewer) {
				jsonError(w, http.StatusBadRequest, "Reviewer must be a collaborator or owner of this repository")
				return
			}
			if issue.ReviewerID == nil || *issue.ReviewerID != targetReviewer.ID {
				reviewerUpdated, err = database.UpdateIssueReviewer(issue.ID, &targetReviewer.ID)
				if err != nil {
					jsonError(w, http.StatusInternalServerError, "Failed to update reviewer")
					return
				}
				reviewerHistoryMsg = fmt.Sprintf("assigned reviewer @%s", targetReviewer.Username)
			}
		}
	}

	updated, err := database.UpdateIssueTicketMeta(
		issue.ID,
		body.IssueType,
		body.Priority,
		body.StoryPoints,
		body.SprintID,
		body.ClearSprint,
		body.StatusColumn,
		body.DueDate,
		body.Labels,
	)
	if err != nil {
		if strings.Contains(err.Error(), "reviewed and approved") || strings.Contains(err.Error(), "approved by the reviewer") || strings.Contains(err.Error(), "closed sprint") || strings.Contains(err.Error(), "sprint not found") || strings.Contains(err.Error(), "Done state") {
			jsonError(w, http.StatusBadRequest, err.Error())
			return
		}
		jsonError(w, http.StatusInternalServerError, "Failed to update ticket")
		return
	}
	if updated == nil && reviewerUpdated != nil {
		updated = reviewerUpdated
	}

	// Track task history in the comment section
	var historyParts []string
	if issue.StatusColumn != updated.StatusColumn {
		historyParts = append(historyParts, fmt.Sprintf("moved task from %s to %s", formatStatusColumnLabel(issue.StatusColumn), formatStatusColumnLabel(updated.StatusColumn)))
	}
	oldSprintID := int64(0)
	if issue.SprintID != nil {
		oldSprintID = *issue.SprintID
	}
	newSprintID := int64(0)
	if updated.SprintID != nil {
		newSprintID = *updated.SprintID
	}
	if oldSprintID != newSprintID {
		if newSprintID == 0 {
			historyParts = append(historyParts, "moved task back to Backlog")
		} else {
			historyParts = append(historyParts, fmt.Sprintf("assigned task to Sprint #%d", newSprintID))
		}
	}
	if reviewerHistoryMsg != "" {
		historyParts = append(historyParts, reviewerHistoryMsg)
	}
	if issue.Priority != updated.Priority {
		historyParts = append(historyParts, fmt.Sprintf("changed priority from %s to %s", issue.Priority, updated.Priority))
	}
	if issue.StoryPoints != updated.StoryPoints {
		historyParts = append(historyParts, fmt.Sprintf("changed story points from %d to %d", issue.StoryPoints, updated.StoryPoints))
	}
	if issue.IssueType != updated.IssueType {
		historyParts = append(historyParts, fmt.Sprintf("changed type from %s to %s", issue.IssueType, updated.IssueType))
	}
	if issue.DueDate != updated.DueDate {
		if updated.DueDate == "" {
			historyParts = append(historyParts, "cleared due date")
		} else {
			historyParts = append(historyParts, fmt.Sprintf("set due date to %s", updated.DueDate))
		}
	}
	if len(historyParts) > 0 {
		_, _ = database.AddComment(issue.ID, user.ID, "history", strings.Join(historyParts, "; "))
	}

	database.CreateActivity(user.ID, user.Username, &repo.ID, owner+"/"+repoName, "ticket_update", fmt.Sprintf("#%d (%s/%s/%dpts)", index, updated.StatusColumn, updated.Priority, updated.StoryPoints))
	jsonResponse(w, http.StatusOK, updated)
}

func (r *Router) handleReviewIssueTicket(w http.ResponseWriter, req *http.Request) {
	user := auth.AuthenticateRequest(req)
	if user == nil {
		jsonError(w, http.StatusUnauthorized, "Unauthorized")
		return
	}
	owner := req.PathValue("owner")
	repoName := req.PathValue("repo")
	index, _ := strconv.ParseInt(req.PathValue("index"), 10, 64)

	repo, err := database.GetRepositoryByName(owner, repoName)
	if err != nil || repo == nil {
		jsonError(w, http.StatusNotFound, "Repository not found")
		return
	}
	if !database.CanUserAccessRepo(user, repo, false) {
		jsonError(w, http.StatusForbidden, "Repository access required")
		return
	}
	if repo.IsArchived {
		jsonError(w, http.StatusBadRequest, "Repository is archived and read-only")
		return
	}

	issue, err := database.GetIssueByIndex(repo.ID, index)
	if err != nil || issue == nil {
		jsonError(w, http.StatusNotFound, "Issue not found")
		return
	}
	if err := database.CheckIssueTaskMutable(issue); err != nil {
		jsonError(w, http.StatusBadRequest, err.Error())
		return
	}
	// Block assignee from reviewing their own assigned task, while allowing the ticket creator to review
	if issue.AssigneeID != nil && user.ID == *issue.AssigneeID {
		jsonError(w, http.StatusForbidden, "Assignee cannot review their own assigned task")
		return
	}
	// Any eligible org member / collaborator / project lead / creator can review if no specific reviewer is assigned,
	// or if a reviewer is assigned, that reviewer, the creator, or a project lead/admin can review.
	isProjectLead := user.IsAdmin || user.ID == repo.OwnerID || user.ID == issue.PosterID
	if !isProjectLead && !database.IsEligibleAssignee(repo, user) {
		jsonError(w, http.StatusForbidden, "Only organization members, repository collaborators, or project leads can review this task")
		return
	}
	if issue.ReviewerID != nil && user.ID != *issue.ReviewerID && !isProjectLead {
		jsonError(w, http.StatusForbidden, fmt.Sprintf("Only the assigned reviewer (@%s), creator, or a project lead can review this task", issue.ReviewerName))
		return
	}

	var body struct {
		Action       string `json:"action"`        // "approve" or "request_changes"
		TargetColumn string `json:"target_column"` // "in_progress", "todo", or "backlog"
		Comment      string `json:"comment"`
	}
	if err := json.NewDecoder(req.Body).Decode(&body); err != nil {
		jsonError(w, http.StatusBadRequest, "Invalid JSON payload")
		return
	}

	action := strings.ToLower(strings.TrimSpace(body.Action))
	note := strings.TrimSpace(body.Comment)

	switch action {
	case "approve":
		updated, err := database.ApproveIssueReview(issue.ID, user.ID)
		if err != nil {
			jsonError(w, http.StatusInternalServerError, "Failed to approve review")
			return
		}
		msg := "approved the review"
		if note != "" {
			msg = fmt.Sprintf("approved the review: %s", note)
		}
		_, _ = database.AddComment(issue.ID, user.ID, "review", msg)
		database.CreateActivity(user.ID, user.Username, &repo.ID, owner+"/"+repoName, "ticket_review_approve", fmt.Sprintf("#%d", index))
		jsonResponse(w, http.StatusOK, updated)
	case "request_changes":
		target := strings.ToLower(strings.TrimSpace(body.TargetColumn))
		if target == "" {
			target = "in_progress"
		}
		clearSprint := false
		col := "in_progress"
		targetLabel := "In Progress"
		if target == "backlog" {
			clearSprint = true
			col = "todo"
			targetLabel = "Backlog"
		} else if target == "todo" {
			col = "todo"
			targetLabel = "To Do"
		}
		updated, err := database.UpdateIssueTicketMeta(issue.ID, nil, nil, nil, nil, clearSprint, &col, nil, nil)
		if err != nil {
			jsonError(w, http.StatusInternalServerError, "Failed to send task back")
			return
		}
		msg := fmt.Sprintf("requested changes and moved task to %s", targetLabel)
		if note != "" {
			msg = fmt.Sprintf("requested changes and moved task to %s: %s", targetLabel, note)
		}
		_, _ = database.AddComment(issue.ID, user.ID, "review", msg)
		database.CreateActivity(user.ID, user.Username, &repo.ID, owner+"/"+repoName, "ticket_review_changes", fmt.Sprintf("#%d -> %s", index, targetLabel))
		jsonResponse(w, http.StatusOK, updated)
	default:
		jsonError(w, http.StatusBadRequest, "Invalid review action (use 'approve' or 'request_changes')")
	}
}

func (r *Router) handleGetSprintReport(w http.ResponseWriter, req *http.Request) {
	if !r.requireSprintsEnabled(w) {
		return
	}
	user := auth.AuthenticateRequest(req)
	owner := req.PathValue("owner")
	repoName := req.PathValue("repo")
	sprintID, _ := strconv.ParseInt(req.PathValue("id"), 10, 64)

	repo, err := database.GetRepositoryByName(owner, repoName)
	if err != nil || repo == nil {
		jsonError(w, http.StatusNotFound, "Repository not found")
		return
	}
	if user == nil || !database.IsUserPartOfRepo(user, repo) {
		jsonError(w, http.StatusForbidden, "Organization or repository membership required to access sprints")
		return
	}

	callDate := strings.TrimSpace(req.URL.Query().Get("date"))
	report, err := database.GetRepoSprintReport(repo.ID, sprintID, callDate)
	if err != nil || report == nil {
		jsonError(w, http.StatusNotFound, "Sprint not found")
		return
	}
	jsonResponse(w, http.StatusOK, report)
}

func (r *Router) handleExportSprintReport(w http.ResponseWriter, req *http.Request) {
	if !r.requireSprintsEnabled(w) {
		return
	}
	user := auth.AuthenticateRequest(req)
	owner := req.PathValue("owner")
	repoName := req.PathValue("repo")
	sprintID, _ := strconv.ParseInt(req.PathValue("id"), 10, 64)
	format := strings.ToLower(strings.TrimSpace(req.URL.Query().Get("format")))
	if format == "" {
		format = "csv"
	}

	repo, err := database.GetRepositoryByName(owner, repoName)
	if err != nil || repo == nil {
		jsonError(w, http.StatusNotFound, "Repository not found")
		return
	}
	if user == nil || !database.IsUserPartOfRepo(user, repo) {
		jsonError(w, http.StatusForbidden, "Organization or repository membership required to access sprints")
		return
	}

	callDate := strings.TrimSpace(req.URL.Query().Get("date"))
	report, err := database.GetRepoSprintReport(repo.ID, sprintID, callDate)
	if err != nil || report == nil {
		jsonError(w, http.StatusNotFound, "Sprint not found")
		return
	}

	writeSprintReportExport(w, owner+"/"+repoName, sprintID, format, report)
}

func writeSprintReportExport(w http.ResponseWriter, scopeName string, sprintID int64, format string, report *database.SprintReport) {
	if format == "md" || format == "markdown" {
		var sb strings.Builder
		sb.WriteString("---\nmarp: true\ntheme: default\n---\n\n")
		sb.WriteString(fmt.Sprintf("# %s — Sprint Review\n", report.Sprint.Name))
		sb.WriteString(fmt.Sprintf("**Scope:** `%s`  \n", scopeName))
		sb.WriteString(fmt.Sprintf("**Period:** %s to %s (%s)\n\n", report.Sprint.StartDate, report.Sprint.EndDate, report.Sprint.Status))
		if report.Sprint.Goal != "" {
			sb.WriteString(fmt.Sprintf("> **Sprint Goal:** %s\n\n", report.Sprint.Goal))
		}
		sb.WriteString("---\n\n## Delivery KPIs\n\n")
		sb.WriteString(fmt.Sprintf("- **Completion Rate:** %.1f%%\n", report.CompletionPct))
		sb.WriteString(fmt.Sprintf("- **Tickets Completed:** %d / %d\n", report.CompletedIssues, report.TotalIssues))
		sb.WriteString(fmt.Sprintf("- **Story Points Burned:** %d / %d pts\n", report.CompletedPoints, report.TotalPoints))
		sb.WriteString(fmt.Sprintf("- **Avg Cycle Time:** %.1f hrs\n", report.AvgCycleTimeHrs))
		sb.WriteString(fmt.Sprintf("- **Overdue Open Tickets:** %d\n\n", report.OverdueCount))

		sb.WriteString("---\n\n## Assignee Breakdown\n\n| Assignee | Done / Total | Points Burned |\n| --- | --- | --- |\n")
		for _, a := range report.ByAssignee {
			sb.WriteString(fmt.Sprintf("| @%s | %d / %d | %d / %d |\n", a.Username, a.CompletedIssues, a.TotalIssues, a.CompletedPoints, a.TotalPoints))
		}

		sb.WriteString("\n---\n\n## Sprint Tickets\n\n| Repo | # | Type | Priority | Points | Status | Title |\n| --- | --- | --- | --- | --- | --- | --- |\n")
		for _, iss := range report.Issues {
			sb.WriteString(fmt.Sprintf("| %s | #%d | %s | %s | %d | %s | %s |\n", iss.RepoName, iss.IndexNumber, iss.IssueType, iss.Priority, iss.StoryPoints, iss.StatusColumn, strings.ReplaceAll(iss.Title, "|", "\\|")))
		}

		w.Header().Set("Content-Type", "text/markdown; charset=utf-8")
		w.Header().Set("Content-Disposition", fmt.Sprintf("attachment; filename=%q", fmt.Sprintf("sprint-%d-report.md", sprintID)))
		_, _ = w.Write([]byte(sb.String()))
		return
	}

	var buf bytes.Buffer
	cw := csv.NewWriter(&buf)
	_ = cw.Write([]string{"Repository", "Index", "Title", "Type", "Priority", "StoryPoints", "Status", "Assignee", "DueDate", "Labels", "Closed"})
	for _, iss := range report.Issues {
		_ = cw.Write([]string{
			iss.RepoName,
			fmt.Sprintf("#%d", iss.IndexNumber),
			iss.Title,
			iss.IssueType,
			iss.Priority,
			strconv.Itoa(iss.StoryPoints),
			iss.StatusColumn,
			iss.AssigneeName,
			iss.DueDate,
			iss.Labels,
			strconv.FormatBool(iss.IsClosed),
		})
	}
	cw.Flush()

	w.Header().Set("Content-Type", "text/csv; charset=utf-8")
	w.Header().Set("Content-Disposition", fmt.Sprintf("attachment; filename=%q", fmt.Sprintf("sprint-%d-report.csv", sprintID)))
	_, _ = w.Write(buf.Bytes())
}

// ============================================================================
// Organization-Level Sprints & Reports Handlers
// ============================================================================

func canAccessOrgSprints(user *database.User, org *database.Organization, write bool) bool {
	if user == nil || org == nil {
		return false
	}
	return user.IsAdmin || database.IsOrgAdmin(org.ID, user.ID) || database.IsOrgMember(org.ID, user.ID)
}

func (r *Router) handleListOrgSprints(w http.ResponseWriter, req *http.Request) {
	if !r.requireSprintsEnabled(w) {
		return
	}
	user := auth.AuthenticateRequest(req)
	if user == nil {
		jsonError(w, http.StatusUnauthorized, "Authentication required")
		return
	}
	orgName := req.PathValue("org")
	org, err := database.GetOrgByName(orgName)
	if err != nil || org == nil {
		jsonError(w, http.StatusNotFound, "Organization not found")
		return
	}
	if !canAccessOrgSprints(user, org, false) {
		jsonError(w, http.StatusForbidden, "Organization membership required to view sprints")
		return
	}

	sprints, err := database.ListSprintsByOrg(org.ID)
	if err != nil {
		jsonError(w, http.StatusInternalServerError, "Failed to load organization sprints")
		return
	}
	allIssues, err := database.ListOrgIssues(org.Name)
	if err != nil {
		jsonError(w, http.StatusInternalServerError, "Failed to load organization tickets")
		return
	}
	allRepos, _ := database.ListRepositories(500, 0, false)

	isMember := user != nil && (user.IsAdmin || database.IsOrgAdmin(org.ID, user.ID) || database.IsOrgMember(org.ID, user.ID))
	var visibleIssues []*database.Issue
	var visibleRepos []*database.Repository
	repoPriv := map[int64]bool{}
	for _, rp := range allRepos {
		if !strings.EqualFold(rp.OwnerName, org.Name) {
			continue
		}
		repoPriv[rp.ID] = rp.IsPrivate
		if !rp.IsPrivate || isMember {
			visibleRepos = append(visibleRepos, rp)
		}
	}
	if visibleRepos == nil {
		visibleRepos = []*database.Repository{}
	}
	for _, iss := range allIssues {
		if !repoPriv[iss.RepoID] || isMember {
			visibleIssues = append(visibleIssues, iss)
		}
	}
	if visibleIssues == nil {
		visibleIssues = []*database.Issue{}
	}

	jsonResponse(w, http.StatusOK, map[string]any{
		"sprints":   sprints,
		"issues":    visibleIssues,
		"repos":     visibleRepos,
		"can_write": isMember,
	})
}

func (r *Router) handleCreateOrgSprint(w http.ResponseWriter, req *http.Request) {
	if !r.requireSprintsEnabled(w) {
		return
	}
	user := auth.AuthenticateRequest(req)
	if user == nil {
		jsonError(w, http.StatusUnauthorized, "Unauthorized")
		return
	}
	orgName := req.PathValue("org")
	org, err := database.GetOrgByName(orgName)
	if err != nil || org == nil {
		jsonError(w, http.StatusNotFound, "Organization not found")
		return
	}
	if !canAccessOrgSprints(user, org, true) {
		jsonError(w, http.StatusForbidden, "Organization membership required")
		return
	}

	var body struct {
		Name      string `json:"name"`
		Goal      string `json:"goal"`
		StartDate string `json:"start_date"`
		EndDate   string `json:"end_date"`
	}
	if err := json.NewDecoder(req.Body).Decode(&body); err != nil {
		jsonError(w, http.StatusBadRequest, "Invalid JSON payload")
		return
	}
	name := strings.TrimSpace(body.Name)
	if name == "" {
		jsonError(w, http.StatusBadRequest, "Sprint name is required")
		return
	}

	sprint, err := database.CreateOrgSprint(org.ID, name, body.Goal, body.StartDate, body.EndDate, user.ID)
	if err != nil {
		jsonError(w, http.StatusInternalServerError, "Failed to create organization sprint: "+err.Error())
		return
	}

	database.CreateActivity(user.ID, user.Username, nil, orgName, "org_sprint_create", sprint.Name)
	jsonResponse(w, http.StatusCreated, sprint)
}

func (r *Router) handleStartOrgSprint(w http.ResponseWriter, req *http.Request) {
	if !r.requireSprintsEnabled(w) {
		return
	}
	user := auth.AuthenticateRequest(req)
	if user == nil {
		jsonError(w, http.StatusUnauthorized, "Unauthorized")
		return
	}
	orgName := req.PathValue("org")
	sprintID, _ := strconv.ParseInt(req.PathValue("id"), 10, 64)
	org, err := database.GetOrgByName(orgName)
	if err != nil || org == nil {
		jsonError(w, http.StatusNotFound, "Organization not found")
		return
	}
	if !canAccessOrgSprints(user, org, true) {
		jsonError(w, http.StatusForbidden, "Organization membership required")
		return
	}
	existing, err := database.GetOrgSprintByID(org.ID, sprintID)
	if err != nil || existing == nil {
		jsonError(w, http.StatusNotFound, "Sprint not found")
		return
	}
	if existing.Status == "completed" {
		jsonError(w, http.StatusBadRequest, "Closed sprint cannot be reopened")
		return
	}

	updated, err := database.StartOrgSprint(org.ID, sprintID)
	if err != nil {
		jsonError(w, http.StatusInternalServerError, "Failed to start organization sprint")
		return
	}
	database.CreateActivity(user.ID, user.Username, nil, orgName, "org_sprint_start", updated.Name)
	jsonResponse(w, http.StatusOK, updated)
}

func (r *Router) handleCompleteOrgSprint(w http.ResponseWriter, req *http.Request) {
	if !r.requireSprintsEnabled(w) {
		return
	}
	user := auth.AuthenticateRequest(req)
	if user == nil {
		jsonError(w, http.StatusUnauthorized, "Unauthorized")
		return
	}
	orgName := req.PathValue("org")
	sprintID, _ := strconv.ParseInt(req.PathValue("id"), 10, 64)
	org, err := database.GetOrgByName(orgName)
	if err != nil || org == nil {
		jsonError(w, http.StatusNotFound, "Organization not found")
		return
	}
	if !canAccessOrgSprints(user, org, true) {
		jsonError(w, http.StatusForbidden, "Organization membership required")
		return
	}
	existing, err := database.GetOrgSprintByID(org.ID, sprintID)
	if err != nil || existing == nil {
		jsonError(w, http.StatusNotFound, "Sprint not found")
		return
	}
	if existing.Status == "completed" {
		jsonError(w, http.StatusBadRequest, "Closed sprint cannot be reopened")
		return
	}

	var body struct {
		RolloverSprintID *int64 `json:"rollover_sprint_id"`
	}
	_ = json.NewDecoder(req.Body).Decode(&body)

	updated, err := database.CompleteOrgSprint(org.ID, org.Name, sprintID, body.RolloverSprintID)
	if err != nil {
		jsonError(w, http.StatusInternalServerError, "Failed to complete organization sprint")
		return
	}
	database.CreateActivity(user.ID, user.Username, nil, orgName, "org_sprint_complete", updated.Name)
	jsonResponse(w, http.StatusOK, updated)
}

func (r *Router) handleGetOrgSprintReport(w http.ResponseWriter, req *http.Request) {
	if !r.requireSprintsEnabled(w) {
		return
	}
	user := auth.AuthenticateRequest(req)
	if user == nil {
		jsonError(w, http.StatusUnauthorized, "Authentication required")
		return
	}
	orgName := req.PathValue("org")
	sprintID, _ := strconv.ParseInt(req.PathValue("id"), 10, 64)
	org, err := database.GetOrgByName(orgName)
	if err != nil || org == nil {
		jsonError(w, http.StatusNotFound, "Organization not found")
		return
	}
	if !canAccessOrgSprints(user, org, false) {
		jsonError(w, http.StatusForbidden, "Organization membership required to view sprint report")
		return
	}

	callDate := strings.TrimSpace(req.URL.Query().Get("date"))
	report, err := database.GetOrgSprintReport(org.ID, org.Name, sprintID, callDate)
	if err != nil || report == nil {
		jsonError(w, http.StatusNotFound, "Sprint not found")
		return
	}
	jsonResponse(w, http.StatusOK, report)
}

func (r *Router) handleExportOrgSprintReport(w http.ResponseWriter, req *http.Request) {
	if !r.requireSprintsEnabled(w) {
		return
	}
	user := auth.AuthenticateRequest(req)
	if user == nil {
		jsonError(w, http.StatusUnauthorized, "Authentication required")
		return
	}
	orgName := req.PathValue("org")
	sprintID, _ := strconv.ParseInt(req.PathValue("id"), 10, 64)
	format := strings.ToLower(strings.TrimSpace(req.URL.Query().Get("format")))
	if format == "" {
		format = "csv"
	}
	org, err := database.GetOrgByName(orgName)
	if err != nil || org == nil {
		jsonError(w, http.StatusNotFound, "Organization not found")
		return
	}
	if !canAccessOrgSprints(user, org, false) {
		jsonError(w, http.StatusForbidden, "Organization membership required to export sprint report")
		return
	}

	callDate := strings.TrimSpace(req.URL.Query().Get("date"))
	report, err := database.GetOrgSprintReport(org.ID, org.Name, sprintID, callDate)
	if err != nil || report == nil {
		jsonError(w, http.StatusNotFound, "Sprint not found")
		return
	}
	writeSprintReportExport(w, orgName+" (Org)", sprintID, format, report)
}
