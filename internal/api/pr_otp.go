package api

import (
	"bytes"
	"encoding/json"
	"fmt"
	"log"
	"net/http"
	"net/mail"
	"net/smtp"
	"os"
	"strconv"
	"strings"
	"time"

	"progit.io/progit/internal/auth"
	"progit.io/progit/internal/database"
)

func maskOTPTarget(channel, target string) string {
	t := strings.TrimSpace(target)
	if t == "" {
		return "registered contact"
	}
	if channel == "email" {
		parts := strings.SplitN(t, "@", 2)
		if len(parts) == 2 && len(parts[0]) > 2 {
			return parts[0][:2] + "***@" + parts[1]
		}
		return t
	}
	if len(t) > 4 {
		return strings.Repeat("*", len(t)-4) + t[len(t)-4:]
	}
	return t
}

func sendOTPViaSMTP(toEmail, repoFullName string, prIndex int64, code string) error {
	host := strings.TrimSpace(os.Getenv("PROGIT_SMTP_HOST"))
	if host == "" {
		return fmt.Errorf("smtp not configured")
	}
	port := strings.TrimSpace(os.Getenv("PROGIT_SMTP_PORT"))
	if port == "" {
		port = "587"
	}
	user := strings.TrimSpace(os.Getenv("PROGIT_SMTP_USER"))
	pass := os.Getenv("PROGIT_SMTP_PASS")
	from := strings.TrimSpace(os.Getenv("PROGIT_SMTP_FROM"))
	if from == "" {
		from = user
	}
	if from == "" {
		from = "noreply@progit.local"
	}

	if strings.ContainsAny(toEmail, "\r\n") {
		return fmt.Errorf("invalid email header characters")
	}
	addr, err := mail.ParseAddress(toEmail)
	if err != nil || addr.Address == "" {
		return fmt.Errorf("invalid recipient email")
	}
	cleanTo := addr.Address

	var authMethod smtp.Auth
	if user != "" {
		authMethod = smtp.PlainAuth("", user, pass, host)
	}

	subject := fmt.Sprintf("ProGit Merge OTP for %s PR #%d", repoFullName, prIndex)
	body := fmt.Sprintf("Your one-time verification code to merge %s Pull Request #%d is:\r\n\r\n%s\r\n\r\nThis code expires in 10 minutes.", repoFullName, prIndex, code)
	msg := []byte("From: " + from + "\r\nTo: " + cleanTo + "\r\nSubject: " + subject + "\r\n\r\n" + body + "\r\n")
	return smtp.SendMail(host+":"+port, authMethod, from, []string{cleanTo}, msg)
}

func sendOTPViaWebhook(channel, target, repoFullName string, prIndex int64, username, code string, expiresAt time.Time) error {
	webhookURL := strings.TrimSpace(os.Getenv("PROGIT_OTP_WEBHOOK_URL"))
	if webhookURL == "" {
		return fmt.Errorf("otp webhook not configured")
	}
	payload, _ := json.Marshal(map[string]any{
		"event":      "pr_merge_otp",
		"channel":    channel,
		"target":     target,
		"repo":       repoFullName,
		"pr_index":   prIndex,
		"username":   username,
		"code":       code,
		"expires_at": expiresAt.Format(time.RFC3339),
	})
	client := &http.Client{Timeout: 8 * time.Second}
	resp, err := client.Post(webhookURL, "application/json", bytes.NewReader(payload))
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	if resp.StatusCode >= 300 {
		return fmt.Errorf("otp webhook returned status %d", resp.StatusCode)
	}
	return nil
}

func (r *Router) handleRequestPullOTP(w http.ResponseWriter, req *http.Request) {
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
		jsonError(w, http.StatusNotFound, "Repository not found")
		return
	}

	issue, err := database.GetIssueByIndex(repo.ID, index)
	if err != nil || issue == nil || !issue.IsPull {
		jsonError(w, http.StatusNotFound, "Pull request not found")
		return
	}

	isRepoMember := database.CanUserAccessRepo(user, repo, true)
	isRequester := issue.PosterID == user.ID
	if !isRepoMember && !isRequester {
		jsonError(w, http.StatusForbidden, "Not authorized to merge this pull request")
		return
	}

	var body struct {
		Channel string `json:"channel"` // "email" | "mobile"
		Target  string `json:"target"`  // optional email or mobile number
	}
	_ = json.NewDecoder(req.Body).Decode(&body)

	channel := strings.ToLower(strings.TrimSpace(body.Channel))
	if channel != "mobile" {
		channel = "email"
	}
	target := strings.TrimSpace(body.Target)
	if target == "" && channel == "email" {
		target = user.Email
	}
	if channel == "mobile" && target == "" {
		jsonError(w, http.StatusBadRequest, "Mobile number is required when channel is mobile")
		return
	}
	if channel == "email" && target == "" {
		jsonError(w, http.StatusBadRequest, "No email address on account; provide an email target")
		return
	}

	code, expiresAt, err := database.CreatePullOTP(repo.ID, index, user.ID, channel, target)
	if err != nil {
		jsonError(w, http.StatusInternalServerError, "Failed to generate OTP")
		return
	}

	repoFullName := owner + "/" + repoName
	deliveryMode := "local_log"
	if channel == "email" && strings.TrimSpace(os.Getenv("PROGIT_SMTP_HOST")) != "" {
		if err := sendOTPViaSMTP(target, repoFullName, index, code); err == nil {
			deliveryMode = "smtp"
		} else {
			log.Printf("[PR OTP] SMTP send failed for %s PR #%d: %v", repoFullName, index, err)
		}
	}
	if deliveryMode == "local_log" && strings.TrimSpace(os.Getenv("PROGIT_OTP_WEBHOOK_URL")) != "" {
		if err := sendOTPViaWebhook(channel, target, repoFullName, index, user.Username, code, expiresAt); err == nil {
			deliveryMode = "webhook"
		} else {
			log.Printf("[PR OTP] Webhook send failed for %s PR #%d: %v", repoFullName, index, err)
		}
	}

	if deliveryMode == "local_log" {
		log.Printf("[PR OTP] %s PR #%d (%s -> %s) code: %s (expires %s)", repoFullName, index, channel, target, code, expiresAt.Format(time.RFC3339))
	}

	database.CreateActivity(user.ID, user.Username, &repo.ID, repoFullName, "pr_otp_request", fmt.Sprintf("PR #%d via %s (%s)", index, channel, maskOTPTarget(channel, target)))

	resp := map[string]any{
		"sent":          true,
		"channel":       channel,
		"masked_target": maskOTPTarget(channel, target),
		"delivery_mode": deliveryMode,
		"expires_at":    expiresAt,
	}
	if deliveryMode == "local_log" {
		resp["dev_otp"] = code
	}
	jsonResponse(w, http.StatusOK, resp)
}
