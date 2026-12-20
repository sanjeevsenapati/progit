package database

import (
	"database/sql"
	"strings"
	"time"
)

// Bookmark represents a user's saved link with folder, tags, and pin state.
type Bookmark struct {
	ID          int64     `json:"id"`
	UserID      int64     `json:"user_id"`
	Title       string    `json:"title"`
	URL         string    `json:"url"`
	Description string    `json:"description"`
	Folder      string    `json:"folder"`
	Tags        string    `json:"tags"`
	IsPinned    bool      `json:"is_pinned"`
	CreatedAt   time.Time `json:"created_at"`
	UpdatedAt   time.Time `json:"updated_at"`
}

func ListBookmarksByUser(userID int64) ([]*Bookmark, error) {
	rows, err := DB.Query(`
		SELECT id, user_id, title, url, description, folder, tags, is_pinned, created_at, updated_at
		FROM bookmarks
		WHERE user_id = ?
		ORDER BY is_pinned DESC, updated_at DESC, id DESC
	`, userID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var list []*Bookmark
	for rows.Next() {
		b := &Bookmark{}
		if err := rows.Scan(&b.ID, &b.UserID, &b.Title, &b.URL, &b.Description, &b.Folder, &b.Tags, &b.IsPinned, &b.CreatedAt, &b.UpdatedAt); err != nil {
			return nil, err
		}
		list = append(list, b)
	}
	if list == nil {
		list = []*Bookmark{}
	}
	return list, rows.Err()
}

func GetBookmarkByID(id, userID int64) (*Bookmark, error) {
	b := &Bookmark{}
	err := DB.QueryRow(`
		SELECT id, user_id, title, url, description, folder, tags, is_pinned, created_at, updated_at
		FROM bookmarks
		WHERE id = ? AND user_id = ?
	`, id, userID).Scan(&b.ID, &b.UserID, &b.Title, &b.URL, &b.Description, &b.Folder, &b.Tags, &b.IsPinned, &b.CreatedAt, &b.UpdatedAt)
	if err == sql.ErrNoRows {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	return b, nil
}

func CreateBookmark(b *Bookmark) error {
	if strings.TrimSpace(b.Folder) == "" {
		b.Folder = "General"
	}
	now := time.Now().UTC()
	b.CreatedAt = now
	b.UpdatedAt = now
	res, err := DB.Exec(`
		INSERT INTO bookmarks (user_id, title, url, description, folder, tags, is_pinned, created_at, updated_at)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
	`, b.UserID, b.Title, b.URL, b.Description, b.Folder, b.Tags, b.IsPinned, b.CreatedAt, b.UpdatedAt)
	if err != nil {
		return err
	}
	id, err := res.LastInsertId()
	if err == nil {
		b.ID = id
	}
	return nil
}

func UpdateBookmark(b *Bookmark) error {
	if strings.TrimSpace(b.Folder) == "" {
		b.Folder = "General"
	}
	b.UpdatedAt = time.Now().UTC()
	_, err := DB.Exec(`
		UPDATE bookmarks
		SET title = ?, url = ?, description = ?, folder = ?, tags = ?, is_pinned = ?, updated_at = ?
		WHERE id = ? AND user_id = ?
	`, b.Title, b.URL, b.Description, b.Folder, b.Tags, b.IsPinned, b.UpdatedAt, b.ID, b.UserID)
	return err
}

func DeleteBookmark(id, userID int64) error {
	_, err := DB.Exec(`DELETE FROM bookmarks WHERE id = ? AND user_id = ?`, id, userID)
	return err
}
