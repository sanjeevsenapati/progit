package api

import (
	"encoding/json"
	"net/http"
	"strconv"
	"strings"

	"progit.io/progit/internal/auth"
	"progit.io/progit/internal/database"
)

func (r *Router) handleListVaultItems(w http.ResponseWriter, req *http.Request) {
	if !r.cfg.Features.EnableVault {
		jsonError(w, http.StatusForbidden, "Certificate Manager & Vault is disabled by administrator")
		return
	}
	user := auth.AuthenticateRequest(req)
	if user == nil {
		jsonError(w, http.StatusUnauthorized, "Authentication required")
		return
	}

	items, err := database.ListVaultItemsByUser(user.ID)
	if err != nil {
		jsonError(w, http.StatusInternalServerError, "Failed to load vault items")
		return
	}
	jsonResponse(w, http.StatusOK, items)
}

func (r *Router) handleCreateVaultItem(w http.ResponseWriter, req *http.Request) {
	if !r.cfg.Features.EnableVault {
		jsonError(w, http.StatusForbidden, "Certificate Manager & Vault is disabled by administrator")
		return
	}
	user := auth.AuthenticateRequest(req)
	if user == nil {
		jsonError(w, http.StatusUnauthorized, "Authentication required")
		return
	}

	var body struct {
		Kind       string `json:"kind"` // password | api_key | certificate
		Name       string `json:"name"`
		Username   string `json:"username"`
		URL        string `json:"url"`
		Folder     string `json:"folder"`
		Secret     string `json:"secret"`
		PrivateKey string `json:"private_key"`
		CertPEM    string `json:"cert_pem"`
		Notes      string `json:"notes"`
	}
	if err := json.NewDecoder(req.Body).Decode(&body); err != nil {
		jsonError(w, http.StatusBadRequest, "Invalid JSON payload")
		return
	}

	name := strings.TrimSpace(body.Name)
	if name == "" {
		jsonError(w, http.StatusBadRequest, "Vault item name is required")
		return
	}

	kind := strings.ToLower(strings.TrimSpace(body.Kind))
	if kind == "" {
		kind = "password"
	}
	if kind != "password" && kind != "api_key" && kind != "certificate" {
		jsonError(w, http.StatusBadRequest, "Kind must be password, api_key, or certificate")
		return
	}

	if kind == "certificate" {
		if strings.TrimSpace(body.CertPEM) == "" {
			jsonError(w, http.StatusBadRequest, "Certificate PEM is required")
			return
		}
	} else if strings.TrimSpace(body.Secret) == "" {
		jsonError(w, http.StatusBadRequest, "Secret / password value is required")
		return
	}

	item := &database.VaultItem{
		UserID:   user.ID,
		Kind:     kind,
		Name:     name,
		Username: strings.TrimSpace(body.Username),
		URL:      strings.TrimSpace(body.URL),
		Folder:   strings.TrimSpace(body.Folder),
		CertPEM:  strings.TrimSpace(body.CertPEM),
		Notes:    strings.TrimSpace(body.Notes),
	}

	if err := database.CreateVaultItem(item, body.Secret, body.PrivateKey); err != nil {
		jsonError(w, http.StatusBadRequest, "Failed to store vault item: "+err.Error())
		return
	}

	database.CreateActivity(user.ID, user.Username, nil, "", "vault_create", item.Kind+": "+item.Name)
	jsonResponse(w, http.StatusCreated, item)
}

func (r *Router) handleRevealVaultItem(w http.ResponseWriter, req *http.Request) {
	if !r.cfg.Features.EnableVault {
		jsonError(w, http.StatusForbidden, "Certificate Manager & Vault is disabled by administrator")
		return
	}
	user := auth.AuthenticateRequest(req)
	if user == nil {
		jsonError(w, http.StatusUnauthorized, "Authentication required")
		return
	}

	id, err := strconv.ParseInt(req.PathValue("id"), 10, 64)
	if err != nil || id <= 0 {
		jsonError(w, http.StatusBadRequest, "Invalid vault item ID")
		return
	}

	item, err := database.GetVaultItemByID(id, user.ID)
	if err != nil {
		jsonError(w, http.StatusInternalServerError, "Failed to fetch vault item")
		return
	}
	if item == nil {
		jsonError(w, http.StatusNotFound, "Vault item not found")
		return
	}

	secret, privateKey, err := database.RevealVaultItemSecrets(item)
	if err != nil {
		jsonError(w, http.StatusInternalServerError, "Failed to decrypt vault secret")
		return
	}

	database.CreateActivity(user.ID, user.Username, nil, "", "vault_reveal", item.Kind+": "+item.Name)
	jsonResponse(w, http.StatusOK, map[string]any{
		"id":          item.ID,
		"secret":      secret,
		"private_key": privateKey,
	})
}

func (r *Router) handleDeleteVaultItem(w http.ResponseWriter, req *http.Request) {
	if !r.cfg.Features.EnableVault {
		jsonError(w, http.StatusForbidden, "Certificate Manager & Vault is disabled by administrator")
		return
	}
	user := auth.AuthenticateRequest(req)
	if user == nil {
		jsonError(w, http.StatusUnauthorized, "Authentication required")
		return
	}

	id, err := strconv.ParseInt(req.PathValue("id"), 10, 64)
	if err != nil || id <= 0 {
		jsonError(w, http.StatusBadRequest, "Invalid vault item ID")
		return
	}

	item, err := database.GetVaultItemByID(id, user.ID)
	if err != nil {
		jsonError(w, http.StatusInternalServerError, "Failed to fetch vault item")
		return
	}
	if item == nil {
		jsonError(w, http.StatusNotFound, "Vault item not found")
		return
	}

	if err := database.DeleteVaultItem(id, user.ID); err != nil {
		jsonError(w, http.StatusInternalServerError, "Failed to delete vault item")
		return
	}

	database.CreateActivity(user.ID, user.Username, nil, "", "vault_delete", item.Kind+": "+item.Name)
	jsonResponse(w, http.StatusOK, map[string]any{"deleted": true, "id": id})
}
