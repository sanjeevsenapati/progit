package api

import (
	"encoding/json"
	"net/http"
	"strconv"
	"strings"

	"progit.io/progit/internal/auth"
	"progit.io/progit/internal/database"
)

func (r *Router) handleListBookmarks(w http.ResponseWriter, req *http.Request) {
	user := auth.AuthenticateRequest(req)
	if user == nil {
		jsonError(w, http.StatusUnauthorized, "Authentication required")
		return
	}

	items, err := database.ListBookmarksByUser(user.ID)
	if err != nil {
		jsonError(w, http.StatusInternalServerError, "Failed to load bookmarks")
		return
	}
	jsonResponse(w, http.StatusOK, items)
}

func normalizeBookmarkURL(raw string) (string, bool) {
	u := strings.TrimSpace(raw)
	if u == "" {
		return "", false
	}
	lower := strings.ToLower(u)
	if strings.HasPrefix(lower, "http://") || strings.HasPrefix(lower, "https://") || strings.HasPrefix(u, "/") {
		return u, true
	}
	if strings.Contains(lower, ":") {
		// Reject javascript:, data:, file:, etc.
		return "", false
	}
	return "https://" + u, true
}

func (r *Router) handleCreateBookmark(w http.ResponseWriter, req *http.Request) {
	user := auth.AuthenticateRequest(req)
	if user == nil {
		jsonError(w, http.StatusUnauthorized, "Authentication required")
		return
	}

	var body struct {
		Title       string `json:"title"`
		URL         string `json:"url"`
		Description string `json:"description"`
		Folder      string `json:"folder"`
		Tags        string `json:"tags"`
		IsPinned    bool   `json:"is_pinned"`
	}
	if err := json.NewDecoder(req.Body).Decode(&body); err != nil {
		jsonError(w, http.StatusBadRequest, "Invalid JSON payload")
		return
	}

	title := strings.TrimSpace(body.Title)
	if title == "" {
		jsonError(w, http.StatusBadRequest, "Bookmark title is required")
		return
	}
	cleanURL, ok := normalizeBookmarkURL(body.URL)
	if !ok {
		jsonError(w, http.StatusBadRequest, "A valid http(s) or relative URL is required")
		return
	}

	b := &database.Bookmark{
		UserID:      user.ID,
		Title:       title,
		URL:         cleanURL,
		Description: strings.TrimSpace(body.Description),
		Folder:      strings.TrimSpace(body.Folder),
		Tags:        strings.TrimSpace(body.Tags),
		IsPinned:    body.IsPinned,
	}
	if err := database.CreateBookmark(b); err != nil {
		jsonError(w, http.StatusInternalServerError, "Failed to create bookmark")
		return
	}

	database.CreateActivity(user.ID, user.Username, nil, "", "bookmark_create", b.Title+" ("+b.URL+")")
	jsonResponse(w, http.StatusCreated, b)
}

func (r *Router) handleUpdateBookmark(w http.ResponseWriter, req *http.Request) {
	user := auth.AuthenticateRequest(req)
	if user == nil {
		jsonError(w, http.StatusUnauthorized, "Authentication required")
		return
	}

	id, err := strconv.ParseInt(req.PathValue("id"), 10, 64)
	if err != nil || id <= 0 {
		jsonError(w, http.StatusBadRequest, "Invalid bookmark ID")
		return
	}

	existing, err := database.GetBookmarkByID(id, user.ID)
	if err != nil {
		jsonError(w, http.StatusInternalServerError, "Failed to fetch bookmark")
		return
	}
	if existing == nil {
		jsonError(w, http.StatusNotFound, "Bookmark not found")
		return
	}

	var body struct {
		Title       *string `json:"title"`
		URL         *string `json:"url"`
		Description *string `json:"description"`
		Folder      *string `json:"folder"`
		Tags        *string `json:"tags"`
		IsPinned    *bool   `json:"is_pinned"`
	}
	if err := json.NewDecoder(req.Body).Decode(&body); err != nil {
		jsonError(w, http.StatusBadRequest, "Invalid JSON payload")
		return
	}

	if body.Title != nil {
		t := strings.TrimSpace(*body.Title)
		if t == "" {
			jsonError(w, http.StatusBadRequest, "Bookmark title cannot be empty")
			return
		}
		existing.Title = t
	}
	if body.URL != nil {
		cleanURL, ok := normalizeBookmarkURL(*body.URL)
		if !ok {
			jsonError(w, http.StatusBadRequest, "A valid http(s) or relative URL is required")
			return
		}
		existing.URL = cleanURL
	}
	if body.Description != nil {
		existing.Description = strings.TrimSpace(*body.Description)
	}
	if body.Folder != nil {
		existing.Folder = strings.TrimSpace(*body.Folder)
	}
	if body.Tags != nil {
		existing.Tags = strings.TrimSpace(*body.Tags)
	}
	if body.IsPinned != nil {
		existing.IsPinned = *body.IsPinned
	}

	if err := database.UpdateBookmark(existing); err != nil {
		jsonError(w, http.StatusInternalServerError, "Failed to update bookmark")
		return
	}

	database.CreateActivity(user.ID, user.Username, nil, "", "bookmark_update", existing.Title)
	jsonResponse(w, http.StatusOK, existing)
}

func (r *Router) handleDeleteBookmark(w http.ResponseWriter, req *http.Request) {
	user := auth.AuthenticateRequest(req)
	if user == nil {
		jsonError(w, http.StatusUnauthorized, "Authentication required")
		return
	}

	id, err := strconv.ParseInt(req.PathValue("id"), 10, 64)
	if err != nil || id <= 0 {
		jsonError(w, http.StatusBadRequest, "Invalid bookmark ID")
		return
	}

	existing, err := database.GetBookmarkByID(id, user.ID)
	if err != nil {
		jsonError(w, http.StatusInternalServerError, "Failed to fetch bookmark")
		return
	}
	if existing == nil {
		jsonError(w, http.StatusNotFound, "Bookmark not found")
		return
	}

	if err := database.DeleteBookmark(id, user.ID); err != nil {
		jsonError(w, http.StatusInternalServerError, "Failed to delete bookmark")
		return
	}

	database.CreateActivity(user.ID, user.Username, nil, "", "bookmark_delete", existing.Title)
	jsonResponse(w, http.StatusOK, map[string]any{"deleted": true, "id": id})
}
