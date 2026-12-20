package database

import (
	"database/sql"
	"fmt"
	"math"
	"sort"
	"strings"
	"time"
)

// Sprint represents an Agile iteration in a repository or organization.
type Sprint struct {
	ID          int64      `json:"id"`
	RepoID      int64      `json:"repo_id"`
	OrgID       int64      `json:"org_id,omitempty"`
	Name        string     `json:"name"`
	Goal        string     `json:"goal"`
	Status      string     `json:"status"` // "planning", "active", "completed"
	StartDate   string     `json:"start_date"`
	EndDate     string     `json:"end_date"`
	CreatedBy   *int64     `json:"created_by,omitempty"`
	CompletedAt *time.Time `json:"completed_at,omitempty"`
	CreatedAt   time.Time  `json:"created_at"`
	UpdatedAt   time.Time  `json:"updated_at"`
	TotalIssues int        `json:"total_issues"`
	DoneIssues  int        `json:"done_issues"`
	TotalPoints int        `json:"total_points"`
	DonePoints  int        `json:"done_points"`
}

type BurndownPoint struct {
	Date            string  `json:"date"`
	IdealPoints     float64 `json:"ideal_points"`
	RemainingPoints int     `json:"remaining_points"`
	CompletedToday  int     `json:"completed_today"`
}

type VelocityPoint struct {
	SprintID        int64  `json:"sprint_id"`
	Name            string `json:"name"`
	Status          string `json:"status"`
	CommittedPoints int    `json:"committed_points"`
	CompletedPoints int    `json:"completed_points"`
	TotalIssues     int    `json:"total_issues"`
	CompletedIssues int    `json:"completed_issues"`
}

type AssigneeStat struct {
	Username        string `json:"username"`
	TotalIssues     int    `json:"total_issues"`
	CompletedIssues int    `json:"completed_issues"`
	TotalPoints     int    `json:"total_points"`
	CompletedPoints int    `json:"completed_points"`
}

type DailyCallTaskItem struct {
	IssueID       int64     `json:"issue_id"`
	IndexNumber   int64     `json:"index_number"`
	RepoOwner     string    `json:"repo_owner"`
	RepoName      string    `json:"repo_name"`
	Title         string    `json:"title"`
	StatusColumn  string    `json:"status_column"`
	LastAction    string    `json:"last_action"`
	LastUpdatedAt time.Time `json:"last_updated_at"`
}

type DailyCallUserSummary struct {
	Username      string              `json:"username"`
	TasksTouched  int                 `json:"tasks_touched"`
	TotalUpdates  int                 `json:"total_updates"`
	StatusMoves   int                 `json:"status_moves"`
	ReviewsDone   int                 `json:"reviews_done"`
	CommentsAdded int                 `json:"comments_added"`
	Tasks         []DailyCallTaskItem `json:"tasks"`
}

type SprintReport struct {
	Sprint           *Sprint                `json:"sprint"`
	TotalIssues      int                    `json:"total_issues"`
	CompletedIssues  int                    `json:"completed_issues"`
	OpenIssues       int                    `json:"open_issues"`
	TotalPoints      int                    `json:"total_points"`
	CompletedPoints  int                    `json:"completed_points"`
	CompletionPct    float64                `json:"completion_pct"`
	OverdueCount     int                    `json:"overdue_count"`
	AvgCycleTimeHrs  float64                `json:"avg_cycle_time_hrs"`
	ByType           map[string]int         `json:"by_type"`
	ByPriority       map[string]int         `json:"by_priority"`
	ByStatus         map[string]int         `json:"by_status"`
	ByAssignee       []AssigneeStat         `json:"by_assignee"`
	Burndown         []BurndownPoint        `json:"burndown"`
	Velocity         []VelocityPoint        `json:"velocity"`
	Issues           []*Issue               `json:"issues"`
	DailyCallDate    string                 `json:"daily_call_date"`
	DailyCallReport  []DailyCallUserSummary `json:"daily_call_report"`
}

func NormalizeIssueType(v string) string {
	switch strings.ToLower(strings.TrimSpace(v)) {
	case "story", "task", "bug", "epic", "support":
		return strings.ToLower(strings.TrimSpace(v))
	default:
		return "task"
	}
}

func NormalizePriority(v string) string {
	switch strings.ToLower(strings.TrimSpace(v)) {
	case "critical", "high", "medium", "low":
		return strings.ToLower(strings.TrimSpace(v))
	default:
		return "medium"
	}
}

func NormalizeStatusColumn(v string) string {
	switch strings.ToLower(strings.TrimSpace(v)) {
	case "todo", "in_progress", "in_review", "done":
		return strings.ToLower(strings.TrimSpace(v))
	default:
		return "todo"
	}
}

