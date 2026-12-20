package api

import (
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"testing"

	"progit.io/progit/internal/auth"
	"progit.io/progit/internal/database"
)

func TestSprintReviewGateAndClosedRules(t *testing.T) {
	router, cleanup := setupTestRouter(t)
	defer cleanup()

	passHash, _ := auth.HashPassword("StrongPass123!")
	alice, err := database.CreateUser("rev_alice", "alice@rev.local", passHash, "Alice", false)
	if err != nil {
		t.Fatalf("create alice: %v", err)
	}
	bob, err := database.CreateUser("rev_bob", "bob@rev.local", passHash, "Bob", false)
	if err != nil {
		t.Fatalf("create bob: %v", err)
	}
	aliceTok := "pgt_rev_alice"
	bobTok := "pgt_rev_bob"
	charlie, err := database.CreateUser("rev_charlie", "charlie@rev.local", passHash, "Charlie", false)
	if err != nil {
		t.Fatalf("create charlie: %v", err)
	}
	charlieTok := "pgt_rev_charlie"
	_, _ = database.CreateAccessToken(alice.ID, "tok-alice", aliceTok, "repo,user")
	_, _ = database.CreateAccessToken(bob.ID, "tok-bob", bobTok, "repo,user")
	_, _ = database.CreateAccessToken(charlie.ID, "tok-charlie", charlieTok, "repo,user")

	doReq := func(method, target, tok string, payload any) *httptest.ResponseRecorder {
		var rdr io.Reader
		if payload != nil {
			b, _ := json.Marshal(payload)
			rdr = bytes.NewReader(b)
		}
		req := httptest.NewRequest(method, target, rdr)
		if tok != "" {
			req.Header.Set("Authorization", "Bearer "+tok)
		}
		req.Header.Set("Content-Type", "application/json")
		rec := httptest.NewRecorder()
		router.ServeHTTP(rec, req)
		return rec
	}

	// Create repo & add bob as collaborator
	rec := doReq(http.MethodPost, "/api/v1/repos", aliceTok, map[string]any{"name": "sprint-app", "auto_init": true})
	if rec.Code != http.StatusCreated {
		t.Fatalf("create repo: %d %s", rec.Code, rec.Body.String())
	}
	rec = doReq(http.MethodPut, "/api/v1/repos/rev_alice/sprint-app/collaborators/rev_bob", aliceTok, map[string]any{"permission": "write"})
	if rec.Code != http.StatusOK && rec.Code != http.StatusCreated && rec.Code != http.StatusNoContent {
		t.Fatalf("add collaborator: %d %s", rec.Code, rec.Body.String())
	}
	rec = doReq(http.MethodPut, "/api/v1/repos/rev_alice/sprint-app/collaborators/rev_charlie", aliceTok, map[string]any{"permission": "write"})
	if rec.Code != http.StatusOK && rec.Code != http.StatusCreated && rec.Code != http.StatusNoContent {
		t.Fatalf("add collaborator charlie: %d %s", rec.Code, rec.Body.String())
	}

	// Create sprint
	rec = doReq(http.MethodPost, "/api/v1/repos/rev_alice/sprint-app/sprints", aliceTok, map[string]any{"name": "Sprint 1"})
	if rec.Code != http.StatusCreated {
		t.Fatalf("create sprint: %d %s", rec.Code, rec.Body.String())
	}
	var sp database.Sprint
	_ = json.Unmarshal(rec.Body.Bytes(), &sp)

	// Create ticket with reviewer rev_bob
	rec = doReq(http.MethodPost, "/api/v1/repos/rev_alice/sprint-app/issues", aliceTok, map[string]any{
		"title":         "Implement review gate",
		"content":       "Test task",
		"sprint_id":     sp.ID,
		"status_column": "in_progress",
		"reviewer":      "rev_bob",
	})
	if rec.Code != http.StatusCreated {
		t.Fatalf("create issue: %d %s", rec.Code, rec.Body.String())
	}
	var iss database.Issue
	_ = json.Unmarshal(rec.Body.Bytes(), &iss)

	// Move to in_review
	rec = doReq(http.MethodPatch, fmt.Sprintf("/api/v1/repos/rev_alice/sprint-app/issues/%d/ticket", iss.IndexNumber), aliceTok, map[string]any{
		"status_column": "in_review",
	})
	if rec.Code != http.StatusOK {
		t.Fatalf("move to in_review: %d %s", rec.Code, rec.Body.String())
	}

	// Attempt to move in_progress -> done WITHOUT approval (let's also test in_progress -> done blocked)
	rec = doReq(http.MethodPatch, fmt.Sprintf("/api/v1/repos/rev_alice/sprint-app/issues/%d/ticket", iss.IndexNumber), aliceTok, map[string]any{
		"status_column": "in_progress",
	})
	if rec.Code != http.StatusOK {
		t.Fatalf("move to in_progress: %d %s", rec.Code, rec.Body.String())
	}
	rec = doReq(http.MethodPatch, fmt.Sprintf("/api/v1/repos/rev_alice/sprint-app/issues/%d/ticket", iss.IndexNumber), aliceTok, map[string]any{
		"status_column": "done",
	})
	if rec.Code != http.StatusBadRequest {
		t.Fatalf("expected 400 moving in_progress->done without approval, got %d: %s", rec.Code, rec.Body.String())
	}
	rec = doReq(http.MethodPatch, fmt.Sprintf("/api/v1/repos/rev_alice/sprint-app/issues/%d/ticket", iss.IndexNumber), aliceTok, map[string]any{
		"status_column": "in_review",
	})
	if rec.Code != http.StatusOK {
		t.Fatalf("move back to in_review: %d %s", rec.Code, rec.Body.String())
	}

	// Attempt to move in_review -> done WITHOUT approval (must fail 400)
	rec = doReq(http.MethodPatch, fmt.Sprintf("/api/v1/repos/rev_alice/sprint-app/issues/%d/ticket", iss.IndexNumber), aliceTok, map[string]any{
		"status_column": "done",
	})
	if rec.Code != http.StatusBadRequest {
		t.Fatalf("expected 400 moving in_review->done without approval, got %d: %s", rec.Code, rec.Body.String())
	}

	// Attempt to close issue while in_review WITHOUT approval (must fail 400)
	rec = doReq(http.MethodPatch, fmt.Sprintf("/api/v1/repos/rev_alice/sprint-app/issues/%d", iss.IndexNumber), aliceTok, map[string]any{
		"closed": true,
	})
	if rec.Code != http.StatusBadRequest {
		t.Fatalf("expected 400 closing in_review without approval, got %d: %s", rec.Code, rec.Body.String())
	}

	// Non-reviewer collaborator (charlie) tries to approve when bob is assigned (must fail 403)
	rec = doReq(http.MethodPost, fmt.Sprintf("/api/v1/repos/rev_alice/sprint-app/issues/%d/review", iss.IndexNumber), charlieTok, map[string]any{
		"action": "approve",
	})
	if rec.Code != http.StatusForbidden {
		t.Fatalf("expected 403 for non-reviewer collaborator approve, got %d: %s", rec.Code, rec.Body.String())
	}

	// Task in review can go back to in_progress
	rec = doReq(http.MethodPatch, fmt.Sprintf("/api/v1/repos/rev_alice/sprint-app/issues/%d/ticket", iss.IndexNumber), aliceTok, map[string]any{
		"status_column": "in_progress",
	})
	if rec.Code != http.StatusOK {
		t.Fatalf("move back to in_progress: %d %s", rec.Code, rec.Body.String())
	}

	// Move back to in_review, reviewer sends back to backlog
	rec = doReq(http.MethodPatch, fmt.Sprintf("/api/v1/repos/rev_alice/sprint-app/issues/%d/ticket", iss.IndexNumber), aliceTok, map[string]any{
		"status_column": "in_review",
	})
	if rec.Code != http.StatusOK {
		t.Fatalf("move to in_review again: %d %s", rec.Code, rec.Body.String())
	}
	rec = doReq(http.MethodPost, fmt.Sprintf("/api/v1/repos/rev_alice/sprint-app/issues/%d/review", iss.IndexNumber), bobTok, map[string]any{
		"action":        "request_changes",
		"target_column": "backlog",
		"comment":       "Needs more tests",
	})
	if rec.Code != http.StatusOK {
		t.Fatalf("request_changes -> backlog: %d %s", rec.Code, rec.Body.String())
	}
	var sentBackIss database.Issue
	_ = json.Unmarshal(rec.Body.Bytes(), &sentBackIss)
	if sentBackIss.SprintID != nil || sentBackIss.StatusColumn != "todo" {
		t.Fatalf("expected backlog (sprint_id=nil, status_column=todo), got sprint_id=%v status_column=%s", sentBackIss.SprintID, sentBackIss.StatusColumn)
	}

	// Move back to sprint & in_review, reviewer approves, then move to done
	rec = doReq(http.MethodPatch, fmt.Sprintf("/api/v1/repos/rev_alice/sprint-app/issues/%d/ticket", iss.IndexNumber), aliceTok, map[string]any{
		"sprint_id":     sp.ID,
		"status_column": "in_review",
	})
	if rec.Code != http.StatusOK {
		t.Fatalf("move to sprint & in_review: %d %s", rec.Code, rec.Body.String())
	}
	rec = doReq(http.MethodPost, fmt.Sprintf("/api/v1/repos/rev_alice/sprint-app/issues/%d/review", iss.IndexNumber), bobTok, map[string]any{
		"action":  "approve",
		"comment": "LGTM",
	})
	if rec.Code != http.StatusOK {
		t.Fatalf("approve review: %d %s", rec.Code, rec.Body.String())
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &iss)
	if !iss.ReviewApproved {
		t.Fatalf("expected review_approved=true")
	}
	rec = doReq(http.MethodPatch, fmt.Sprintf("/api/v1/repos/rev_alice/sprint-app/issues/%d/ticket", iss.IndexNumber), aliceTok, map[string]any{
		"status_column": "done",
	})
	if rec.Code != http.StatusOK {
		t.Fatalf("move approved task to done: %d %s", rec.Code, rec.Body.String())
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &iss)
	if iss.StatusColumn != "done" || !iss.IsClosed {
		t.Fatalf("expected done & closed, got status=%s closed=%v", iss.StatusColumn, iss.IsClosed)
	}

	// Task in Done after review cannot move to any other state or reopen
	rec = doReq(http.MethodPatch, fmt.Sprintf("/api/v1/repos/rev_alice/sprint-app/issues/%d/ticket", iss.IndexNumber), aliceTok, map[string]any{
		"status_column": "in_progress",
	})
	if rec.Code != http.StatusBadRequest {
		t.Fatalf("expected 400 moving Done-after-review task back to in_progress, got %d: %s", rec.Code, rec.Body.String())
	}
	rec = doReq(http.MethodPatch, fmt.Sprintf("/api/v1/repos/rev_alice/sprint-app/issues/%d", iss.IndexNumber), aliceTok, map[string]any{
		"closed": false,
	})
	if rec.Code != http.StatusBadRequest {
		t.Fatalf("expected 400 reopening Done-after-review task, got %d: %s", rec.Code, rec.Body.String())
	}

	// Verify task history is tracked in comments
	rec = doReq(http.MethodGet, fmt.Sprintf("/api/v1/repos/rev_alice/sprint-app/issues/%d/comments", iss.IndexNumber), aliceTok, nil)
	if rec.Code != http.StatusOK {
		t.Fatalf("list comments: %d %s", rec.Code, rec.Body.String())
	}
	var comments []database.Comment
	_ = json.Unmarshal(rec.Body.Bytes(), &comments)
	if len(comments) < 7 {
		t.Fatalf("expected >=7 history/review comments, got %d", len(comments))
	}

	// Start & complete sprint -> verify closed sprint cannot reopen, tasks in it cannot move, & backlog cannot be assigned to closed sprint
	rec = doReq(http.MethodPost, "/api/v1/repos/rev_alice/sprint-app/issues", aliceTok, map[string]any{
		"title":         "Task inside sprint before close",
		"sprint_id":     sp.ID,
		"status_column": "in_progress",
	})
	if rec.Code != http.StatusCreated {
		t.Fatalf("create in-sprint task: %d %s", rec.Code, rec.Body.String())
	}
	var inSprintIss database.Issue
	_ = json.Unmarshal(rec.Body.Bytes(), &inSprintIss)

	rec = doReq(http.MethodPost, fmt.Sprintf("/api/v1/repos/rev_alice/sprint-app/sprints/%d/start", sp.ID), aliceTok, map[string]any{})
	if rec.Code != http.StatusOK {
		t.Fatalf("start sprint: %d %s", rec.Code, rec.Body.String())
	}
	// Complete sprint without rollover (or verify task in closed sprint if rolled back; let's create a second closed sprint check)
	rec = doReq(http.MethodPost, fmt.Sprintf("/api/v1/repos/rev_alice/sprint-app/sprints/%d/complete", sp.ID), aliceTok, map[string]any{})
	if rec.Code != http.StatusOK {
		t.Fatalf("complete sprint: %d %s", rec.Code, rec.Body.String())
	}

	// Done task inside closed sprint cannot move either
	rec = doReq(http.MethodPatch, fmt.Sprintf("/api/v1/repos/rev_alice/sprint-app/issues/%d/ticket", iss.IndexNumber), aliceTok, map[string]any{
		"status_column": "todo",
	})
	if rec.Code != http.StatusBadRequest {
		t.Fatalf("expected 400 moving task in closed sprint, got %d: %s", rec.Code, rec.Body.String())
	}

	// Reopening closed sprint must fail 400
	rec = doReq(http.MethodPost, fmt.Sprintf("/api/v1/repos/rev_alice/sprint-app/sprints/%d/start", sp.ID), aliceTok, map[string]any{})
	if rec.Code != http.StatusBadRequest {
		t.Fatalf("expected 400 reopening closed sprint, got %d: %s", rec.Code, rec.Body.String())
	}

	// Backlog ticket cannot be assigned to closed sprint
	rec = doReq(http.MethodPost, "/api/v1/repos/rev_alice/sprint-app/issues", aliceTok, map[string]any{
		"title": "Backlog item",
	})
	if rec.Code != http.StatusCreated {
		t.Fatalf("create backlog issue: %d %s", rec.Code, rec.Body.String())
	}
	var backlogIss database.Issue
	_ = json.Unmarshal(rec.Body.Bytes(), &backlogIss)

	rec = doReq(http.MethodPatch, fmt.Sprintf("/api/v1/repos/rev_alice/sprint-app/issues/%d/ticket", backlogIss.IndexNumber), aliceTok, map[string]any{
		"sprint_id": sp.ID,
	})
	if rec.Code != http.StatusBadRequest {
		t.Fatalf("expected 400 assigning backlog to closed sprint, got %d: %s", rec.Code, rec.Body.String())
	}

	// Creating ticket directly in closed sprint must fail 400
	rec = doReq(http.MethodPost, "/api/v1/repos/rev_alice/sprint-app/issues", aliceTok, map[string]any{
		"title":     "Direct to closed",
		"sprint_id": sp.ID,
	})
	if rec.Code != http.StatusBadRequest {
		t.Fatalf("expected 400 creating ticket in closed sprint, got %d: %s", rec.Code, rec.Body.String())
	}

	// Ticket assigned to bob with no pre-assigned reviewer: assignee (bob) blocked (403), creator (alice) can review (200)
	rec = doReq(http.MethodPost, "/api/v1/repos/rev_alice/sprint-app/issues", aliceTok, map[string]any{
		"title":         "Creator reviewable task",
		"assignee":      "rev_bob",
		"status_column": "in_review",
	})
	if rec.Code != http.StatusCreated {
		t.Fatalf("create unassigned reviewer issue: %d %s", rec.Code, rec.Body.String())
	}
	var noRevIss database.Issue
	_ = json.Unmarshal(rec.Body.Bytes(), &noRevIss)

	rec = doReq(http.MethodPost, fmt.Sprintf("/api/v1/repos/rev_alice/sprint-app/issues/%d/review", noRevIss.IndexNumber), bobTok, map[string]any{
		"action": "approve",
	})
	if rec.Code != http.StatusForbidden {
		t.Fatalf("expected 403 for assignee self-review, got %d: %s", rec.Code, rec.Body.String())
	}
	rec = doReq(http.MethodPost, fmt.Sprintf("/api/v1/repos/rev_alice/sprint-app/issues/%d/review", noRevIss.IndexNumber), aliceTok, map[string]any{
		"action": "approve",
	})
	if rec.Code != http.StatusOK {
		t.Fatalf("expected 200 for creator review, got %d: %s", rec.Code, rec.Body.String())
	}
}
