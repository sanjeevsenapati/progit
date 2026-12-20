package database

import (
	"crypto/x509"
	"database/sql"
	"encoding/pem"
	"errors"
	"strings"
	"time"
)

// VaultItem represents an encrypted credential, API key, or TLS X.509 certificate.
type VaultItem struct {
	ID                  int64      `json:"id"`
	UserID              int64      `json:"user_id"`
	Kind                string     `json:"kind"` // "password", "api_key", "certificate"
	Name                string     `json:"name"`
	Username            string     `json:"username"`
	URL                 string     `json:"url"`
	Folder              string     `json:"folder"`
	EncryptedSecret     string     `json:"-"`
	EncryptedPrivateKey string     `json:"-"`
	HasSecret           bool       `json:"has_secret"`
	HasPrivateKey       bool       `json:"has_private_key"`
	CertPEM             string     `json:"cert_pem,omitempty"`
	CertSubject         string     `json:"cert_subject,omitempty"`
	CertIssuer          string     `json:"cert_issuer,omitempty"`
	CertSANs            string     `json:"cert_sans,omitempty"`
	CertNotBefore       *time.Time `json:"cert_not_before,omitempty"`
	CertNotAfter        *time.Time `json:"cert_not_after,omitempty"`
	CertStatus          string     `json:"cert_status,omitempty"` // "valid", "expiring_soon", "expired"
	DaysRemaining       int        `json:"days_remaining,omitempty"`
	Notes               string     `json:"notes"`
	CreatedAt           time.Time  `json:"created_at"`
	UpdatedAt           time.Time  `json:"updated_at"`
}

// CertMetadata holds parsed X.509 PEM fields.
type CertMetadata struct {
	Subject   string
	Issuer    string
	SANs      string
	NotBefore *time.Time
	NotAfter  *time.Time
}

// ParseX509PEM parses the first CERTIFICATE block from PEM text.
func ParseX509PEM(pemText string) (*CertMetadata, error) {
	rest := []byte(strings.TrimSpace(pemText))
	for len(rest) > 0 {
		var block *pem.Block
		block, rest = pem.Decode(rest)
		if block == nil {
			break
		}
		if block.Type != "CERTIFICATE" {
			continue
		}
		cert, err := x509.ParseCertificate(block.Bytes)
		if err != nil {
			return nil, err
		}
		subj := cert.Subject.CommonName
		if subj == "" {
			subj = cert.Subject.String()
		}
		iss := cert.Issuer.CommonName
		if iss == "" {
			iss = cert.Issuer.String()
		}
		var sans []string
		sans = append(sans, cert.DNSNames...)
		for _, ip := range cert.IPAddresses {
			sans = append(sans, ip.String())
		}
		nb := cert.NotBefore.UTC()
		na := cert.NotAfter.UTC()
		return &CertMetadata{
			Subject:   subj,
			Issuer:    iss,
			SANs:      strings.Join(sans, ", "),
			NotBefore: &nb,
			NotAfter:  &na,
		}, nil
	}
	return nil, errors.New("no valid X.509 CERTIFICATE block found in PEM")
}

func computeCertStatus(item *VaultItem) {
	if item.Kind != "certificate" || item.CertNotAfter == nil {
		return
	}
	now := time.Now().UTC()
	diff := item.CertNotAfter.Sub(now)
	days := int(diff.Hours() / 24)
	item.DaysRemaining = days
	if diff <= 0 {
		item.CertStatus = "expired"
	} else if days <= 30 {
		item.CertStatus = "expiring_soon"
	} else {
		item.CertStatus = "valid"
	}
}