func ListSprintsByRepo(repoID int64) ([]*Sprint, error) {
	rows, err := DB.Query(`
		SELECT s.id, s.repo_id, COALESCE(s.org_id, 0), s.name, s.goal, s.status, s.start_date, s.end_date, s.created_by, s.completed_at, s.created_at, s.updated_at,
		       COALESCE((SELECT COUNT(*) FROM issues i WHERE i.sprint_id = s.id AND i.is_pull = 0), 0),
		       COALESCE((SELECT COUNT(*) FROM issues i WHERE i.sprint_id = s.id AND i.is_pull = 0 AND (i.is_closed = 1 OR i.status_column = 'done')), 0),
		       COALESCE((SELECT SUM(i.story_points) FROM issues i WHERE i.sprint_id = s.id AND i.is_pull = 0), 0),
		       COALESCE((SELECT SUM(i.story_points) FROM issues i WHERE i.sprint_id = s.id AND i.is_pull = 0 AND (i.is_closed = 1 OR i.status_column = 'done')), 0)
		FROM sprints s
		WHERE s.repo_id = ? AND COALESCE(s.org_id, 0) = 0
		ORDER BY CASE s.status WHEN 'active' THEN 0 WHEN 'planning' THEN 1 ELSE 2 END, s.id DESC
	`, repoID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var list []*Sprint
	for rows.Next() {
		s := &Sprint{}
		var compAt sql.NullTime
		if err := rows.Scan(
			&s.ID, &s.RepoID, &s.OrgID, &s.Name, &s.Goal, &s.Status, &s.StartDate, &s.EndDate, &s.CreatedBy, &compAt, &s.CreatedAt, &s.UpdatedAt,
			&s.TotalIssues, &s.DoneIssues, &s.TotalPoints, &s.DonePoints,
		); err != nil {
			return nil, err
		}
		if compAt.Valid {
			t := compAt.Time.UTC()
			s.CompletedAt = &t
		}
		list = append(list, s)
	}
	if list == nil {
		list = []*Sprint{}
	}
	return list, rows.Err()
}

func GetSprintByID(repoID, sprintID int64) (*Sprint, error) {
	s := &Sprint{}
	var compAt sql.NullTime
	err := DB.QueryRow(`
		SELECT s.id, s.repo_id, COALESCE(s.org_id, 0), s.name, s.goal, s.status, s.start_date, s.end_date, s.created_by, s.completed_at, s.created_at, s.updated_at,
		       COALESCE((SELECT COUNT(*) FROM issues i WHERE i.sprint_id = s.id AND i.is_pull = 0), 0),
		       COALESCE((SELECT COUNT(*) FROM issues i WHERE i.sprint_id = s.id AND i.is_pull = 0 AND (i.is_closed = 1 OR i.status_column = 'done')), 0),
		       COALESCE((SELECT SUM(i.story_points) FROM issues i WHERE i.sprint_id = s.id AND i.is_pull = 0), 0),
		       COALESCE((SELECT SUM(i.story_points) FROM issues i WHERE i.sprint_id = s.id AND i.is_pull = 0 AND (i.is_closed = 1 OR i.status_column = 'done')), 0)
		FROM sprints s
		WHERE s.repo_id = ? AND s.id = ?
	`, repoID, sprintID).Scan(
		&s.ID, &s.RepoID, &s.OrgID, &s.Name, &s.Goal, &s.Status, &s.StartDate, &s.EndDate, &s.CreatedBy, &compAt, &s.CreatedAt, &s.UpdatedAt,
		&s.TotalIssues, &s.DoneIssues, &s.TotalPoints, &s.DonePoints,
	)
	if err == sql.ErrNoRows {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	if compAt.Valid {
		t := compAt.Time.UTC()
		s.CompletedAt = &t
	}
	return s, nil
}

func CreateSprint(repoID int64, name, goal, startDate, endDate string, createdBy int64) (*Sprint, error) {
	now := time.Now().UTC()
	if strings.TrimSpace(startDate) == "" {
		startDate = now.Format("2006-01-02")
	}
	if strings.TrimSpace(endDate) == "" {
		endDate = now.AddDate(0, 0, 14).Format("2006-01-02")
	}
	res, err := DB.Exec(`
		INSERT INTO sprints (repo_id, name, goal, status, start_date, end_date, created_by, created_at, updated_at)
		VALUES (?, ?, ?, 'planning', ?, ?, ?, ?, ?)
	`, repoID, strings.TrimSpace(name), strings.TrimSpace(goal), startDate, endDate, createdBy, now, now)
	if err != nil {
		return nil, err
	}
	id, _ := res.LastInsertId()
	return GetSprintByID(repoID, id)
}

func StartSprint(repoID, sprintID int64) (*Sprint, error) {
	existing, err := GetSprintByID(repoID, sprintID)
	if err != nil || existing == nil {
		return nil, fmt.Errorf("sprint not found")
	}
	if existing.Status == "completed" {
		return nil, fmt.Errorf("closed sprint cannot be reopened")
	}
	now := time.Now().UTC()
	_, err = DB.Exec(`UPDATE sprints SET status = 'active', updated_at = ? WHERE repo_id = ? AND id = ? AND status != 'completed'`, now, repoID, sprintID)
	if err != nil {
		return nil, err
	}
	return GetSprintByID(repoID, sprintID)
}

func CompleteSprint(repoID, sprintID int64, rolloverSprintID *int64) (*Sprint, error) {
	tx, err := DB.Begin()
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()

	now := time.Now().UTC()
	if _, err := tx.Exec(`
		UPDATE sprints SET status = 'completed', completed_at = ?, updated_at = ?
		WHERE repo_id = ? AND id = ?
	`, now, now, repoID, sprintID); err != nil {
		return nil, err
	}

	// Move unfinished open issues to rollover sprint or back to backlog (NULL)
	if rolloverSprintID != nil && *rolloverSprintID > 0 {
		var targetStatus string
		if err := tx.QueryRow(`SELECT status FROM sprints WHERE id = ?`, *rolloverSprintID).Scan(&targetStatus); err != nil {
			return nil, fmt.Errorf("rollover sprint not found")
		}
		if targetStatus == "completed" {
			return nil, fmt.Errorf("cannot roll over backlog/issues into a closed sprint")
		}
		_, err = tx.Exec(`
			UPDATE issues SET sprint_id = ?, updated_at = ?
			WHERE repo_id = ? AND sprint_id = ? AND is_pull = 0 AND is_closed = 0 AND status_column != 'done'
		`, *rolloverSprintID, now, repoID, sprintID)
	} else {
		_, err = tx.Exec(`
			UPDATE issues SET sprint_id = NULL, updated_at = ?
			WHERE repo_id = ? AND sprint_id = ? AND is_pull = 0 AND is_closed = 0 AND status_column != 'done'
		`, now, repoID, sprintID)
	}
	if err != nil {
		return nil, err
	}

	if err := tx.Commit(); err != nil {
		return nil, err
	}
	return GetSprintByID(repoID, sprintID)
}

func CheckIssueTaskMutable(iss *Issue) error {
	if iss == nil {
		return fmt.Errorf("issue not found")
	}
	if iss.SprintID != nil && *iss.SprintID > 0 {
		var curSprintStatus string
		if err := DB.QueryRow(`SELECT status FROM sprints WHERE id = ?`, *iss.SprintID).Scan(&curSprintStatus); err == nil && curSprintStatus == "completed" {
			return fmt.Errorf("tasks in a closed sprint are locked and cannot be moved to another state")
		}
	}
	if iss.StatusColumn == "done" || iss.IsClosed {
		return fmt.Errorf("task in Done state cannot be moved back or reopened")
	}
	return nil
}

func UpdateIssueTicketMeta(issueID int64, issueType, priority *string, storyPoints *int, sprintID *int64, clearSprint bool, statusColumn, dueDate, labels *string) (*Issue, error) {
	iss, err := GetIssueByID(issueID)
	if err != nil || iss == nil {
		return nil, fmt.Errorf("issue not found")
	}
	if err := CheckIssueTaskMutable(iss); err != nil {
		return nil, err
	}

	nextType := iss.IssueType
	if issueType != nil {
		nextType = NormalizeIssueType(*issueType)
	}
	nextPrio := iss.Priority
	if priority != nil {
		nextPrio = NormalizePriority(*priority)
	}
	nextPoints := iss.StoryPoints
	if storyPoints != nil && *storyPoints >= 0 {
		nextPoints = *storyPoints
	}
	nextSprintID := iss.SprintID
	if clearSprint {
		nextSprintID = nil
	} else if sprintID != nil {
		if *sprintID <= 0 {
			nextSprintID = nil
		} else {
			var sprintStatus string
			if err := DB.QueryRow(`SELECT status FROM sprints WHERE id = ?`, *sprintID).Scan(&sprintStatus); err != nil {
				return nil, fmt.Errorf("sprint not found")
			}
			if sprintStatus == "completed" {
				return nil, fmt.Errorf("backlog cannot be assigned to a closed sprint")
			}
			nextSprintID = sprintID
		}
	}
	nextCol := iss.StatusColumn
	nextClosed := iss.IsClosed
	nextClosedAt := iss.ClosedAt
	resetReview := false
	now := time.Now().UTC()

	if statusColumn != nil {
		nextCol = NormalizeStatusColumn(*statusColumn)
		if nextCol == "done" && iss.StatusColumn != "done" && !iss.ReviewApproved {
			return nil, fmt.Errorf("task cannot move to Done until reviewed and approved")
		}
		if iss.StatusColumn == "in_review" && nextCol != "in_review" && nextCol != "done" {
			resetReview = true
		}
		if nextCol == "done" && !nextClosed {
			nextClosed = true
			nextClosedAt = &now
		} else if nextCol != "done" && nextClosed {
			nextClosed = false
			nextClosedAt = nil
		}
	}
	if clearSprint && iss.StatusColumn == "in_review" {
		resetReview = true
	}
	nextDue := iss.DueDate
	if dueDate != nil {
		nextDue = strings.TrimSpace(*dueDate)
	}
	nextLabels := iss.Labels
	if labels != nil {
		nextLabels = strings.TrimSpace(*labels)
	}

	if resetReview {
		_, err = DB.Exec(`
			UPDATE issues
			SET issue_type = ?, priority = ?, story_points = ?, sprint_id = ?, status_column = ?,
			    is_closed = ?, closed_at = ?, due_date = ?, labels = ?,
			    review_approved = 0, review_approved_by = NULL, review_approved_at = NULL,
			    updated_at = ?
			WHERE id = ?
		`, nextType, nextPrio, nextPoints, nextSprintID, nextCol, nextClosed, nextClosedAt, nextDue, nextLabels, now, issueID)
	} else {
		_, err = DB.Exec(`
			UPDATE issues
			SET issue_type = ?, priority = ?, story_points = ?, sprint_id = ?, status_column = ?,
			    is_closed = ?, closed_at = ?, due_date = ?, labels = ?, updated_at = ?
			WHERE id = ?
		`, nextType, nextPrio, nextPoints, nextSprintID, nextCol, nextClosed, nextClosedAt, nextDue, nextLabels, now, issueID)
	}
	if err != nil {
		return nil, err
	}
	return GetIssueByID(issueID)
}

func UpdateIssueReviewer(issueID int64, reviewerID *int64) (*Issue, error) {
	_, err := DB.Exec(`
		UPDATE issues
		SET reviewer_id = ?, review_approved = 0, review_approved_by = NULL, review_approved_at = NULL, updated_at = CURRENT_TIMESTAMP
		WHERE id = ?
	`, reviewerID, issueID)
	if err != nil {
		return nil, err
	}
	return GetIssueByID(issueID)
}

func ApproveIssueReview(issueID, reviewerID int64) (*Issue, error) {
	now := time.Now().UTC()
	_, err := DB.Exec(`
		UPDATE issues
		SET reviewer_id = COALESCE(reviewer_id, ?), review_approved = 1, review_approved_by = ?, review_approved_at = ?, updated_at = ?
		WHERE id = ?
	`, reviewerID, reviewerID, now, now, issueID)
	if err != nil {
		return nil, err
	}
	return GetIssueByID(issueID)
}

func GetRepoSprintReport(repoID, sprintID int64, callDate ...string) (*SprintReport, error) {
	sprint, err := GetSprintByID(repoID, sprintID)
	if err != nil || sprint == nil {
		return nil, err
	}
	allIssues, err := ListIssuesFiltered(repoID, false, "all", "")
	if err != nil {
		return nil, err
	}
	var sprintIssues []*Issue
	for _, iss := range allIssues {
		if iss.SprintID != nil && *iss.SprintID == sprintID {
			sprintIssues = append(sprintIssues, iss)
		}
	}
	allSprints, _ := ListSprintsByRepo(repoID)
	dateStr := time.Now().UTC().Format("2006-01-02")
	if len(callDate) > 0 && len(strings.TrimSpace(callDate[0])) == 10 {
		dateStr = strings.TrimSpace(callDate[0])
	}
	rep := buildSprintReport(sprint, sprintIssues, allSprints)
	rep.DailyCallDate = dateStr
	rep.DailyCallReport = buildDailyCallReport(sprintIssues, dateStr)
	return rep, nil
}

// ============================================================================
// Organization-Level Sprints & Cross-Repo Ticketing
// ============================================================================

func ListSprintsByOrg(orgID int64) ([]*Sprint, error) {
	rows, err := DB.Query(`
		SELECT s.id, s.repo_id, COALESCE(s.org_id, 0), s.name, s.goal, s.status, s.start_date, s.end_date, s.created_by, s.completed_at, s.created_at, s.updated_at,
		       COALESCE((SELECT COUNT(*) FROM issues i WHERE i.sprint_id = s.id AND i.is_pull = 0), 0),
		       COALESCE((SELECT COUNT(*) FROM issues i WHERE i.sprint_id = s.id AND i.is_pull = 0 AND (i.is_closed = 1 OR i.status_column = 'done')), 0),
		       COALESCE((SELECT SUM(i.story_points) FROM issues i WHERE i.sprint_id = s.id AND i.is_pull = 0), 0),
		       COALESCE((SELECT SUM(i.story_points) FROM issues i WHERE i.sprint_id = s.id AND i.is_pull = 0 AND (i.is_closed = 1 OR i.status_column = 'done')), 0)
		FROM sprints s
		WHERE s.org_id = ?
		ORDER BY CASE s.status WHEN 'active' THEN 0 WHEN 'planning' THEN 1 ELSE 2 END, s.id DESC
	`, orgID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var list []*Sprint
	for rows.Next() {
		s := &Sprint{}
		var compAt sql.NullTime
		if err := rows.Scan(
			&s.ID, &s.RepoID, &s.OrgID, &s.Name, &s.Goal, &s.Status, &s.StartDate, &s.EndDate, &s.CreatedBy, &compAt, &s.CreatedAt, &s.UpdatedAt,
			&s.TotalIssues, &s.DoneIssues, &s.TotalPoints, &s.DonePoints,
		); err != nil {
			return nil, err
		}
		if compAt.Valid {
			t := compAt.Time.UTC()
			s.CompletedAt = &t
		}
		list = append(list, s)
	}
	if list == nil {
		list = []*Sprint{}
	}
	return list, rows.Err()
}

func GetOrgSprintByID(orgID, sprintID int64) (*Sprint, error) {
	s := &Sprint{}
	var compAt sql.NullTime
	err := DB.QueryRow(`
		SELECT s.id, s.repo_id, COALESCE(s.org_id, 0), s.name, s.goal, s.status, s.start_date, s.end_date, s.created_by, s.completed_at, s.created_at, s.updated_at,
		       COALESCE((SELECT COUNT(*) FROM issues i WHERE i.sprint_id = s.id AND i.is_pull = 0), 0),
		       COALESCE((SELECT COUNT(*) FROM issues i WHERE i.sprint_id = s.id AND i.is_pull = 0 AND (i.is_closed = 1 OR i.status_column = 'done')), 0),
		       COALESCE((SELECT SUM(i.story_points) FROM issues i WHERE i.sprint_id = s.id AND i.is_pull = 0), 0),
		       COALESCE((SELECT SUM(i.story_points) FROM issues i WHERE i.sprint_id = s.id AND i.is_pull = 0 AND (i.is_closed = 1 OR i.status_column = 'done')), 0)
		FROM sprints s
		WHERE s.org_id = ? AND s.id = ?
	`, orgID, sprintID).Scan(
		&s.ID, &s.RepoID, &s.OrgID, &s.Name, &s.Goal, &s.Status, &s.StartDate, &s.EndDate, &s.CreatedBy, &compAt, &s.CreatedAt, &s.UpdatedAt,
		&s.TotalIssues, &s.DoneIssues, &s.TotalPoints, &s.DonePoints,
	)
	if err == sql.ErrNoRows {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	if compAt.Valid {
		t := compAt.Time.UTC()
		s.CompletedAt = &t
	}
	return s, nil
}

func CreateOrgSprint(orgID int64, name, goal, startDate, endDate string, createdBy int64) (*Sprint, error) {
	now := time.Now().UTC()
	if strings.TrimSpace(startDate) == "" {
		startDate = now.Format("2006-01-02")
	}
	if strings.TrimSpace(endDate) == "" {
		endDate = now.AddDate(0, 0, 14).Format("2006-01-02")
	}
	res, err := DB.Exec(`
		INSERT INTO sprints (repo_id, org_id, name, goal, status, start_date, end_date, created_by, created_at, updated_at)
		VALUES (0, ?, ?, ?, 'planning', ?, ?, ?, ?, ?)
	`, orgID, strings.TrimSpace(name), strings.TrimSpace(goal), startDate, endDate, createdBy, now, now)
	if err != nil {
		return nil, err
	}
	id, _ := res.LastInsertId()
	return GetOrgSprintByID(orgID, id)
}

func StartOrgSprint(orgID, sprintID int64) (*Sprint, error) {
	existing, err := GetOrgSprintByID(orgID, sprintID)
	if err != nil || existing == nil {
		return nil, fmt.Errorf("sprint not found")
	}
	if existing.Status == "completed" {
		return nil, fmt.Errorf("closed sprint cannot be reopened")
	}
	now := time.Now().UTC()
	_, err = DB.Exec(`UPDATE sprints SET status = 'active', updated_at = ? WHERE org_id = ? AND id = ? AND status != 'completed'`, now, orgID, sprintID)
	if err != nil {
		return nil, err
	}
	return GetOrgSprintByID(orgID, sprintID)
}

func CompleteOrgSprint(orgID int64, orgName string, sprintID int64, rolloverSprintID *int64) (*Sprint, error) {
	tx, err := DB.Begin()
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()

	now := time.Now().UTC()
	if _, err := tx.Exec(`
		UPDATE sprints SET status = 'completed', completed_at = ?, updated_at = ?
		WHERE org_id = ? AND id = ?
	`, now, now, orgID, sprintID); err != nil {
		return nil, err
	}

	if rolloverSprintID != nil && *rolloverSprintID > 0 {
		var targetStatus string
		if err := tx.QueryRow(`SELECT status FROM sprints WHERE id = ?`, *rolloverSprintID).Scan(&targetStatus); err != nil {
			return nil, fmt.Errorf("rollover sprint not found")
		}
		if targetStatus == "completed" {
			return nil, fmt.Errorf("cannot roll over backlog/issues into a closed sprint")
		}
		_, err = tx.Exec(`
			UPDATE issues SET sprint_id = ?, updated_at = ?
			WHERE sprint_id = ? AND is_pull = 0 AND is_closed = 0 AND status_column != 'done'
			  AND repo_id IN (SELECT r.id FROM repositories r JOIN users u ON u.id = r.owner_id WHERE LOWER(u.username) = LOWER(?))
		`, *rolloverSprintID, now, sprintID, orgName)
	} else {
		_, err = tx.Exec(`
			UPDATE issues SET sprint_id = NULL, updated_at = ?
			WHERE sprint_id = ? AND is_pull = 0 AND is_closed = 0 AND status_column != 'done'
			  AND repo_id IN (SELECT r.id FROM repositories r JOIN users u ON u.id = r.owner_id WHERE LOWER(u.username) = LOWER(?))
		`, now, sprintID, orgName)
	}
	if err != nil {
		return nil, err
	}

	if err := tx.Commit(); err != nil {
		return nil, err
	}
	return GetOrgSprintByID(orgID, sprintID)
}

func ListOrgIssues(orgName string) ([]*Issue, error) {
	rows, err := DB.Query(`
		SELECT i.id, i.repo_id, u.username, r.name, i.index_number, i.poster_id, pu.username, pu.avatar_url,
		       i.title, i.content, i.is_pull, i.is_closed, i.closed_at,
		       (SELECT COUNT(*) FROM comments c WHERE c.issue_id = i.id),
		       i.created_at, i.updated_at,
		       i.assignee_id, COALESCE(au.username, ''), COALESCE(au.avatar_url, ''),
		       COALESCE(i.issue_type, 'task'), COALESCE(i.priority, 'medium'), COALESCE(i.story_points, 0),
		       i.sprint_id, COALESCE(i.status_column, 'todo'), COALESCE(i.due_date, ''), COALESCE(i.labels, ''),
		       i.reviewer_id, COALESCE(ru.username, ''), COALESCE(ru.avatar_url, ''),
		       COALESCE(i.review_approved, 0), COALESCE(rbu.username, ''), i.review_approved_at
		FROM issues i
		JOIN repositories r ON r.id = i.repo_id
		JOIN users u ON u.id = r.owner_id
		JOIN users pu ON pu.id = i.poster_id
		LEFT JOIN users au ON au.id = i.assignee_id
		LEFT JOIN users ru ON ru.id = i.reviewer_id
		LEFT JOIN users rbu ON rbu.id = i.review_approved_by
		WHERE LOWER(u.username) = LOWER(?) AND i.is_pull = 0
		ORDER BY i.updated_at DESC, i.id DESC
	`, orgName)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var list []*Issue
	for rows.Next() {
		iss := &Issue{}
		var assigneeID *int64
		var assigneeName, assigneeAvatar string
		var reviewerID *int64
		var reviewerName, reviewerAvatar string
		var reviewApproved int
		var reviewApprovedBy string
		var reviewApprovedAt *time.Time
		if err := rows.Scan(&iss.ID, &iss.RepoID, &iss.RepoOwner, &iss.RepoName, &iss.IndexNumber, &iss.PosterID, &iss.PosterName, &iss.PosterAvatar,
			&iss.Title, &iss.Content, &iss.IsPull, &iss.IsClosed, &iss.ClosedAt, &iss.NumComments, &iss.CreatedAt, &iss.UpdatedAt,
			&assigneeID, &assigneeName, &assigneeAvatar,
			&iss.IssueType, &iss.Priority, &iss.StoryPoints, &iss.SprintID, &iss.StatusColumn, &iss.DueDate, &iss.Labels,
			&reviewerID, &reviewerName, &reviewerAvatar,
			&reviewApproved, &reviewApprovedBy, &reviewApprovedAt); err != nil {
			return nil, err
		}
		iss.AssigneeID = assigneeID
		iss.AssigneeName = assigneeName
		iss.AssigneeAvatar = assigneeAvatar
		iss.ReviewerID = reviewerID
		iss.ReviewerName = reviewerName
		iss.ReviewerAvatar = reviewerAvatar
		iss.ReviewApproved = reviewApproved != 0
		iss.ReviewApprovedBy = reviewApprovedBy
		iss.ReviewApprovedAt = reviewApprovedAt
		list = append(list, iss)
	}
	if list == nil {
		list = []*Issue{}
	}
	return list, rows.Err()
}

func GetOrgSprintReport(orgID int64, orgName string, sprintID int64, callDate ...string) (*SprintReport, error) {
	sprint, err := GetOrgSprintByID(orgID, sprintID)
	if err != nil || sprint == nil {
		return nil, err
	}
	allIssues, err := ListOrgIssues(orgName)
	if err != nil {
		return nil, err
	}
	var sprintIssues []*Issue
	for _, iss := range allIssues {
		if iss.SprintID != nil && *iss.SprintID == sprintID {
			sprintIssues = append(sprintIssues, iss)
		}
	}
	allSprints, _ := ListSprintsByOrg(orgID)
	dateStr := time.Now().UTC().Format("2006-01-02")
	if len(callDate) > 0 && len(strings.TrimSpace(callDate[0])) == 10 {
		dateStr = strings.TrimSpace(callDate[0])
	}
	rep := buildSprintReport(sprint, sprintIssues, allSprints)
	rep.DailyCallDate = dateStr
	rep.DailyCallReport = buildDailyCallReport(sprintIssues, dateStr)
	return rep, nil
}

func buildSprintReport(sprint *Sprint, sprintIssues []*Issue, allSprints []*Sprint) *SprintReport {
	if sprintIssues == nil {
		sprintIssues = []*Issue{}
	}

	byType := map[string]int{"story": 0, "task": 0, "bug": 0, "epic": 0, "support": 0}
	byPriority := map[string]int{"critical": 0, "high": 0, "medium": 0, "low": 0}
	byStatus := map[string]int{"todo": 0, "in_progress": 0, "in_review": 0, "done": 0}
	assigneeMap := map[string]*AssigneeStat{}

	todayStr := time.Now().UTC().Format("2006-01-02")
	var totalPoints, completedPoints, completedCount, overdueCount int
	var totalCycleHrs float64
	var cycleSamples int

	for _, iss := range sprintIssues {
		isDone := iss.IsClosed || iss.StatusColumn == "done"
		col := NormalizeStatusColumn(iss.StatusColumn)
		if isDone {
			col = "done"
		}
		byType[NormalizeIssueType(iss.IssueType)]++
		byPriority[NormalizePriority(iss.Priority)]++
		byStatus[col]++

		totalPoints += iss.StoryPoints
		if isDone {
			completedCount++
			completedPoints += iss.StoryPoints
			if iss.ClosedAt != nil {
				hrs := iss.ClosedAt.Sub(iss.CreatedAt).Hours()
				if hrs >= 0 {
					totalCycleHrs += hrs
					cycleSamples++
				}
			}
		} else if iss.DueDate != "" && iss.DueDate < todayStr {
			overdueCount++
		}

		uname := iss.AssigneeName
		if uname == "" {
			uname = "Unassigned"
		}
		stat, ok := assigneeMap[uname]
		if !ok {
			stat = &AssigneeStat{Username: uname}
			assigneeMap[uname] = stat
		}
		stat.TotalIssues++
		stat.TotalPoints += iss.StoryPoints
		if isDone {
			stat.CompletedIssues++
			stat.CompletedPoints += iss.StoryPoints
		}
	}

	var byAssignee []AssigneeStat
	for _, st := range assigneeMap {
		byAssignee = append(byAssignee, *st)
	}
	if byAssignee == nil {
		byAssignee = []AssigneeStat{}
	}

	completionPct := 0.0
	if totalPoints > 0 {
		completionPct = math.Round((float64(completedPoints)/float64(totalPoints))*1000) / 10
	} else if len(sprintIssues) > 0 {
		completionPct = math.Round((float64(completedCount)/float64(len(sprintIssues)))*1000) / 10
	}

	avgCycle := 0.0
	if cycleSamples > 0 {
		avgCycle = math.Round((totalCycleHrs/float64(cycleSamples))*10) / 10
	}

	// Build daily Burndown from sprint.StartDate to sprint.EndDate (capped at 30 days)
	startT, errS := time.Parse("2006-01-02", sprint.StartDate)
	endT, errE := time.Parse("2006-01-02", sprint.EndDate)
	if errS != nil {
		startT = sprint.CreatedAt.UTC().Truncate(24 * time.Hour)
	}
	if errE != nil || endT.Before(startT) {
		endT = startT.AddDate(0, 0, 14)
	}
	days := int(endT.Sub(startT).Hours()/24) + 1
	if days < 1 {
		days = 1
	}
	if days > 30 {
		days = 30
	}

	var burndown []BurndownPoint
	for i := 0; i < days; i++ {
		d := startT.AddDate(0, 0, i)
		dStr := d.Format("2006-01-02")
		ideal := 0.0
		if days > 1 {
			ideal = math.Round((float64(totalPoints)*(1.0-float64(i)/float64(days-1)))*10) / 10
		}
		remaining := totalPoints
		completedToday := 0
		for _, iss := range sprintIssues {
			isDone := iss.IsClosed || iss.StatusColumn == "done"
			if !isDone {
				continue
			}
			closedDate := iss.UpdatedAt.UTC().Format("2006-01-02")
			if iss.ClosedAt != nil {
				closedDate = iss.ClosedAt.UTC().Format("2006-01-02")
			}
			if closedDate <= dStr {
				remaining -= iss.StoryPoints
			}
			if closedDate == dStr {
				completedToday += iss.StoryPoints
			}
		}
		if remaining < 0 {
			remaining = 0
		}
		burndown = append(burndown, BurndownPoint{
			Date:            dStr,
			IdealPoints:     ideal,
			RemainingPoints: remaining,
			CompletedToday:  completedToday,
		})
	}

	// Velocity across up to last 8 sprints
	var velocity []VelocityPoint
	for i := len(allSprints) - 1; i >= 0; i-- {
		s := allSprints[i]
		velocity = append(velocity, VelocityPoint{
			SprintID:        s.ID,
			Name:            s.Name,
			Status:          s.Status,
			CommittedPoints: s.TotalPoints,
			CompletedPoints: s.DonePoints,
			TotalIssues:     s.TotalIssues,
			CompletedIssues: s.DoneIssues,
		})
	}
	if len(velocity) > 8 {
		velocity = velocity[len(velocity)-8:]
	}
	if velocity == nil {
		velocity = []VelocityPoint{}
	}

	return &SprintReport{
		Sprint:          sprint,
		TotalIssues:     len(sprintIssues),
		CompletedIssues: completedCount,
		OpenIssues:      len(sprintIssues) - completedCount,
		TotalPoints:     totalPoints,
		CompletedPoints: completedPoints,
		CompletionPct:   completionPct,
		OverdueCount:    overdueCount,
		AvgCycleTimeHrs: avgCycle,
		ByType:          byType,
		ByPriority:      byPriority,
		ByStatus:        byStatus,
		ByAssignee:      byAssignee,
		Burndown:        burndown,
		Velocity:        velocity,
		Issues:          sprintIssues,
	}
}

func buildDailyCallReport(sprintIssues []*Issue, dateStr string) []DailyCallUserSummary {
	if len(sprintIssues) == 0 {
		return []DailyCallUserSummary{}
	}
	issueByID := make(map[int64]*Issue, len(sprintIssues))
	placeholders := make([]string, 0, len(sprintIssues))
	args := make([]any, 0, len(sprintIssues)+1)
	for _, iss := range sprintIssues {
		issueByID[iss.ID] = iss
		placeholders = append(placeholders, "?")
		args = append(args, iss.ID)
	}
	args = append(args, dateStr)

	type userAgg struct {
		summary DailyCallUserSummary
		tasks   map[int64]*DailyCallTaskItem
	}
	byUser := map[string]*userAgg{}
	ensureUser := func(uname string) *userAgg {
		if uname == "" {
			return nil
		}
		if a, ok := byUser[uname]; ok {
			return a
		}
		a := &userAgg{
			summary: DailyCallUserSummary{Username: uname},
			tasks:   map[int64]*DailyCallTaskItem{},
		}
		byUser[uname] = a
		return a
	}

	// Include tasks created on dateStr
	for _, iss := range sprintIssues {
		if iss.CreatedAt.UTC().Format("2006-01-02") == dateStr && iss.PosterName != "" {
			ua := ensureUser(iss.PosterName)
			ua.summary.TotalUpdates++
			ua.tasks[iss.ID] = &DailyCallTaskItem{
				IssueID:       iss.ID,
				IndexNumber:   iss.IndexNumber,
				RepoOwner:     iss.RepoOwner,
				RepoName:      iss.RepoName,
				Title:         iss.Title,
				StatusColumn:  iss.StatusColumn,
				LastAction:    "created task",
				LastUpdatedAt: iss.CreatedAt.UTC(),
			}
		}
	}

	query := fmt.Sprintf(`
		SELECT c.issue_id, u.username, c.type, c.content, c.created_at
		FROM comments c
		JOIN users u ON u.id = c.poster_id
		WHERE c.issue_id IN (%s) AND DATE(c.created_at) = ?
		ORDER BY c.created_at ASC
	`, strings.Join(placeholders, ","))

	rows, err := DB.Query(query, args...)
	if err == nil {
		defer rows.Close()
		for rows.Next() {
			var issueID int64
			var uname, cType, content string
			var createdAt time.Time
			if err := rows.Scan(&issueID, &uname, &cType, &content, &createdAt); err != nil {
				continue
			}
			iss := issueByID[issueID]
			if iss == nil {
				continue
			}
			ua := ensureUser(uname)
			if ua == nil {
				continue
			}
			ua.summary.TotalUpdates++
			switch cType {
			case "history", "close", "reopen":
				ua.summary.StatusMoves++
			case "review":
				ua.summary.ReviewsDone++
			case "comment":
				ua.summary.CommentsAdded++
			}
			actionText := strings.TrimSpace(content)
			if cType == "close" {
				actionText = "closed task"
			} else if cType == "reopen" {
				actionText = "reopened task"
			} else if cType == "comment" && len(actionText) > 90 {
				actionText = actionText[:90] + "..."
			}
			effectiveCol := iss.StatusColumn
			if iss.IsClosed {
				effectiveCol = "done"
			}
			ua.tasks[iss.ID] = &DailyCallTaskItem{
				IssueID:       iss.ID,
				IndexNumber:   iss.IndexNumber,
				RepoOwner:     iss.RepoOwner,
				RepoName:      iss.RepoName,
				Title:         iss.Title,
				StatusColumn:  effectiveCol,
				LastAction:    actionText,
				LastUpdatedAt: createdAt.UTC(),
			}
		}
	}

	result := make([]DailyCallUserSummary, 0, len(byUser))
	for _, ua := range byUser {
		tasks := make([]DailyCallTaskItem, 0, len(ua.tasks))
		for _, t := range ua.tasks {
			tasks = append(tasks, *t)
		}
		sort.Slice(tasks, func(i, j int) bool {
			return tasks[i].LastUpdatedAt.After(tasks[j].LastUpdatedAt)
		})
		ua.summary.Tasks = tasks
		ua.summary.TasksTouched = len(tasks)
		result = append(result, ua.summary)
	}
	sort.Slice(result, func(i, j int) bool {
		if result[i].TasksTouched != result[j].TasksTouched {
			return result[i].TasksTouched > result[j].TasksTouched
		}
		if result[i].TotalUpdates != result[j].TotalUpdates {
			return result[i].TotalUpdates > result[j].TotalUpdates
		}
		return result[i].Username < result[j].Username
	})
	return result
}
