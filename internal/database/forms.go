package database

import (
	"database/sql"
	"encoding/json"
	"fmt"
	"regexp"
	"strings"
	"time"
)

// FormField represents a single interactive input on a ProGit Form.
type FormField struct {
	ID          string   `json:"id"`
	Label       string   `json:"label"`
	Type        string   `json:"type"` // text, textarea, email, number, date, select, radio, checkbox, boolean
	Required    bool     `json:"required"`
	Placeholder string   `json:"placeholder,omitempty"`
	HelpText    string   `json:"help_text,omitempty"`
	Options     []string `json:"options,omitempty"`
}

// FormDesign controls the visual layout and theme of a ProGit Form.
type FormDesign struct {
	Layout        string `json:"layout"`         // "conversational" | "classic"
	Theme         string `json:"theme"`          // "emerald" | "ocean" | "midnight" | "sunset" | "minimal"
	WelcomeScreen bool   `json:"welcome_screen"` // show intro cover screen in conversational mode
	CTAText       string `json:"cta_text,omitempty"`
}

// DefaultFormDesign returns the default modern Youform-inspired form presentation settings.
func DefaultFormDesign() FormDesign {
	return FormDesign{
		Layout:        "conversational",
		Theme:         "emerald",
		WelcomeScreen: true,
	}
}

// NormalizeFormDesign ensures design values belong to supported presets.
func NormalizeFormDesign(d FormDesign) FormDesign {
	switch strings.ToLower(strings.TrimSpace(d.Layout)) {
	case "classic":
		d.Layout = "classic"
	default:
		d.Layout = "conversational"
	}
	switch strings.ToLower(strings.TrimSpace(d.Theme)) {
	case "ocean", "midnight", "sunset", "minimal", "emerald":
		d.Theme = strings.ToLower(strings.TrimSpace(d.Theme))
	default:
		d.Theme = "emerald"
	}
	d.CTAText = strings.TrimSpace(d.CTAText)
	if len(d.CTAText) > 40 {
		d.CTAText = d.CTAText[:40]
	}
	return d
}

// Form represents a shareable form stored in user space and backed by a Git repository.
type Form struct {
	ID             int64       `json:"id"`
	OwnerID        int64       `json:"owner_id"`
	OwnerName      string      `json:"owner_name"`
	RepoID         *int64      `json:"repo_id,omitempty"`
	RepoName       string      `json:"repo_name"`
	Slug           string      `json:"slug"`
	Title          string      `json:"title"`
	Description    string      `json:"description"`
	Fields         []FormField `json:"fields"`
	Design         FormDesign  `json:"design"`
	IsOpen         bool        `json:"is_open"`
	RequireAuth    bool        `json:"require_auth"`
	OnePerUser     bool        `json:"one_per_user"`
	ConfirmMessage string      `json:"confirm_message"`
	NumSubmissions int         `json:"num_submissions"`
	CreatedAt      time.Time   `json:"created_at"`
	UpdatedAt      time.Time   `json:"updated_at"`
}

// FormSubmission represents a single submitted form response row.
type FormSubmission struct {
	ID                int64          `json:"id"`
	FormID            int64          `json:"form_id"`
	SubmitterID       *int64         `json:"submitter_id,omitempty"`
	SubmitterUsername string         `json:"submitter_username"`
	Answers           map[string]any `json:"answers"`
	CreatedAt         time.Time      `json:"created_at"`
}

var formSlugRegexp = regexp.MustCompile(`[^a-z0-9-]+`)

// NormalizeFormSlug sanitizes a form title or slug into a URL-safe identifier.
func NormalizeFormSlug(raw string) string {
	s := strings.ToLower(strings.TrimSpace(raw))
	s = strings.ReplaceAll(s, "_", "-")
	s = strings.ReplaceAll(s, " ", "-")
	s = formSlugRegexp.ReplaceAllString(s, "-")
	s = strings.Trim(s, "-")
	for strings.Contains(s, "--") {
		s = strings.ReplaceAll(s, "--", "-")
	}
	if len(s) > 64 {
		s = strings.TrimRight(s[:64], "-")
	}
	if s == "" {
		s = "form"
	}
	return s
}

