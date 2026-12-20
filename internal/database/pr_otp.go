package database

import (
	"crypto/rand"
	"crypto/subtle"
	"database/sql"
	"fmt"
	"math/big"
	"strings"
	"time"
)

// CreatePullOTP generates a 6-digit numeric OTP valid for 10 minutes, invalidating prior unused OTPs for this PR & user.
func CreatePullOTP(repoID, prIndex, userID int64, channel, target string) (string, time.Time, error) {
	if DB == nil {
		return "", time.Time{}, fmt.Errorf("database not initialized")
	}
	n, err := rand.Int(rand.Reader, big.NewInt(1000000))
	if err != nil {
		return "", time.Time{}, err
	}
	code := fmt.Sprintf("%06d", n.Int64())
	expiresAt := time.Now().UTC().Add(10 * time.Minute)

	// Mark previous unused OTPs for this user+PR as used so only the latest code is valid
	_, _ = DB.Exec(`UPDATE pr_otps SET used = 1 WHERE repo_id = ? AND pr_index = ? AND user_id = ? AND used = 0`, repoID, prIndex, userID)

	_, err = DB.Exec(`
		INSERT INTO pr_otps (repo_id, pr_index, user_id, code, channel, target, expires_at, used)
		VALUES (?, ?, ?, ?, ?, ?, ?, 0)
	`, repoID, prIndex, userID, code, channel, target, expiresAt)
	if err != nil {
		return "", time.Time{}, err
	}
	return code, expiresAt, nil
}

// VerifyAndConsumePullOTP checks a 6-digit OTP for the given repo, PR index, and user, marking it used if valid.
func VerifyAndConsumePullOTP(repoID, prIndex, userID int64, submittedCode string) (bool, error) {
	if DB == nil {
		return false, fmt.Errorf("database not initialized")
	}
	clean := strings.TrimSpace(submittedCode)
	if len(clean) != 6 {
		return false, nil
	}

	var id int64
	var storedCode string
	var expiresAt time.Time
	var attempts int
	err := DB.QueryRow(`
		SELECT id, code, expires_at, attempts
		FROM pr_otps
		WHERE repo_id = ? AND pr_index = ? AND user_id = ? AND used = 0
		ORDER BY id DESC
		LIMIT 1
	`, repoID, prIndex, userID).Scan(&id, &storedCode, &expiresAt, &attempts)
	if err == sql.ErrNoRows {
		return false, nil
	}
	if err != nil {
		return false, err
	}

	if time.Now().UTC().After(expiresAt) || attempts >= 5 {
		_, _ = DB.Exec(`UPDATE pr_otps SET used = 1 WHERE id = ?`, id)
		return false, nil
	}

	if subtle.ConstantTimeCompare([]byte(clean), []byte(storedCode)) != 1 {
		nextAttempts := attempts + 1
		if nextAttempts >= 5 {
			_, _ = DB.Exec(`UPDATE pr_otps SET attempts = ?, used = 1 WHERE id = ?`, nextAttempts, id)
		} else {
			_, _ = DB.Exec(`UPDATE pr_otps SET attempts = ? WHERE id = ?`, nextAttempts, id)
		}
		return false, nil
	}

	_, _ = DB.Exec(`UPDATE pr_otps SET used = 1 WHERE id = ?`, id)
	return true, nil
}
