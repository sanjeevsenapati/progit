package database

import (
	"database/sql"
	"fmt"
	"regexp"
	"strings"
	"time"
)

// StudioItem represents a non-developer Document or Presentation Deck backed by Git.
type StudioItem struct {
	ID        int64     `json:"id"`
	OwnerID   int64     `json:"owner_id"`
	OwnerName string    `json:"owner_name"`
	RepoID    int64     `json:"repo_id"`
	RepoName  string    `json:"repo_name"`
	Slug      string    `json:"slug"`
	Kind      string    `json:"kind"` // "doc" or "deck"
	Title     string    `json:"title"`
	Summary   string    `json:"summary"`
	Folder    string    `json:"folder"`
	Content   string    `json:"content"`
	Theme     string    `json:"theme"`
	IsPublic  bool      `json:"is_public"`
	Version   int       `json:"version"`
	CreatedAt time.Time `json:"created_at"`
	UpdatedAt time.Time `json:"updated_at"`
}

var studioSlugUnsafeRe = regexp.MustCompile(`[^a-z0-9-]+`)

// SanitizeStudioSlug converts a title or slug into a clean URL-safe slug.
func SanitizeStudioSlug(raw string) string {
	s := strings.ToLower(strings.TrimSpace(raw))
	s = strings.ReplaceAll(s, "_", "-")
	s = strings.ReplaceAll(s, " ", "-")
	s = studioSlugUnsafeRe.ReplaceAllString(s, "-")
	s = strings.Trim(s, "-")
	for strings.Contains(s, "--") {
		s = strings.ReplaceAll(s, "--", "-")
	}
	if s == "" {
		s = fmt.Sprintf("item-%d", time.Now().Unix())
	}
	if len(s) > 80 {
		s = strings.Trim(s[:80], "-")
	}
	return s
}

func EnsureUniqueStudioSlug(ownerID int64, desired string) (string, error) {
	base := SanitizeStudioSlug(desired)
	candidate := base
	for i := 2; i < 500; i++ {
		var count int
		if err := DB.QueryRow(`SELECT COUNT(*) FROM studio_items WHERE owner_id = ? AND slug = ?`, ownerID, candidate).Scan(&count); err != nil {
			return "", err
		}
		if count == 0 {
			return candidate, nil
		}
		candidate = fmt.Sprintf("%s-%d", base, i)
	}
	return fmt.Sprintf("%s-%d", base, time.Now().UnixNano()), nil
}

func CreateStudioItem(item *StudioItem) error {
	if item.Kind != "deck" && item.Kind != "file" {
		item.Kind = "doc"
	}
	if strings.TrimSpace(item.Folder) == "" {
		item.Folder = "General"
	}
	if strings.TrimSpace(item.Theme) == "" {
		item.Theme = "emerald"
	}
	if strings.TrimSpace(item.RepoName) == "" {
		item.RepoName = "progit-docs"
	}
	if item.Version <= 0 {
		item.Version = 1
	}

	res, err := DB.Exec(`
		INSERT INTO studio_items (owner_id, repo_id, repo_name, slug, kind, title, summary, folder, content, theme, is_public, version)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
	`, item.OwnerID, item.RepoID, item.RepoName, item.Slug, item.Kind, item.Title, item.Summary, item.Folder, item.Content, item.Theme, item.IsPublic, item.Version)
	if err != nil {
		return err
	}
	id, _ := res.LastInsertId()
	item.ID = id
	return nil
}

func scanStudioItemRow(row interface {
	Scan(dest ...any) error
}) (*StudioItem, error) {
	it := &StudioItem{}
	if err := row.Scan(
		&it.ID, &it.OwnerID, &it.OwnerName, &it.RepoID, &it.RepoName,
		&it.Slug, &it.Kind, &it.Title, &it.Summary, &it.Folder, &it.Content,
		&it.Theme, &it.IsPublic, &it.Version, &it.CreatedAt, &it.UpdatedAt,
	); err != nil {
		return nil, err
	}
	return it, nil
}

const studioItemSelect = `
	SELECT s.id, s.owner_id, u.username, s.repo_id, s.repo_name,
	       s.slug, s.kind, s.title, s.summary, s.folder, s.content,
	       s.theme, s.is_public, s.version, s.created_at, s.updated_at
	FROM studio_items s
	JOIN users u ON u.id = s.owner_id
`

func GetStudioItemByOwnerAndSlug(ownerName, slug string) (*StudioItem, error) {
	row := DB.QueryRow(studioItemSelect+` WHERE LOWER(u.username) = LOWER(?) AND s.slug = ?`, ownerName, slug)
	it, err := scanStudioItemRow(row)
	if err == sql.ErrNoRows {
		return nil, nil
	}
	return it, err
}

func ListStudioItemsForUser(userID int64) ([]*StudioItem, error) {
	rows, err := DB.Query(studioItemSelect+`
		WHERE s.owner_id = ?
		   OR s.owner_id IN (SELECT org_id FROM org_members WHERE user_id = ?)
		ORDER BY s.updated_at DESC
	`, userID, userID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var items []*StudioItem
	for rows.Next() {
		it, err := scanStudioItemRow(rows)
		if err != nil {
			return nil, err
		}
		items = append(items, it)
	}
	return items, rows.Err()
}

func UpdateStudioItem(item *StudioItem) error {
	item.Version++
	_, err := DB.Exec(`
		UPDATE studio_items
		SET title = ?, summary = ?, folder = ?, content = ?, theme = ?, is_public = ?, version = ?, updated_at = CURRENT_TIMESTAMP
		WHERE id = ?
	`, item.Title, item.Summary, item.Folder, item.Content, item.Theme, item.IsPublic, item.Version, item.ID)
	return err
}

func UpdateStudioItemRepoMeta(itemID, repoID int64, repoName string) error {
	_, err := DB.Exec(`UPDATE studio_items SET repo_id = ?, repo_name = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`, repoID, repoName, itemID)
	return err
}

func DeleteStudioItem(id int64) error {
	_, err := DB.Exec(`DELETE FROM studio_items WHERE id = ?`, id)
	return err
}