func scanFormRow(scanner interface{ Scan(...any) error }) (*Form, error) {
	f := &Form{}
	var fieldsJSON string
	var designJSON string
	var repoID sql.NullInt64
	err := scanner.Scan(
		&f.ID, &f.OwnerID, &f.OwnerName, &repoID, &f.RepoName,
		&f.Slug, &f.Title, &f.Description, &fieldsJSON, &designJSON,
		&f.IsOpen, &f.RequireAuth, &f.OnePerUser, &f.ConfirmMessage,
		&f.NumSubmissions, &f.CreatedAt, &f.UpdatedAt,
	)
	if err != nil {
		return nil, err
	}
	if repoID.Valid {
		v := repoID.Int64
		f.RepoID = &v
	}
	if err := json.Unmarshal([]byte(fieldsJSON), &f.Fields); err != nil {
		f.Fields = []FormField{}
	}
	if f.Fields == nil {
		f.Fields = []FormField{}
	}
	design := DefaultFormDesign()
	if strings.TrimSpace(designJSON) != "" && strings.TrimSpace(designJSON) != "{}" {
		_ = json.Unmarshal([]byte(designJSON), &design)
	}
	f.Design = NormalizeFormDesign(design)
	return f, nil
}

// CreateForm inserts a new form record and returns the populated Form.
func CreateForm(ownerID int64, repoID *int64, repoName, slug, title, description string, fields []FormField, design FormDesign, isOpen, requireAuth, onePerUser bool, confirmMessage string) (*Form, error) {
	if DB == nil {
		return nil, fmt.Errorf("database not initialized")
	}
	title = strings.TrimSpace(title)
	if title == "" {
		return nil, fmt.Errorf("form title is required")
	}
	slug = NormalizeFormSlug(slug)
	if strings.TrimSpace(repoName) == "" {
		repoName = "progit-forms"
	}
	if strings.TrimSpace(confirmMessage) == "" {
		confirmMessage = "Thank you! Your response has been recorded."
	}
	if fields == nil {
		fields = []FormField{}
	}
	fieldsBytes, err := json.Marshal(fields)
	if err != nil {
		return nil, err
	}
	designBytes, err := json.Marshal(NormalizeFormDesign(design))
	if err != nil {
		return nil, err
	}
	res, err := DB.Exec(`
		INSERT INTO forms (owner_id, repo_id, repo_name, slug, title, description, fields_json, design_json, is_open, require_auth, one_per_user, confirm_message)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
	`, ownerID, repoID, repoName, slug, title, description, string(fieldsBytes), string(designBytes), isOpen, requireAuth, onePerUser, confirmMessage)
	if err != nil {
		return nil, err
	}
	id, _ := res.LastInsertId()
	return GetFormByID(id)
}

// GetFormByID returns a form by primary ID.
func GetFormByID(id int64) (*Form, error) {
	row := DB.QueryRow(`
		SELECT f.id, f.owner_id, u.username, f.repo_id, f.repo_name,
		       f.slug, f.title, f.description, f.fields_json, f.design_json,
		       f.is_open, f.require_auth, f.one_per_user, f.confirm_message,
		       f.num_submissions, f.created_at, f.updated_at
		FROM forms f
		JOIN users u ON u.id = f.owner_id
		WHERE f.id = ?
	`, id)
	return scanFormRow(row)
}

