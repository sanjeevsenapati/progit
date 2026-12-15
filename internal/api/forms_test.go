package api

import (
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"sync"
	"testing"

	"progit.io/progit/internal/auth"
	"progit.io/progit/internal/database"
	"progit.io/progit/internal/git"
)

func TestProGitFormsEndToEndAndGitSync(t *testing.T) {
	router, cleanup := setupTestRouter(t)
	defer cleanup()

	passHash, _ := auth.HashPassword("StrongPass123!")
	alice, err := database.CreateUser("forms_alice", "alice@forms.local", passHash, "Alice", false)
	if err != nil {
		t.Fatalf("create alice: %v", err)
	}
	bob, err := database.CreateUser("forms_bob", "bob@forms.local", passHash, "Bob", false)
	if err != nil {
		t.Fatalf("create bob: %v", err)
	}
	aliceTok := "pgt_forms_alice"
	bobTok := "pgt_forms_bob"
	_, _ = database.CreateAccessToken(alice.ID, "tok-alice", aliceTok, "repo,user")
	_, _ = database.CreateAccessToken(bob.ID, "tok-bob", bobTok, "repo,user")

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
		if payload != nil {
			req.Header.Set("Content-Type", "application/json")
		}
		rec := httptest.NewRecorder()
		router.ServeHTTP(rec, req)
		return rec
	}

	// 1. Create a form under Alice's user space
	createPayload := map[string]any{
		"title":           "Release Readiness Survey",
		"description":     "Collect launch sign-offs from engineering",
		"confirm_message": "Sign-off recorded!",
		"fields": []map[string]any{
			{"id": "service_name", "label": "Service Name", "type": "text", "required": true},
			{"id": "severity", "label": "Risk Level", "type": "select", "required": true, "options": []string{"Low", "Medium", "High"}},
			{"id": "approved", "label": "QA Approved", "type": "boolean", "required": true},
			{"id": "contact", "label": "Contact Email", "type": "email", "required": false},
		},
	}
	recCreate := doReq("POST", "/api/v1/forms", aliceTok, createPayload)
	if recCreate.Code != http.StatusCreated {
		t.Fatalf("create form failed: %d %s", recCreate.Code, recCreate.Body.String())
	}
	var created database.Form
	if err := json.Unmarshal(recCreate.Body.Bytes(), &created); err != nil {
		t.Fatalf("decode created form: %v", err)
	}
	if created.Slug != "release-readiness-survey" || created.RepoName != "progit-forms" || created.RepoID == nil {
		t.Fatalf("unexpected form metadata: %+v", created)
	}

	// Auto-generated repository must be private in Alice's user space
	backingRepo, err := database.GetRepositoryByName("forms_alice", "progit-forms")
	if err != nil || backingRepo == nil || !backingRepo.IsPrivate {
		t.Fatalf("expected private backing repo forms_alice/progit-forms, got %+v (err=%v)", backingRepo, err)
	}

	// Verify schema.json and responses.csv were committed to the backing Git repo
	repoDir := filepath.Join(router.cfg.Repository.Root, "forms_alice", "progit-forms.git")
	schemaRaw, err := git.GetRaw(repoDir, "main", "forms/"+created.Slug+"/schema.json")
	if err != nil || !strings.Contains(string(schemaRaw), "Release Readiness Survey") {
		t.Fatalf("expected schema.json in git repo, got err=%v raw=%q", err, string(schemaRaw))
	}

	// 2. Validation enforcement on submit
	recBad := doReq("POST", "/api/v1/forms/forms_alice/"+created.Slug+"/submit", "", map[string]any{
		"answers": map[string]any{
			"service_name": "payments-api",
			"severity":     "Low",
			"approved":     false, // required boolean must be checked
		},
	})
	if recBad.Code != http.StatusBadRequest {
		t.Fatalf("expected 400 when required boolean unchecked, got %d: %s", recBad.Code, recBad.Body.String())
	}

	// 3. Concurrent public/authenticated submissions must all succeed cleanly without Git lock errors
	var wg sync.WaitGroup
	errs := make(chan error, 5)
	for i := 0; i < 5; i++ {
		wg.Add(1)
		go func(idx int) {
			defer wg.Done()
			tok := ""
			if idx%2 == 0 {
				tok = bobTok
			}
			rr := doReq("POST", "/api/v1/forms/forms_alice/"+created.Slug+"/submit", tok, map[string]any{
				"answers": map[string]any{
					"service_name": fmt.Sprintf("svc-%d", idx),
					"severity":     "Medium",
					"approved":     true,
					"contact":      fmt.Sprintf("dev%d@progit.local", idx),
				},
			})
			if rr.Code != http.StatusCreated {
				errs <- fmt.Errorf("submit %d failed: %d %s", idx, rr.Code, rr.Body.String())
			}
		}(i)
	}
	wg.Wait()
	close(errs)
	for e := range errs {
		t.Fatal(e)
	}

	// 4. Non-owner Bob cannot read responses or export CSV
	if rr := doReq("GET", "/api/v1/forms/forms_alice/"+created.Slug+"/responses", bobTok, nil); rr.Code != http.StatusForbidden {
		t.Fatalf("expected 403 for non-owner GET responses, got %d", rr.Code)
	}
	if rr := doReq("GET", "/api/v1/forms/forms_alice/"+created.Slug+"/export?format=csv", "", nil); rr.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401 for anonymous export, got %d", rr.Code)
	}

	// 5. Owner Alice retrieves tabular responses, exports CSV, and checks Git responses.csv
	recResp := doReq("GET", "/api/v1/forms/forms_alice/"+created.Slug+"/responses", aliceTok, nil)
	if recResp.Code != http.StatusOK {
		t.Fatalf("owner GET responses failed: %d %s", recResp.Code, recResp.Body.String())
	}
	var respPayload struct {
		Form        database.Form             `json:"form"`
		Submissions []database.FormSubmission `json:"submissions"`
		Total       int                       `json:"total"`
	}
	if err := json.Unmarshal(recResp.Body.Bytes(), &respPayload); err != nil {
		t.Fatalf("decode responses: %v", err)
	}
	if respPayload.Total != 5 || len(respPayload.Submissions) != 5 {
		t.Fatalf("expected 5 submissions, got total=%d len=%d", respPayload.Total, len(respPayload.Submissions))
	}

	recCSV := doReq("GET", "/api/v1/forms/forms_alice/"+created.Slug+"/export?format=csv", aliceTok, nil)
	if recCSV.Code != http.StatusOK || !strings.Contains(recCSV.Body.String(), "Service Name") || !strings.Contains(recCSV.Body.String(), "svc-4") {
		t.Fatalf("unexpected CSV export (%d): %s", recCSV.Code, recCSV.Body.String())
	}

	gitCSVRaw, err := git.GetRaw(repoDir, "main", "forms/"+created.Slug+"/responses.csv")
	if err != nil {
		t.Fatalf("read git responses.csv failed: %v", err)
	}
	for i := 0; i < 5; i++ {
		if !strings.Contains(string(gitCSVRaw), fmt.Sprintf("svc-%d", i)) {
			t.Errorf("expected git responses.csv to contain svc-%d, got:\n%s", i, string(gitCSVRaw))
		}
	}

	// 6. Test require_auth + one_per_user + closed enforcement + deletion sync
	recUpdate := doReq("PUT", "/api/v1/forms/forms_alice/"+created.Slug, aliceTok, map[string]any{
		"title":           created.Title,
		"description":     created.Description,
		"fields":          created.Fields,
		"is_open":         true,
		"require_auth":    true,
		"one_per_user":    true,
		"confirm_message": created.ConfirmMessage,
	})
	if recUpdate.Code != http.StatusOK {
		t.Fatalf("update form failed: %d %s", recUpdate.Code, recUpdate.Body.String())
	}
	// Bob already submitted earlier while signed in -> duplicate must be rejected with 409 Conflict
	if rr := doReq("POST", "/api/v1/forms/forms_alice/"+created.Slug+"/submit", bobTok, map[string]any{
		"answers": map[string]any{"service_name": "dup", "severity": "Low", "approved": true},
	}); rr.Code != http.StatusConflict {
		t.Fatalf("expected 409 for duplicate per-user submission, got %d: %s", rr.Code, rr.Body.String())
	}
	// Anonymous submission must return 401 when require_auth=true
	if rr := doReq("POST", "/api/v1/forms/forms_alice/"+created.Slug+"/submit", "", map[string]any{
		"answers": map[string]any{"service_name": "anon", "severity": "Low", "approved": true},
	}); rr.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401 for anonymous submission when require_auth=true, got %d", rr.Code)
	}

	// Delete one submission and confirm count drops to 4
	delTarget := respPayload.Submissions[0].ID
	if rr := doReq("DELETE", fmt.Sprintf("/api/v1/forms/forms_alice/%s/responses/%d", created.Slug, delTarget), aliceTok, nil); rr.Code != http.StatusOK {
		t.Fatalf("delete submission failed: %d %s", rr.Code, rr.Body.String())
	}
	recAfterDel := doReq("GET", "/api/v1/forms/forms_alice/"+created.Slug+"/responses", aliceTok, nil)
	_ = json.Unmarshal(recAfterDel.Body.Bytes(), &respPayload)
	if respPayload.Total != 4 {
		t.Fatalf("expected 4 submissions after delete, got %d", respPayload.Total)
	}

	// 7. Global EnableForms = false gates all endpoints cleanly
	router.cfg.Features.EnableForms = false
	if rr := doReq("GET", "/api/v1/forms", aliceTok, nil); rr.Code != http.StatusForbidden {
		t.Fatalf("expected 403 when EnableForms=false, got %d", rr.Code)
	}
	router.cfg.Features.EnableForms = true
}