func ListVaultItemsByUser(userID int64) ([]*VaultItem, error) {
	rows, err := DB.Query(`
		SELECT id, user_id, kind, name, username, url, folder,
		       encrypted_secret, encrypted_private_key,
		       cert_pem, cert_subject, cert_issuer, cert_sans,
		       cert_not_before, cert_not_after, notes, created_at, updated_at
		FROM vault_items
		WHERE user_id = ?
		ORDER BY updated_at DESC, id DESC
	`, userID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var list []*VaultItem
	for rows.Next() {
		v := &VaultItem{}
		var encSec, encPK string
		var nb, na sql.NullTime
		if err := rows.Scan(
			&v.ID, &v.UserID, &v.Kind, &v.Name, &v.Username, &v.URL, &v.Folder,
			&encSec, &encPK,
			&v.CertPEM, &v.CertSubject, &v.CertIssuer, &v.CertSANs,
			&nb, &na, &v.Notes, &v.CreatedAt, &v.UpdatedAt,
		); err != nil {
			return nil, err
		}
		v.HasSecret = encSec != ""
		v.HasPrivateKey = encPK != ""
		if nb.Valid {
			t := nb.Time.UTC()
			v.CertNotBefore = &t
		}
		if na.Valid {
			t := na.Time.UTC()
			v.CertNotAfter = &t
		}
		computeCertStatus(v)
		list = append(list, v)
	}
	if list == nil {
		list = []*VaultItem{}
	}
	return list, rows.Err()
}

func GetVaultItemByID(id, userID int64) (*VaultItem, error) {
	v := &VaultItem{}
	var nb, na sql.NullTime
	err := DB.QueryRow(`
		SELECT id, user_id, kind, name, username, url, folder,
		       encrypted_secret, encrypted_private_key,
		       cert_pem, cert_subject, cert_issuer, cert_sans,
		       cert_not_before, cert_not_after, notes, created_at, updated_at
		FROM vault_items
		WHERE id = ? AND user_id = ?
	`, id, userID).Scan(
		&v.ID, &v.UserID, &v.Kind, &v.Name, &v.Username, &v.URL, &v.Folder,
		&v.EncryptedSecret, &v.EncryptedPrivateKey,
		&v.CertPEM, &v.CertSubject, &v.CertIssuer, &v.CertSANs,
		&nb, &na, &v.Notes, &v.CreatedAt, &v.UpdatedAt,
	)
	if err == sql.ErrNoRows {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	v.HasSecret = v.EncryptedSecret != ""
	v.HasPrivateKey = v.EncryptedPrivateKey != ""
	if nb.Valid {
		t := nb.Time.UTC()
		v.CertNotBefore = &t
	}
	if na.Valid {
		t := na.Time.UTC()
		v.CertNotAfter = &t
	}
	computeCertStatus(v)
	return v, nil
}

func CreateVaultItem(v *VaultItem, plainSecret, plainPrivateKey string) error {
	if strings.TrimSpace(v.Folder) == "" {
		v.Folder = "General"
	}
	if strings.TrimSpace(v.Kind) == "" {
		v.Kind = "password"
	}

	var err error
	if plainSecret != "" {
		v.EncryptedSecret, err = encryptSecretValue(plainSecret)
		if err != nil {
			return err
		}
		v.HasSecret = true
	}
	if plainPrivateKey != "" {
		v.EncryptedPrivateKey, err = encryptSecretValue(plainPrivateKey)
		if err != nil {
			return err
		}
		v.HasPrivateKey = true
	}

	if v.Kind == "certificate" && strings.TrimSpace(v.CertPEM) != "" {
		meta, err := ParseX509PEM(v.CertPEM)
		if err != nil {
			return err
		}
		v.CertSubject = meta.Subject
		v.CertIssuer = meta.Issuer
		v.CertSANs = meta.SANs
		v.CertNotBefore = meta.NotBefore
		v.CertNotAfter = meta.NotAfter
		computeCertStatus(v)
	}

	now := time.Now().UTC()
	v.CreatedAt = now
	v.UpdatedAt = now
	res, err := DB.Exec(`
		INSERT INTO vault_items (
			user_id, kind, name, username, url, folder,
			encrypted_secret, encrypted_private_key,
			cert_pem, cert_subject, cert_issuer, cert_sans,
			cert_not_before, cert_not_after, notes, created_at, updated_at
		) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
	`,
		v.UserID, v.Kind, v.Name, v.Username, v.URL, v.Folder,
		v.EncryptedSecret, v.EncryptedPrivateKey,
		v.CertPEM, v.CertSubject, v.CertIssuer, v.CertSANs,
		v.CertNotBefore, v.CertNotAfter, v.Notes, v.CreatedAt, v.UpdatedAt,
	)
	if err != nil {
		return err
	}
	id, err := res.LastInsertId()
	if err == nil {
		v.ID = id
	}
	return nil
}

func RevealVaultItemSecrets(v *VaultItem) (secret string, privateKey string, err error) {
	if v.EncryptedSecret != "" {
		secret, err = decryptSecretValue(v.EncryptedSecret)
		if err != nil {
			return "", "", err
		}
	}
	if v.EncryptedPrivateKey != "" {
		privateKey, err = decryptSecretValue(v.EncryptedPrivateKey)
		if err != nil {
			return "", "", err
		}
	}
	return secret, privateKey, nil
}

func DeleteVaultItem(id, userID int64) error {
	_, err := DB.Exec(`DELETE FROM vault_items WHERE id = ? AND user_id = ?`, id, userID)
	return err
}