// GetFormByOwnerSlug resolves a form by owner username/org and slug.
func GetFormByOwnerSlug(ownerName, slug string) (*Form, error) {
	row := DB.QueryRow(`
		SELECT f.id, f.owner_id, u.username, f.repo_id, f.repo_name,
		       f.slug, f.title, f.description, f.fields_json, f.design_json,
		       f.is_open, f.require_auth, f.one_per_user, f.confirm_message,
		       f.num_submissions, f.created_at, f.updated_at
		FROM forms f
		JOIN users u ON u.id = f.owner_id
		WHERE u.username = ? COLLATE NOCASE AND f.slug = ? COLLATE NOCASE
	`, strings.TrimSpace(ownerName), strings.TrimSpace(slug))
	return scanFormRow(row)
}

// ListFormsForUser returns all forms owned by the user or by organizations they belong to.
func ListFormsForUser(userID int64) ([]*Form, error) {
	rows, err := DB.Query(`
		SELECT f.id, f.owner_id, u.username, f.repo_id, f.repo_name,
		       f.slug, f.title, f.description, f.fields_json, f.design_json,
		       f.is_open, f.require_auth, f.one_per_user, f.confirm_message,
		       f.num_submissions, f.created_at, f.updated_at
		FROM forms f
		JOIN users u ON u.id = f.owner_id
		WHERE f.owner_id = ?
		   OR EXISTS (SELECT 1 FROM org_members om WHERE om.org_id = f.owner_id AND om.user_id = ?)
		ORDER BY f.updated_at DESC, f.id DESC
	`, userID, userID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	list := []*Form{}
	for rows.Next() {
		f, err := scanFormRow(rows)
		if err != nil {
			return nil, err
		}
		list = append(list, f)
	}
	return list, rows.Err()
}

// UpdateForm updates form schema and behavior settings.
func UpdateForm(id int64, title, description string, fields []FormField, design FormDesign, isOpen, requireAuth, onePerUser bool, confirmMessage string) (*Form, error) {
	title = strings.TrimSpace(title)
	if title == "" {
		return nil, fmt.Errorf("form title is required")
	}
	if strings.TrimSpace(confirmMessage) == "" {
		confirmMessage = "Thank you! Your response has been recorded."
	}
	if fields == nil {
		fields = []FormField{}
	}
	fieldsBytes, err := json.Marshal(fields)
	if err != nil {
		return nil, err
	}
	designBytes, err := json.Marshal(NormalizeFormDesign(design))
	if err != nil {
		return nil, err
	}
	_, err = DB.Exec(`
		UPDATE forms
		SET title = ?, description = ?, fields_json = ?, design_json = ?, is_open = ?, require_auth = ?, one_per_user = ?, confirm_message = ?, updated_at = CURRENT_TIMESTAMP
		WHERE id = ?
	`, title, description, string(fieldsBytes), string(designBytes), isOpen, requireAuth, onePerUser, confirmMessage, id)
	if err != nil {
		return nil, err
	}
	return GetFormByID(id)
}

// UpdateFormRepoLink links a form to its backing repository ID and name.
func UpdateFormRepoLink(formID, repoID int64, repoName string) error {
	_, err := DB.Exec(`UPDATE forms SET repo_id = ?, repo_name = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`, repoID, repoName, formID)
	return err
}

// DeleteForm removes a form and cascades to all its submissions.
func DeleteForm(id int64) error {
	_, err := DB.Exec(`DELETE FROM forms WHERE id = ?`, id)
	return err
}

// HasUserSubmittedForm checks if a signed-in user already submitted to a form.
func HasUserSubmittedForm(formID, userID int64) (bool, error) {
	var count int
	err := DB.QueryRow(`SELECT COUNT(*) FROM form_submissions WHERE form_id = ? AND submitter_id = ?`, formID, userID).Scan(&count)
	return count > 0, err
}

// CreateFormSubmission stores a response row and increments num_submissions atomically.
func CreateFormSubmission(formID int64, submitterID *int64, submitterUsername string, answers map[string]any) (*FormSubmission, error) {
	if answers == nil {
		answers = map[string]any{}
	}
	ansBytes, err := json.Marshal(answers)
	if err != nil {
		return nil, err
	}
	tx, err := DB.Begin()
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()

	res, err := tx.Exec(`
		INSERT INTO form_submissions (form_id, submitter_id, submitter_username, answers_json)
		VALUES (?, ?, ?, ?)
	`, formID, submitterID, submitterUsername, string(ansBytes))
	if err != nil {
		return nil, err
	}
	subID, _ := res.LastInsertId()

	if _, err := tx.Exec(`UPDATE forms SET num_submissions = num_submissions + 1, updated_at = CURRENT_TIMESTAMP WHERE id = ?`, formID); err != nil {
		return nil, err
	}
	if err := tx.Commit(); err != nil {
		return nil, err
	}

	return GetFormSubmissionByID(subID)
}

// GetFormSubmissionByID returns a single submission row.
func GetFormSubmissionByID(id int64) (*FormSubmission, error) {
	s := &FormSubmission{}
	var ansJSON string
	var subID sql.NullInt64
	err := DB.QueryRow(`
		SELECT id, form_id, submitter_id, submitter_username, answers_json, created_at
		FROM form_submissions
		WHERE id = ?
	`, id).Scan(&s.ID, &s.FormID, &subID, &s.SubmitterUsername, &ansJSON, &s.CreatedAt)
	if err != nil {
		return nil, err
	}
	if subID.Valid {
		v := subID.Int64
		s.SubmitterID = &v
	}
	if err := json.Unmarshal([]byte(ansJSON), &s.Answers); err != nil || s.Answers == nil {
		s.Answers = map[string]any{}
	}
	return s, nil
}

// ListFormSubmissions returns responses for a form ordered newest-first, with optional substring filter.
func ListFormSubmissions(formID int64, query string, limit, offset int) ([]*FormSubmission, int, error) {
	if limit <= 0 {
		limit = 200
	}
	if limit > 1000 {
		limit = 1000
	}
	if offset < 0 {
		offset = 0
	}
	q := strings.TrimSpace(query)
	where := "WHERE form_id = ?"
	args := []any{formID}
	if q != "" {
		like := "%" + q + "%"
		where += " AND (answers_json LIKE ? OR submitter_username LIKE ?)"
		args = append(args, like, like)
	}

	var total int
	if err := DB.QueryRow(`SELECT COUNT(*) FROM form_submissions `+where, args...).Scan(&total); err != nil {
		return nil, 0, err
	}

	rows, err := DB.Query(`
		SELECT id, form_id, submitter_id, submitter_username, answers_json, created_at
		FROM form_submissions `+where+`
		ORDER BY id DESC LIMIT ? OFFSET ?
	`, append(args, limit, offset)...)
	if err != nil {
		return nil, 0, err
	}
	defer rows.Close()

	list := []*FormSubmission{}
	for rows.Next() {
		s := &FormSubmission{}
		var ansJSON string
		var subID sql.NullInt64
		if err := rows.Scan(&s.ID, &s.FormID, &subID, &s.SubmitterUsername, &ansJSON, &s.CreatedAt); err != nil {
			return nil, 0, err
		}
		if subID.Valid {
			v := subID.Int64
			s.SubmitterID = &v
		}
		if err := json.Unmarshal([]byte(ansJSON), &s.Answers); err != nil || s.Answers == nil {
			s.Answers = map[string]any{}
		}
		list = append(list, s)
	}
	return list, total, rows.Err()
}

// DeleteFormSubmission removes a submission row and decrements num_submissions.
func DeleteFormSubmission(formID, subID int64) error {
	tx, err := DB.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()

	res, err := tx.Exec(`DELETE FROM form_submissions WHERE id = ? AND form_id = ?`, subID, formID)
	if err != nil {
		return err
	}
	aff, _ := res.RowsAffected()
	if aff == 0 {
		return fmt.Errorf("submission not found")
	}
	if _, err := tx.Exec(`UPDATE forms SET num_submissions = MAX(0, num_submissions - 1), updated_at = CURRENT_TIMESTAMP WHERE id = ?`, formID); err != nil {
		return err
	}
	return tx.Commit()
}
