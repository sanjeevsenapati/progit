package database

import (
	"context"
	"crypto/aes"
	"crypto/cipher"
	"crypto/rand"
	"crypto/sha256"
	"database/sql"
	"encoding/base64"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"time"

	_ "modernc.org/sqlite"
	"progit.io/progit/internal/config"
)

var (
	DB   *sql.DB
	dbMu sync.RWMutex
)

// Init opens SQLite in WAL mode and runs migrations.
func Init(cfg *config.Config) error {
	dbMu.Lock()
	defer dbMu.Unlock()

	if err := os.MkdirAll(filepath.Dir(cfg.Database.Path), 0755); err != nil {
		return fmt.Errorf("create database dir: %w", err)
	}

	dsn := fmt.Sprintf("%s?_pragma=busy_timeout(%d)&_pragma=journal_mode(WAL)&_pragma=synchronous(NORMAL)&_pragma=foreign_keys(ON)&_pragma=mmap_size(268435456)&_pragma=cache_size(-64000)&_pragma=temp_store(MEMORY)",
		cfg.Database.Path, cfg.Database.BusyTimeout)

	db, err := sql.Open("sqlite", dsn)
	if err != nil {
		return fmt.Errorf("open sqlite database: %w", err)
	}

	db.SetMaxOpenConns(cfg.Database.MaxOpenConns)
	db.SetMaxIdleConns(cfg.Database.MaxIdleConns)
	db.SetConnMaxLifetime(10 * time.Minute)

	if err := db.Ping(); err != nil {
		return fmt.Errorf("ping sqlite database: %w", err)
	}

	// Performance Pragmas: Ensure memory-mapped I/O, cache size, and temp storage are applied
	perfPragmas := []string{
		"PRAGMA journal_mode = WAL;",
		"PRAGMA synchronous = NORMAL;",
		"PRAGMA mmap_size = 268435456;", // 256MB direct memory-mapping bypasses userspace buffer copying
		"PRAGMA cache_size = -64000;",   // 64MB dedicated B-Tree page cache
		"PRAGMA temp_store = MEMORY;",   // In-memory temp tables and sorting
		"PRAGMA wal_autocheckpoint = 1000;",
	}
	for _, p := range perfPragmas {
		_, _ = db.Exec(p)
	}

	DB = db

	if err := runMigrations(db); err != nil {
		return fmt.Errorf("run sqlite migrations: %w", err)
	}

	return nil
}

// Ping checks if SQLite database is responsive.
func Ping() error {
	if DB == nil {
		return fmt.Errorf("database not initialized")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
	defer cancel()
	return DB.PingContext(ctx)
}

// OptimizeDatabase runs PRAGMA optimize to refresh query planner statistics and checkpoints WAL.
func OptimizeDatabase() error {
	dbMu.RLock()
	db := DB
	dbMu.RUnlock()
	if db == nil {
		return fmt.Errorf("database not initialized")
	}

	if _, err := db.Exec("PRAGMA optimize;"); err != nil {
		return fmt.Errorf("pragma optimize: %w", err)
	}
	if _, err := db.Exec("PRAGMA wal_checkpoint(PASSIVE);"); err != nil {
		return fmt.Errorf("wal checkpoint passive: %w", err)
	}
	return nil
}

// CheckpointWAL truncates the WAL file, flushing all committed transactions to the main DB.
func CheckpointWAL() error {
	dbMu.RLock()
	db := DB
	dbMu.RUnlock()
	if db == nil {
		return fmt.Errorf("database not initialized")
	}

	if _, err := db.Exec("PRAGMA wal_checkpoint(TRUNCATE);"); err != nil {
		return fmt.Errorf("wal checkpoint truncate: %w", err)
	}
	return nil
}

// CreateHotBackup safely produces a consistent, atomic point-in-time snapshot of the database
// into destPath without locking or interrupting concurrent readers or writers using VACUUM INTO.
func CreateHotBackup(destPath string) error {
	dbMu.RLock()
	db := DB
	dbMu.RUnlock()
	if db == nil {
		return fmt.Errorf("database not initialized")
	}

	if err := os.MkdirAll(filepath.Dir(destPath), 0755); err != nil {
		return fmt.Errorf("create backup parent dir: %w", err)
	}
	_ = os.Remove(destPath) // VACUUM INTO fails if destination file already exists

	// Escape single quotes in destPath for SQLite safety
	escapedPath := strings.ReplaceAll(destPath, "'", "''")
	query := fmt.Sprintf("VACUUM INTO '%s';", escapedPath)
	if _, err := db.Exec(query); err != nil {
		return fmt.Errorf("vacuum into backup: %w", err)
	}
	return nil
}

// CheckIntegrity runs SQLite PRAGMA integrity_check and returns status.
func CheckIntegrity() (string, error) {
	dbMu.RLock()
	db := DB
	dbMu.RUnlock()
	if db == nil {
		return "", fmt.Errorf("database not initialized")
	}

	var result string
	err := db.QueryRow("PRAGMA integrity_check;").Scan(&result)
	if err != nil {
		return "", fmt.Errorf("integrity check failed: %w", err)
	}
	return result, nil
}

func runMigrations(db *sql.DB) error {
	schema := `
	CREATE TABLE IF NOT EXISTS users (
		id INTEGER PRIMARY KEY AUTOINCREMENT,
		username TEXT NOT NULL UNIQUE COLLATE NOCASE,
		email TEXT NOT NULL UNIQUE COLLATE NOCASE,
		password_hash TEXT NOT NULL,
		full_name TEXT NOT NULL DEFAULT '',
		avatar_url TEXT NOT NULL DEFAULT '',
		is_admin BOOLEAN NOT NULL DEFAULT 0,
		is_active BOOLEAN NOT NULL DEFAULT 1,
		can_download BOOLEAN NOT NULL DEFAULT 1,
		location TEXT NOT NULL DEFAULT '',
		website TEXT NOT NULL DEFAULT '',
		bio TEXT NOT NULL DEFAULT '',
		max_repo_creation INTEGER NOT NULL DEFAULT -1,
		max_org_creation INTEGER NOT NULL DEFAULT -1,
		created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
		updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
	);

	CREATE INDEX IF NOT EXISTS idx_users_username ON users(username);
	CREATE INDEX IF NOT EXISTS idx_users_email ON users(email);

	CREATE TABLE IF NOT EXISTS access_tokens (
		id INTEGER PRIMARY KEY AUTOINCREMENT,
		user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
		name TEXT NOT NULL,
		token_hash TEXT NOT NULL UNIQUE,
		token_prefix TEXT NOT NULL,
		scopes TEXT NOT NULL DEFAULT 'repo,user',
		created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
		last_used_at DATETIME
	);

	CREATE INDEX IF NOT EXISTS idx_access_tokens_hash ON access_tokens(token_hash);

	CREATE TABLE IF NOT EXISTS ssh_keys (
		id INTEGER PRIMARY KEY AUTOINCREMENT,
		user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
		title TEXT NOT NULL,
		fingerprint TEXT NOT NULL UNIQUE,
		public_key TEXT NOT NULL,
		created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
	);

	CREATE INDEX IF NOT EXISTS idx_ssh_keys_fingerprint ON ssh_keys(fingerprint);

	CREATE TABLE IF NOT EXISTS repositories (
		id INTEGER PRIMARY KEY AUTOINCREMENT,
		owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
		name TEXT NOT NULL COLLATE NOCASE,
		description TEXT NOT NULL DEFAULT '',
		is_private BOOLEAN NOT NULL DEFAULT 0,
		is_fork BOOLEAN NOT NULL DEFAULT 0,
		fork_parent_id INTEGER REFERENCES repositories(id) ON DELETE SET NULL,
		default_branch TEXT NOT NULL DEFAULT 'main',
		num_stars INTEGER NOT NULL DEFAULT 0,
		num_forks INTEGER NOT NULL DEFAULT 0,
		num_watches INTEGER NOT NULL DEFAULT 0,
		num_issues INTEGER NOT NULL DEFAULT 0,
		num_pulls INTEGER NOT NULL DEFAULT 0,
		size_bytes INTEGER NOT NULL DEFAULT 0,
		is_archived BOOLEAN NOT NULL DEFAULT 0,
		enable_wiki BOOLEAN NOT NULL DEFAULT 1,
		enable_pages BOOLEAN NOT NULL DEFAULT 1,
		enable_packages BOOLEAN NOT NULL DEFAULT 1,
		enable_projects BOOLEAN NOT NULL DEFAULT 1,
		enable_actions BOOLEAN NOT NULL DEFAULT 1,
		pages_branch TEXT NOT NULL DEFAULT 'main',
		pages_folder TEXT NOT NULL DEFAULT '/',
		allow_download_and_pulls BOOLEAN NOT NULL DEFAULT 1,
		secret_scan_enabled BOOLEAN NOT NULL DEFAULT 1,
		secret_scan_severity TEXT NOT NULL DEFAULT 'medium',
		secret_scan_block BOOLEAN NOT NULL DEFAULT 1,
		repo_type TEXT NOT NULL DEFAULT 'development',
		created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
		updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
		UNIQUE(owner_id, name)
	);

	CREATE INDEX IF NOT EXISTS idx_repos_owner_name ON repositories(owner_id, name);

	CREATE TABLE IF NOT EXISTS stars (
		user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
		repo_id INTEGER NOT NULL REFERENCES repositories(id) ON DELETE CASCADE,
		created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
		PRIMARY KEY(user_id, repo_id)
	);

	CREATE TABLE IF NOT EXISTS watches (
		user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
		repo_id INTEGER NOT NULL REFERENCES repositories(id) ON DELETE CASCADE,
		created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
		PRIMARY KEY(user_id, repo_id)
	);

	CREATE TABLE IF NOT EXISTS follows (
		follower_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
		following_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
		created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
		PRIMARY KEY(follower_id, following_id)
	);
	CREATE INDEX IF NOT EXISTS idx_follows_follower ON follows(follower_id);
	CREATE INDEX IF NOT EXISTS idx_follows_following ON follows(following_id);

	CREATE TABLE IF NOT EXISTS collaborators (
		repo_id INTEGER NOT NULL REFERENCES repositories(id) ON DELETE CASCADE,
		user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
		mode TEXT NOT NULL DEFAULT 'write',
		created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
		PRIMARY KEY(repo_id, user_id)
	);

	CREATE TABLE IF NOT EXISTS issues (
		id INTEGER PRIMARY KEY AUTOINCREMENT,
		repo_id INTEGER NOT NULL REFERENCES repositories(id) ON DELETE CASCADE,
		index_number INTEGER NOT NULL,
		poster_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
		assignee_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
		title TEXT NOT NULL,
		content TEXT NOT NULL DEFAULT '',
		is_pull BOOLEAN NOT NULL DEFAULT 0,
		is_closed BOOLEAN NOT NULL DEFAULT 0,
		closed_at DATETIME,
		created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
		updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
		UNIQUE(repo_id, index_number)
	);

	CREATE INDEX IF NOT EXISTS idx_issues_repo_index ON issues(repo_id, index_number);

	CREATE TABLE IF NOT EXISTS pull_requests (
		id INTEGER PRIMARY KEY AUTOINCREMENT,
		issue_id INTEGER NOT NULL UNIQUE REFERENCES issues(id) ON DELETE CASCADE,
		head_repo_id INTEGER NOT NULL REFERENCES repositories(id) ON DELETE CASCADE,
		base_repo_id INTEGER NOT NULL REFERENCES repositories(id) ON DELETE CASCADE,
		head_branch TEXT NOT NULL,
		base_branch TEXT NOT NULL,
		merge_base TEXT NOT NULL DEFAULT '',
		is_merged BOOLEAN NOT NULL DEFAULT 0,
		merged_at DATETIME,
		merged_by_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
		merge_commit_sha TEXT NOT NULL DEFAULT ''
	);

	CREATE TABLE IF NOT EXISTS comments (
		id INTEGER PRIMARY KEY AUTOINCREMENT,
		issue_id INTEGER NOT NULL REFERENCES issues(id) ON DELETE CASCADE,
		poster_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
		type TEXT NOT NULL DEFAULT 'comment',
		content TEXT NOT NULL DEFAULT '',
		created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
		updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
	);

	CREATE INDEX IF NOT EXISTS idx_comments_issue ON comments(issue_id);

	CREATE TABLE IF NOT EXISTS pull_reviews (
		id INTEGER PRIMARY KEY AUTOINCREMENT,
		issue_id INTEGER NOT NULL REFERENCES issues(id) ON DELETE CASCADE,
		pull_id INTEGER NOT NULL REFERENCES pull_requests(id) ON DELETE CASCADE,
		reviewer_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
		state TEXT NOT NULL,
		content TEXT NOT NULL DEFAULT '',
		created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
		updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
	);

	CREATE INDEX IF NOT EXISTS idx_pull_reviews_issue ON pull_reviews(issue_id);
	CREATE INDEX IF NOT EXISTS idx_pull_reviews_pull ON pull_reviews(pull_id);

	CREATE TABLE IF NOT EXISTS pull_review_comments (
		id INTEGER PRIMARY KEY AUTOINCREMENT,
		review_id INTEGER REFERENCES pull_reviews(id) ON DELETE CASCADE,
		issue_id INTEGER NOT NULL REFERENCES issues(id) ON DELETE CASCADE,
		user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
		file_path TEXT NOT NULL,
		line_number INTEGER NOT NULL DEFAULT 1,
		diff_hunk TEXT NOT NULL DEFAULT '',
		content TEXT NOT NULL,
		created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
		updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
	);

	CREATE INDEX IF NOT EXISTS idx_pull_review_comments_issue ON pull_review_comments(issue_id);

	CREATE TABLE IF NOT EXISTS activities (
		id INTEGER PRIMARY KEY AUTOINCREMENT,
		user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
		repo_id INTEGER REFERENCES repositories(id) ON DELETE CASCADE,
		op_type TEXT NOT NULL,
		content TEXT NOT NULL DEFAULT '',
		created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
	);

	CREATE INDEX IF NOT EXISTS idx_activities_user ON activities(user_id, created_at DESC);

	CREATE TABLE IF NOT EXISTS webhooks (
		id INTEGER PRIMARY KEY AUTOINCREMENT,
		repo_id INTEGER NOT NULL REFERENCES repositories(id) ON DELETE CASCADE,
		url TEXT NOT NULL,
		secret TEXT NOT NULL DEFAULT '',
		content_type TEXT NOT NULL DEFAULT 'json',
		events TEXT NOT NULL DEFAULT 'push,issue,pull_request',
		is_active BOOLEAN NOT NULL DEFAULT 1,
		created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
	);

	CREATE TABLE IF NOT EXISTS webhook_deliveries (
		id INTEGER PRIMARY KEY AUTOINCREMENT,
		webhook_id INTEGER NOT NULL REFERENCES webhooks(id) ON DELETE CASCADE,
		event TEXT NOT NULL,
		payload TEXT NOT NULL,
		status_code INTEGER NOT NULL,
		response_body TEXT NOT NULL,
		duration_ms INTEGER NOT NULL,
		delivered_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
	);

	CREATE TABLE IF NOT EXISTS organizations (
		id INTEGER PRIMARY KEY AUTOINCREMENT,
		name TEXT NOT NULL UNIQUE COLLATE NOCASE,
		full_name TEXT NOT NULL DEFAULT '',
		description TEXT NOT NULL DEFAULT '',
		avatar_url TEXT NOT NULL DEFAULT '',
		location TEXT NOT NULL DEFAULT '',
		website TEXT NOT NULL DEFAULT '',
		max_repo_creation INTEGER NOT NULL DEFAULT -1,
		created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
		updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
	);

	CREATE TABLE IF NOT EXISTS org_members (
		org_id INTEGER NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
		user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
		role TEXT NOT NULL DEFAULT 'member',
		created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
		PRIMARY KEY(org_id, user_id)
	);

	CREATE TABLE IF NOT EXISTS teams (
		id INTEGER PRIMARY KEY AUTOINCREMENT,
		org_id INTEGER NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
		name TEXT NOT NULL,
		description TEXT NOT NULL DEFAULT '',
		permission TEXT NOT NULL DEFAULT 'write',
		created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
		UNIQUE(org_id, name)
	);

	CREATE TABLE IF NOT EXISTS team_members (
		team_id INTEGER NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
		user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
		created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
		PRIMARY KEY(team_id, user_id)
	);

	CREATE TABLE IF NOT EXISTS team_repos (
		team_id INTEGER NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
		repo_id INTEGER NOT NULL REFERENCES repositories(id) ON DELETE CASCADE,
		created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
		PRIMARY KEY(team_id, repo_id)
	);

	CREATE TABLE IF NOT EXISTS projects (
		id INTEGER PRIMARY KEY AUTOINCREMENT,
		repo_id INTEGER NOT NULL REFERENCES repositories(id) ON DELETE CASCADE,
		title TEXT NOT NULL,
		description TEXT NOT NULL DEFAULT '',
		is_closed BOOLEAN NOT NULL DEFAULT 0,
		creator_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
		created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
		updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
	);
	CREATE INDEX IF NOT EXISTS idx_projects_repo ON projects(repo_id);

	CREATE TABLE IF NOT EXISTS project_columns (
		id INTEGER PRIMARY KEY AUTOINCREMENT,
		project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
		title TEXT NOT NULL,
		order_num INTEGER NOT NULL DEFAULT 0,
		created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
	);
	CREATE INDEX IF NOT EXISTS idx_project_columns ON project_columns(project_id, order_num);

	CREATE TABLE IF NOT EXISTS project_cards (
		id INTEGER PRIMARY KEY AUTOINCREMENT,
		column_id INTEGER NOT NULL REFERENCES project_columns(id) ON DELETE CASCADE,
		project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
		issue_id INTEGER REFERENCES issues(id) ON DELETE SET NULL,
		content TEXT NOT NULL DEFAULT '',
		order_num INTEGER NOT NULL DEFAULT 0,
		creator_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
		created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
		updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
	);
	CREATE INDEX IF NOT EXISTS idx_project_cards ON project_cards(column_id, order_num);

	CREATE TABLE IF NOT EXISTS messages (
		id INTEGER PRIMARY KEY AUTOINCREMENT,
		sender_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
		recipient_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
		subject TEXT NOT NULL DEFAULT '',
		content TEXT NOT NULL,
		status TEXT NOT NULL DEFAULT 'pending',
		invite_type TEXT NOT NULL DEFAULT '',
		invite_target_id INTEGER NOT NULL DEFAULT 0,
		invite_role TEXT NOT NULL DEFAULT '',
		is_read BOOLEAN NOT NULL DEFAULT 0,
		read_at DATETIME,
		created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
	);
	CREATE INDEX IF NOT EXISTS idx_messages_recipient ON messages(recipient_id, is_read, created_at DESC);
	CREATE INDEX IF NOT EXISTS idx_messages_sender ON messages(sender_id, created_at DESC);

	CREATE TABLE IF NOT EXISTS sessions (
		token TEXT PRIMARY KEY,
		user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
		username TEXT NOT NULL,
		created_at DATETIME NOT NULL,
		expires_at DATETIME NOT NULL
	);
	CREATE INDEX IF NOT EXISTS idx_sessions_expires ON sessions(expires_at);

	CREATE TABLE IF NOT EXISTS branch_protections (
		id INTEGER PRIMARY KEY AUTOINCREMENT,
		repo_id INTEGER NOT NULL REFERENCES repositories(id) ON DELETE CASCADE,
		branch_name TEXT NOT NULL,
		require_pr BOOLEAN NOT NULL DEFAULT 1,
		required_approvals INTEGER NOT NULL DEFAULT 1,
		prevent_force_push BOOLEAN NOT NULL DEFAULT 1,
		secret_scan_mode TEXT NOT NULL DEFAULT 'inherit',
		created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
		UNIQUE(repo_id, branch_name)
	);
	CREATE INDEX IF NOT EXISTS idx_branch_protections_repo ON branch_protections(repo_id);

	CREATE TABLE IF NOT EXISTS releases (
		id INTEGER PRIMARY KEY AUTOINCREMENT,
		repo_id INTEGER NOT NULL REFERENCES repositories(id) ON DELETE CASCADE,
		publisher_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
		tag_name TEXT NOT NULL,
		title TEXT NOT NULL,
		note TEXT NOT NULL DEFAULT '',
		is_draft BOOLEAN NOT NULL DEFAULT 0,
		is_prerelease BOOLEAN NOT NULL DEFAULT 0,
		created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
		published_at DATETIME,
		UNIQUE(repo_id, tag_name)
	);
	CREATE INDEX IF NOT EXISTS idx_releases_repo ON releases(repo_id, created_at DESC);

	CREATE TABLE IF NOT EXISTS release_assets (
		id INTEGER PRIMARY KEY AUTOINCREMENT,
		release_id INTEGER NOT NULL REFERENCES releases(id) ON DELETE CASCADE,
		name TEXT NOT NULL,
		size_bytes INTEGER NOT NULL DEFAULT 0,
		download_count INTEGER NOT NULL DEFAULT 0,
		file_path TEXT NOT NULL,
		content_type TEXT NOT NULL DEFAULT 'application/octet-stream',
		created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
	);
	CREATE INDEX IF NOT EXISTS idx_release_assets_release ON release_assets(release_id);

	CREATE TABLE IF NOT EXISTS repo_secrets (
		id INTEGER PRIMARY KEY AUTOINCREMENT,
		repo_id INTEGER NOT NULL REFERENCES repositories(id) ON DELETE CASCADE,
		name TEXT NOT NULL,
		encrypted_value TEXT NOT NULL,
		created_by TEXT NOT NULL DEFAULT '',
		created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
		updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
		UNIQUE(repo_id, name)
	);
	CREATE INDEX IF NOT EXISTS idx_repo_secrets_repo ON repo_secrets(repo_id, name);

	CREATE TABLE IF NOT EXISTS workflow_runs (
		id INTEGER PRIMARY KEY AUTOINCREMENT,
		repo_id INTEGER NOT NULL REFERENCES repositories(id) ON DELETE CASCADE,
		run_number INTEGER NOT NULL DEFAULT 1,
		workflow_name TEXT NOT NULL,
		workflow_path TEXT NOT NULL,
		event TEXT NOT NULL,
		status TEXT NOT NULL DEFAULT 'queued',
		conclusion TEXT NOT NULL DEFAULT '',
		branch TEXT NOT NULL DEFAULT '',
		head_sha TEXT NOT NULL DEFAULT '',
		commit_message TEXT NOT NULL DEFAULT '',
		actor TEXT NOT NULL DEFAULT '',
		pr_index INTEGER NOT NULL DEFAULT 0,
		started_at DATETIME,
		completed_at DATETIME,
		created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
	);
	CREATE INDEX IF NOT EXISTS idx_workflow_runs_repo ON workflow_runs(repo_id, id DESC);
	CREATE INDEX IF NOT EXISTS idx_workflow_runs_sha ON workflow_runs(repo_id, head_sha);

	CREATE TABLE IF NOT EXISTS workflow_jobs (
		id INTEGER PRIMARY KEY AUTOINCREMENT,
		run_id INTEGER NOT NULL REFERENCES workflow_runs(id) ON DELETE CASCADE,
		repo_id INTEGER NOT NULL REFERENCES repositories(id) ON DELETE CASCADE,
		job_key TEXT NOT NULL,
		job_name TEXT NOT NULL,
		status TEXT NOT NULL DEFAULT 'queued',
		conclusion TEXT NOT NULL DEFAULT '',
		runner_name TEXT NOT NULL DEFAULT 'progit-local',
		started_at DATETIME,
		completed_at DATETIME
	);
	CREATE INDEX IF NOT EXISTS idx_workflow_jobs_run ON workflow_jobs(run_id, id ASC);

	CREATE TABLE IF NOT EXISTS workflow_steps (
		id INTEGER PRIMARY KEY AUTOINCREMENT,
		job_id INTEGER NOT NULL REFERENCES workflow_jobs(id) ON DELETE CASCADE,
		run_id INTEGER NOT NULL REFERENCES workflow_runs(id) ON DELETE CASCADE,
		step_order INTEGER NOT NULL DEFAULT 1,
		name TEXT NOT NULL,
		status TEXT NOT NULL DEFAULT 'queued',
		conclusion TEXT NOT NULL DEFAULT '',
		command TEXT NOT NULL DEFAULT '',
		log_output TEXT NOT NULL DEFAULT '',
		started_at DATETIME,
		completed_at DATETIME
	);
	CREATE INDEX IF NOT EXISTS idx_workflow_steps_job ON workflow_steps(job_id, step_order ASC);

	CREATE TABLE IF NOT EXISTS workflow_artifacts (
		id INTEGER PRIMARY KEY AUTOINCREMENT,
		run_id INTEGER NOT NULL REFERENCES workflow_runs(id) ON DELETE CASCADE,
		repo_id INTEGER NOT NULL REFERENCES repositories(id) ON DELETE CASCADE,
		name TEXT NOT NULL,
		file_path TEXT NOT NULL,
		size_bytes INTEGER NOT NULL DEFAULT 0,
		created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
	);
	CREATE INDEX IF NOT EXISTS idx_workflow_artifacts_run ON workflow_artifacts(run_id, id ASC);

	CREATE TABLE IF NOT EXISTS container_repositories (
		id INTEGER PRIMARY KEY AUTOINCREMENT,
		owner_name TEXT NOT NULL COLLATE NOCASE,
		owner_id INTEGER NOT NULL DEFAULT 0,
		repo_id INTEGER NOT NULL DEFAULT 0,
		name TEXT NOT NULL COLLATE NOCASE,
		visibility TEXT NOT NULL DEFAULT 'private',
		pull_count INTEGER NOT NULL DEFAULT 0,
		created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
		updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
		UNIQUE(owner_name, name)
	);
	CREATE INDEX IF NOT EXISTS idx_container_repos_owner ON container_repositories(owner_name, updated_at DESC);
	CREATE INDEX IF NOT EXISTS idx_container_repos_repo ON container_repositories(repo_id);

	CREATE TABLE IF NOT EXISTS container_manifests (
		id INTEGER PRIMARY KEY AUTOINCREMENT,
		container_repo_id INTEGER NOT NULL REFERENCES container_repositories(id) ON DELETE CASCADE,
		digest TEXT NOT NULL,
		media_type TEXT NOT NULL DEFAULT '',
		schema_version INTEGER NOT NULL DEFAULT 2,
		config_digest TEXT NOT NULL DEFAULT '',
		total_size_bytes INTEGER NOT NULL DEFAULT 0,
		architecture TEXT NOT NULL DEFAULT '',
		os TEXT NOT NULL DEFAULT '',
		is_index BOOLEAN NOT NULL DEFAULT 0,
		raw_json TEXT NOT NULL,
		pushed_by TEXT NOT NULL DEFAULT '',
		commit_sha TEXT NOT NULL DEFAULT '',
		workflow_run_id INTEGER NOT NULL DEFAULT 0,
		created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
		UNIQUE(container_repo_id, digest)
	);
	CREATE INDEX IF NOT EXISTS idx_container_manifests_repo ON container_manifests(container_repo_id, created_at DESC);

	CREATE TABLE IF NOT EXISTS container_tags (
		id INTEGER PRIMARY KEY AUTOINCREMENT,
		container_repo_id INTEGER NOT NULL REFERENCES container_repositories(id) ON DELETE CASCADE,
		tag TEXT NOT NULL,
		digest TEXT NOT NULL,
		manifest_id INTEGER NOT NULL REFERENCES container_manifests(id) ON DELETE CASCADE,
		pushed_by TEXT NOT NULL DEFAULT '',
		updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
		UNIQUE(container_repo_id, tag)
	);
	CREATE INDEX IF NOT EXISTS idx_container_tags_repo ON container_tags(container_repo_id, updated_at DESC);

	CREATE TABLE IF NOT EXISTS container_manifest_refs (
		id INTEGER PRIMARY KEY AUTOINCREMENT,
		container_repo_id INTEGER NOT NULL REFERENCES container_repositories(id) ON DELETE CASCADE,
		manifest_id INTEGER NOT NULL REFERENCES container_manifests(id) ON DELETE CASCADE,
		blob_digest TEXT NOT NULL,
		blob_size INTEGER NOT NULL DEFAULT 0,
		UNIQUE(manifest_id, blob_digest)
	);
	CREATE INDEX IF NOT EXISTS idx_container_refs_digest ON container_manifest_refs(blob_digest);

	CREATE TABLE IF NOT EXISTS container_retention_policies (
		id INTEGER PRIMARY KEY AUTOINCREMENT,
		owner_name TEXT NOT NULL UNIQUE COLLATE NOCASE,
		keep_last_tags INTEGER NOT NULL DEFAULT 20,
		expire_untagged_days INTEGER NOT NULL DEFAULT 7,
		updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
	);
	CREATE TABLE IF NOT EXISTS packages (
		id INTEGER PRIMARY KEY AUTOINCREMENT,
		owner_name TEXT NOT NULL COLLATE NOCASE,
		pkg_type TEXT NOT NULL,
		name TEXT NOT NULL COLLATE NOCASE,
		full_name TEXT NOT NULL UNIQUE COLLATE NOCASE,
		visibility TEXT NOT NULL DEFAULT 'private',
		linked_repo_id INTEGER NOT NULL DEFAULT 0,
		description TEXT NOT NULL DEFAULT '',
		download_count INTEGER NOT NULL DEFAULT 0,
		created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
		updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
	);
	CREATE INDEX IF NOT EXISTS idx_packages_owner_type ON packages(owner_name, pkg_type);
	CREATE INDEX IF NOT EXISTS idx_packages_linked_repo ON packages(linked_repo_id);
	CREATE TABLE IF NOT EXISTS package_versions (
		id INTEGER PRIMARY KEY AUTOINCREMENT,
		package_id INTEGER NOT NULL REFERENCES packages(id) ON DELETE CASCADE,
		version TEXT NOT NULL,
		metadata_json TEXT NOT NULL DEFAULT '{}',
		total_size_bytes INTEGER NOT NULL DEFAULT 0,
		download_count INTEGER NOT NULL DEFAULT 0,
		commit_sha TEXT NOT NULL DEFAULT '',
		workflow_run_id INTEGER NOT NULL DEFAULT 0,
		publisher_id INTEGER NOT NULL DEFAULT 0,
		created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
		updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
		UNIQUE(package_id, version)
	);
	CREATE INDEX IF NOT EXISTS idx_package_versions_pkg ON package_versions(package_id, updated_at DESC);
	CREATE TABLE IF NOT EXISTS package_files (
		id INTEGER PRIMARY KEY AUTOINCREMENT,
		version_id INTEGER NOT NULL REFERENCES package_versions(id) ON DELETE CASCADE,
		filename TEXT NOT NULL,
		blob_digest TEXT NOT NULL,
		sha1 TEXT NOT NULL DEFAULT '',
		md5 TEXT NOT NULL DEFAULT '',
		content_type TEXT NOT NULL DEFAULT 'application/octet-stream',
		size_bytes INTEGER NOT NULL DEFAULT 0,
		download_count INTEGER NOT NULL DEFAULT 0,
		created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
		UNIQUE(version_id, filename)
	);
	CREATE INDEX IF NOT EXISTS idx_package_files_version ON package_files(version_id);
	CREATE INDEX IF NOT EXISTS idx_package_files_digest ON package_files(blob_digest);

	CREATE TABLE IF NOT EXISTS forms (
		id INTEGER PRIMARY KEY AUTOINCREMENT,
		owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
		repo_id INTEGER REFERENCES repositories(id) ON DELETE SET NULL,
		repo_name TEXT NOT NULL DEFAULT 'progit-forms',
		slug TEXT NOT NULL,
		title TEXT NOT NULL,
		description TEXT NOT NULL DEFAULT '',
		fields_json TEXT NOT NULL DEFAULT '[]',
		design_json TEXT NOT NULL DEFAULT '{}',
		is_open BOOLEAN NOT NULL DEFAULT 1,
		require_auth BOOLEAN NOT NULL DEFAULT 0,
		one_per_user BOOLEAN NOT NULL DEFAULT 0,
		confirm_message TEXT NOT NULL DEFAULT 'Thank you! Your response has been recorded.',
		num_submissions INTEGER NOT NULL DEFAULT 0,
		created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
		updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
		UNIQUE(owner_id, slug)
	);
	CREATE INDEX IF NOT EXISTS idx_forms_owner ON forms(owner_id);

	CREATE TABLE IF NOT EXISTS form_submissions (
		id INTEGER PRIMARY KEY AUTOINCREMENT,
		form_id INTEGER NOT NULL REFERENCES forms(id) ON DELETE CASCADE,
		submitter_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
		submitter_username TEXT NOT NULL DEFAULT '',
		answers_json TEXT NOT NULL DEFAULT '{}',
		created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
	);
	CREATE INDEX IF NOT EXISTS idx_form_submissions_form ON form_submissions(form_id, created_at DESC);

	CREATE TABLE IF NOT EXISTS studio_items (
		id INTEGER PRIMARY KEY AUTOINCREMENT,
		owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
		repo_id INTEGER NOT NULL DEFAULT 0,
		repo_name TEXT NOT NULL DEFAULT 'progit-docs',
		slug TEXT NOT NULL,
		kind TEXT NOT NULL DEFAULT 'doc',
		title TEXT NOT NULL,
		summary TEXT NOT NULL DEFAULT '',
		folder TEXT NOT NULL DEFAULT 'General',
		content TEXT NOT NULL DEFAULT '',
		theme TEXT NOT NULL DEFAULT 'emerald',
		is_public BOOLEAN NOT NULL DEFAULT 0,
		version INTEGER NOT NULL DEFAULT 1,
		created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
		updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
		UNIQUE(owner_id, slug)
	);
	CREATE INDEX IF NOT EXISTS idx_studio_items_owner ON studio_items(owner_id, updated_at DESC);

	CREATE TABLE IF NOT EXISTS bookmarks (
		id INTEGER PRIMARY KEY AUTOINCREMENT,
		user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
		title TEXT NOT NULL,
		url TEXT NOT NULL,
		description TEXT NOT NULL DEFAULT '',
		folder TEXT NOT NULL DEFAULT 'General',
		tags TEXT NOT NULL DEFAULT '',
		is_pinned BOOLEAN NOT NULL DEFAULT 0,
		created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
		updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
	);
	CREATE INDEX IF NOT EXISTS idx_bookmarks_user ON bookmarks(user_id, is_pinned DESC, updated_at DESC);

	CREATE TABLE IF NOT EXISTS vault_items (
		id INTEGER PRIMARY KEY AUTOINCREMENT,
		user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
		kind TEXT NOT NULL DEFAULT 'password',
		name TEXT NOT NULL,
		username TEXT NOT NULL DEFAULT '',
		url TEXT NOT NULL DEFAULT '',
		folder TEXT NOT NULL DEFAULT 'General',
		encrypted_secret TEXT NOT NULL DEFAULT '',
		encrypted_private_key TEXT NOT NULL DEFAULT '',
		cert_pem TEXT NOT NULL DEFAULT '',
		cert_subject TEXT NOT NULL DEFAULT '',
		cert_issuer TEXT NOT NULL DEFAULT '',
		cert_sans TEXT NOT NULL DEFAULT '',
		cert_not_before DATETIME,
		cert_not_after DATETIME,
		notes TEXT NOT NULL DEFAULT '',
		created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
		updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
	);
	CREATE INDEX IF NOT EXISTS idx_vault_items_user ON vault_items(user_id, kind, updated_at DESC);
	`

	if _, err := db.Exec(schema); err != nil {
		return err
	}

	// Migration columns for existing databases
	_, _ = db.Exec(`ALTER TABLE messages ADD COLUMN status TEXT NOT NULL DEFAULT 'pending'`)
	_, _ = db.Exec(`ALTER TABLE issues ADD COLUMN assignee_id INTEGER REFERENCES users(id) ON DELETE SET NULL`)
	_, _ = db.Exec(`CREATE INDEX IF NOT EXISTS idx_issues_assignee ON issues(assignee_id)`)
	_, _ = db.Exec(`ALTER TABLE repositories ADD COLUMN enable_wiki BOOLEAN NOT NULL DEFAULT 1`)
	_, _ = db.Exec(`ALTER TABLE repositories ADD COLUMN enable_pages BOOLEAN NOT NULL DEFAULT 1`)
	_, _ = db.Exec(`ALTER TABLE repositories ADD COLUMN enable_packages BOOLEAN NOT NULL DEFAULT 1`)
	_, _ = db.Exec(`ALTER TABLE repositories ADD COLUMN enable_projects BOOLEAN NOT NULL DEFAULT 1`)
	_, _ = db.Exec(`ALTER TABLE repositories ADD COLUMN enable_actions BOOLEAN NOT NULL DEFAULT 1`)
	_, _ = db.Exec(`ALTER TABLE repositories ADD COLUMN pages_branch TEXT NOT NULL DEFAULT 'main'`)
	_, _ = db.Exec(`ALTER TABLE repositories ADD COLUMN pages_folder TEXT NOT NULL DEFAULT '/'`)
	_, _ = db.Exec(`UPDATE repositories SET pages_branch = default_branch WHERE pages_branch = 'gh-pages' OR pages_branch = ''`)
	_, _ = db.Exec(`ALTER TABLE users ADD COLUMN max_repo_creation INTEGER NOT NULL DEFAULT -1`)
	_, _ = db.Exec(`ALTER TABLE users ADD COLUMN max_org_creation INTEGER NOT NULL DEFAULT -1`)
	_, _ = db.Exec(`ALTER TABLE users ADD COLUMN can_download BOOLEAN NOT NULL DEFAULT 1`)
	_, _ = db.Exec(`ALTER TABLE organizations ADD COLUMN max_repo_creation INTEGER NOT NULL DEFAULT -1`)
	_, _ = db.Exec(`ALTER TABLE repositories ADD COLUMN allow_download_and_pulls BOOLEAN NOT NULL DEFAULT 1`)
	_, _ = db.Exec(`ALTER TABLE repositories ADD COLUMN secret_scan_enabled BOOLEAN NOT NULL DEFAULT 1`)
	_, _ = db.Exec(`ALTER TABLE repositories ADD COLUMN secret_scan_severity TEXT NOT NULL DEFAULT 'medium'`)
	_, _ = db.Exec(`ALTER TABLE repositories ADD COLUMN secret_scan_block BOOLEAN NOT NULL DEFAULT 1`)
	_, _ = db.Exec(`ALTER TABLE repositories ADD COLUMN repo_type TEXT NOT NULL DEFAULT 'development'`)
	_, _ = db.Exec(`ALTER TABLE branch_protections ADD COLUMN secret_scan_mode TEXT NOT NULL DEFAULT 'inherit'`)
	_, _ = db.Exec(`ALTER TABLE branch_protections ADD COLUMN require_otp BOOLEAN NOT NULL DEFAULT 0`)
	_, _ = db.Exec(`ALTER TABLE forms ADD COLUMN design_json TEXT NOT NULL DEFAULT '{}'`)

	_, _ = db.Exec(`
		CREATE TABLE IF NOT EXISTS pr_otps (
			id INTEGER PRIMARY KEY AUTOINCREMENT,
			repo_id INTEGER NOT NULL REFERENCES repositories(id) ON DELETE CASCADE,
			pr_index INTEGER NOT NULL,
			user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
			code TEXT NOT NULL,
			channel TEXT NOT NULL DEFAULT 'email',
			target TEXT NOT NULL DEFAULT '',
			expires_at DATETIME NOT NULL,
			used BOOLEAN NOT NULL DEFAULT 0,
			attempts INTEGER NOT NULL DEFAULT 0,
			created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
		);
		CREATE INDEX IF NOT EXISTS idx_pr_otps_lookup ON pr_otps(repo_id, pr_index, user_id, used);
	`)
	_, _ = db.Exec(`ALTER TABLE pr_otps ADD COLUMN attempts INTEGER NOT NULL DEFAULT 0`)
	_, _ = db.Exec(`
		CREATE TABLE IF NOT EXISTS sprints (
			id INTEGER PRIMARY KEY AUTOINCREMENT,
			repo_id INTEGER NOT NULL DEFAULT 0,
			org_id INTEGER NOT NULL DEFAULT 0,
			name TEXT NOT NULL,
			goal TEXT NOT NULL DEFAULT '',
			status TEXT NOT NULL DEFAULT 'planning',
			start_date TEXT NOT NULL DEFAULT '',
			end_date TEXT NOT NULL DEFAULT '',
			created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
			completed_at DATETIME,
			created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
			updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
		);
		CREATE INDEX IF NOT EXISTS idx_sprints_repo ON sprints(repo_id, status, id DESC);
		CREATE INDEX IF NOT EXISTS idx_sprints_org ON sprints(org_id, status, id DESC);
	`)
	_, _ = db.Exec(`ALTER TABLE sprints ADD COLUMN org_id INTEGER NOT NULL DEFAULT 0`)
	_, _ = db.Exec(`CREATE INDEX IF NOT EXISTS idx_sprints_org ON sprints(org_id, status, id DESC)`)
	// Migrate older sprints table if repo_id had a strict FOREIGN KEY to repositories(id)
	var sprintsSQL string
	if err := db.QueryRow(`SELECT COALESCE(sql, '') FROM sqlite_master WHERE type='table' AND name='sprints'`).Scan(&sprintsSQL); err == nil {
		if strings.Contains(sprintsSQL, "REFERENCES repositories") {
			_, _ = db.Exec(`
				PRAGMA foreign_keys = OFF;
				BEGIN TRANSACTION;
				CREATE TABLE sprints_migrated (
					id INTEGER PRIMARY KEY AUTOINCREMENT,
					repo_id INTEGER NOT NULL DEFAULT 0,
					org_id INTEGER NOT NULL DEFAULT 0,
					name TEXT NOT NULL,
					goal TEXT NOT NULL DEFAULT '',
					status TEXT NOT NULL DEFAULT 'planning',
					start_date TEXT NOT NULL DEFAULT '',
					end_date TEXT NOT NULL DEFAULT '',
					created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
					completed_at DATETIME,
					created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
					updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
				);
				INSERT INTO sprints_migrated (id, repo_id, org_id, name, goal, status, start_date, end_date, created_by, completed_at, created_at, updated_at)
				SELECT id, repo_id, COALESCE(org_id, 0), name, goal, status, start_date, end_date, created_by, completed_at, created_at, updated_at FROM sprints;
				DROP TABLE sprints;
				ALTER TABLE sprints_migrated RENAME TO sprints;
				CREATE INDEX IF NOT EXISTS idx_sprints_repo ON sprints(repo_id, status, id DESC);
				CREATE INDEX IF NOT EXISTS idx_sprints_org ON sprints(org_id, status, id DESC);
				COMMIT;
				PRAGMA foreign_keys = ON;
			`)
		}
	}
	_, _ = db.Exec(`ALTER TABLE issues ADD COLUMN issue_type TEXT NOT NULL DEFAULT 'task'`)
	_, _ = db.Exec(`ALTER TABLE issues ADD COLUMN priority TEXT NOT NULL DEFAULT 'medium'`)
	_, _ = db.Exec(`ALTER TABLE issues ADD COLUMN story_points INTEGER NOT NULL DEFAULT 0`)
	_, _ = db.Exec(`ALTER TABLE issues ADD COLUMN sprint_id INTEGER REFERENCES sprints(id) ON DELETE SET NULL`)
	_, _ = db.Exec(`ALTER TABLE issues ADD COLUMN status_column TEXT NOT NULL DEFAULT 'todo'`)
	_, _ = db.Exec(`ALTER TABLE issues ADD COLUMN due_date TEXT NOT NULL DEFAULT ''`)
	_, _ = db.Exec(`ALTER TABLE issues ADD COLUMN labels TEXT NOT NULL DEFAULT ''`)
	_, _ = db.Exec(`ALTER TABLE issues ADD COLUMN reviewer_id INTEGER REFERENCES users(id) ON DELETE SET NULL`)
	_, _ = db.Exec(`ALTER TABLE issues ADD COLUMN review_approved INTEGER NOT NULL DEFAULT 0`)
	_, _ = db.Exec(`ALTER TABLE messages ADD COLUMN invite_type TEXT NOT NULL DEFAULT ''`)
	_, _ = db.Exec(`ALTER TABLE messages ADD COLUMN invite_target_id INTEGER NOT NULL DEFAULT 0`)
	_, _ = db.Exec(`ALTER TABLE messages ADD COLUMN invite_role TEXT NOT NULL DEFAULT ''`)
	_, _ = db.Exec(`ALTER TABLE issues ADD COLUMN review_approved_by INTEGER REFERENCES users(id) ON DELETE SET NULL`)
	_, _ = db.Exec(`ALTER TABLE issues ADD COLUMN review_approved_at DATETIME`)

	_, _ = db.Exec(`
		CREATE TABLE IF NOT EXISTS pull_reviews (
			id INTEGER PRIMARY KEY AUTOINCREMENT,
			issue_id INTEGER NOT NULL REFERENCES issues(id) ON DELETE CASCADE,
			pull_id INTEGER NOT NULL REFERENCES pull_requests(id) ON DELETE CASCADE,
			reviewer_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
			state TEXT NOT NULL,
			content TEXT NOT NULL DEFAULT '',
			created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
			updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
		);
		CREATE INDEX IF NOT EXISTS idx_pull_reviews_issue ON pull_reviews(issue_id);
		CREATE INDEX IF NOT EXISTS idx_pull_reviews_pull ON pull_reviews(pull_id);

		CREATE TABLE IF NOT EXISTS pull_review_comments (
			id INTEGER PRIMARY KEY AUTOINCREMENT,
			review_id INTEGER REFERENCES pull_reviews(id) ON DELETE CASCADE,
			issue_id INTEGER NOT NULL REFERENCES issues(id) ON DELETE CASCADE,
			user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
			file_path TEXT NOT NULL,
			line_number INTEGER NOT NULL DEFAULT 1,
			diff_hunk TEXT NOT NULL DEFAULT '',
			content TEXT NOT NULL,
			created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
			updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
		);
		CREATE INDEX IF NOT EXISTS idx_pull_review_comments_issue ON pull_review_comments(issue_id);
	`)

	return nil
}

// User Methods

func CreateUser(username, email, passwordHash, fullName string, isAdmin bool) (*User, error) {
	username = strings.TrimSpace(username)
	email = strings.TrimSpace(strings.ToLower(email))

	res, err := DB.Exec(`
		INSERT INTO users (username, email, password_hash, full_name, is_admin)
		VALUES (?, ?, ?, ?, ?)
	`, username, email, passwordHash, fullName, isAdmin)
	if err != nil {
		return nil, err
	}

	id, _ := res.LastInsertId()
	return GetUserByID(id)
}

func GetUserByID(id int64) (*User, error) {
	u := &User{}
	err := DB.QueryRow(`
		SELECT id, username, email, password_hash, full_name, avatar_url, is_admin, is_active, can_download, location, website, bio, max_repo_creation, max_org_creation, created_at, updated_at
		FROM users WHERE id = ?
	`, id).Scan(&u.ID, &u.Username, &u.Email, &u.PasswordHash, &u.FullName, &u.AvatarURL, &u.IsAdmin, &u.IsActive, &u.CanDownload, &u.Location, &u.Website, &u.Bio, &u.MaxRepoCreation, &u.MaxOrgCreation, &u.CreatedAt, &u.UpdatedAt)
	if err != nil {
		return nil, err
	}
	return u, nil
}

func GetUserByUsername(username string) (*User, error) {
	u := &User{}
	err := DB.QueryRow(`
		SELECT id, username, email, password_hash, full_name, avatar_url, is_admin, is_active, can_download, location, website, bio, max_repo_creation, max_org_creation, created_at, updated_at
		FROM users WHERE username = ? COLLATE NOCASE
	`, strings.TrimSpace(username)).Scan(&u.ID, &u.Username, &u.Email, &u.PasswordHash, &u.FullName, &u.AvatarURL, &u.IsAdmin, &u.IsActive, &u.CanDownload, &u.Location, &u.Website, &u.Bio, &u.MaxRepoCreation, &u.MaxOrgCreation, &u.CreatedAt, &u.UpdatedAt)
	if err != nil {
		return nil, err
	}
	return u, nil
}

func GetUserByEmail(email string) (*User, error) {
	u := &User{}
	err := DB.QueryRow(`
		SELECT id, username, email, password_hash, full_name, avatar_url, is_admin, is_active, can_download, location, website, bio, max_repo_creation, max_org_creation, created_at, updated_at
		FROM users WHERE email = ? COLLATE NOCASE
	`, strings.TrimSpace(email)).Scan(&u.ID, &u.Username, &u.Email, &u.PasswordHash, &u.FullName, &u.AvatarURL, &u.IsAdmin, &u.IsActive, &u.CanDownload, &u.Location, &u.Website, &u.Bio, &u.MaxRepoCreation, &u.MaxOrgCreation, &u.CreatedAt, &u.UpdatedAt)
	if err != nil {
		return nil, err
	}
	return u, nil
}

func CountUsers() (int, error) {
	var count int
	err := DB.QueryRow(`SELECT COUNT(*) FROM users`).Scan(&count)
	return count, err
}

func ListUsers(limit, offset int) ([]*User, error) {
	rows, err := DB.Query(`
		SELECT u.id, u.username, u.email, u.full_name, u.avatar_url, u.is_admin, u.is_active, u.can_download, u.location, u.website, u.bio, u.max_repo_creation, u.max_org_creation, u.created_at, u.updated_at,
		       (SELECT COUNT(*) FROM repositories r WHERE r.owner_id = u.id) AS num_repos,
		       (SELECT COUNT(*) FROM org_members om WHERE om.user_id = u.id AND om.role = 'owner') AS num_orgs
		FROM users u ORDER BY u.id ASC LIMIT ? OFFSET ?
	`, limit, offset)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var users []*User
	for rows.Next() {
		u := &User{}
		if err := rows.Scan(&u.ID, &u.Username, &u.Email, &u.FullName, &u.AvatarURL, &u.IsAdmin, &u.IsActive, &u.CanDownload, &u.Location, &u.Website, &u.Bio, &u.MaxRepoCreation, &u.MaxOrgCreation, &u.CreatedAt, &u.UpdatedAt, &u.NumRepos, &u.NumOrgs); err != nil {
			return nil, err
		}
		users = append(users, u)
	}
	return users, rows.Err()
}

func SearchUsersAdmin(query string, limit, offset int) ([]*User, error) {
	if limit <= 0 {
		limit = 100
	}
	if limit > 500 {
		limit = 500
	}
	if offset < 0 {
		offset = 0
	}

	query = strings.TrimSpace(query)
	if query == "" {
		return ListUsers(limit, offset)
	}

	escaped := strings.NewReplacer(`\`, `\\`, `%`, `\%`, `_`, `\_`).Replace(query)
	containsPattern := "%" + escaped + "%"
	prefixPattern := escaped + "%"

	rows, err := DB.Query(`
		SELECT u.id, u.username, u.email, u.full_name, u.avatar_url, u.is_admin, u.is_active, u.can_download, u.location, u.website, u.bio, u.max_repo_creation, u.max_org_creation, u.created_at, u.updated_at,
		       (SELECT COUNT(*) FROM repositories r WHERE r.owner_id = u.id) AS num_repos,
		       (SELECT COUNT(*) FROM org_members om WHERE om.user_id = u.id AND om.role = 'owner') AS num_orgs
		FROM users u
		WHERE u.username LIKE ? ESCAPE '\' COLLATE NOCASE
		   OR u.email LIKE ? ESCAPE '\' COLLATE NOCASE
		   OR u.full_name LIKE ? ESCAPE '\' COLLATE NOCASE
		ORDER BY CASE
			WHEN LOWER(u.username) = LOWER(?) THEN 0
			WHEN u.username LIKE ? ESCAPE '\' COLLATE NOCASE THEN 1
			ELSE 2
		END, u.id ASC
		LIMIT ? OFFSET ?
	`, containsPattern, containsPattern, containsPattern, query, prefixPattern, limit, offset)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	users := make([]*User, 0)
	for rows.Next() {
		u := &User{}
		if err := rows.Scan(&u.ID, &u.Username, &u.Email, &u.FullName, &u.AvatarURL, &u.IsAdmin, &u.IsActive, &u.CanDownload, &u.Location, &u.Website, &u.Bio, &u.MaxRepoCreation, &u.MaxOrgCreation, &u.CreatedAt, &u.UpdatedAt, &u.NumRepos, &u.NumOrgs); err != nil {
			return nil, err
		}
		users = append(users, u)
	}
	return users, rows.Err()
}

func UpdateUserLimits(userID int64, maxRepoCreation, maxOrgCreation *int) error {
	if maxRepoCreation != nil && maxOrgCreation != nil {
		_, err := DB.Exec(`UPDATE users SET max_repo_creation = ?, max_org_creation = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`, *maxRepoCreation, *maxOrgCreation, userID)
		return err
	} else if maxRepoCreation != nil {
		_, err := DB.Exec(`UPDATE users SET max_repo_creation = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`, *maxRepoCreation, userID)
		return err
	} else if maxOrgCreation != nil {
		_, err := DB.Exec(`UPDATE users SET max_org_creation = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`, *maxOrgCreation, userID)
		return err
	}
	return nil
}

func UpdateOrgLimits(orgID int64, maxRepoCreation int) error {
	_, err := DB.Exec(`UPDATE organizations SET max_repo_creation = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`, maxRepoCreation, orgID)
	return err
}

func CountUserRepositories(ownerID int64) (int, error) {
	var count int
	err := DB.QueryRow(`SELECT COUNT(*) FROM repositories WHERE owner_id = ?`, ownerID).Scan(&count)
	return count, err
}

func CountUserOwnedOrgs(userID int64) (int, error) {
	var count int
	err := DB.QueryRow(`SELECT COUNT(*) FROM org_members WHERE user_id = ? AND role = 'owner'`, userID).Scan(&count)
	return count, err
}

func UpdateUserAdmin(userID int64, isAdmin bool) error {
	_, err := DB.Exec(`UPDATE users SET is_admin = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`, isAdmin, userID)
	return err
}

func UpdateUserStatus(userID int64, isActive bool) error {
	_, err := DB.Exec(`UPDATE users SET is_active = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`, isActive, userID)
	return err
}

func UpdateUserDownload(userID int64, canDownload bool) error {
	_, err := DB.Exec(`UPDATE users SET can_download = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`, canDownload, userID)
	return err
}

func UpdateUserProfile(userID int64, fullName, email, bio, location, website, avatarURL string) (*User, error) {
	email = strings.TrimSpace(email)
	if email != "" {
		var existingID int64
		err := DB.QueryRow(`SELECT id FROM users WHERE email = ? AND id != ?`, email, userID).Scan(&existingID)
		if err == nil {
			return nil, fmt.Errorf("email '%s' is already in use", email)
		}
	}
	_, err := DB.Exec(`
		UPDATE users
		SET full_name = ?,
		    email = CASE WHEN ? != '' THEN ? ELSE email END,
		    bio = ?,
		    location = ?,
		    website = ?,
		    avatar_url = ?,
		    updated_at = CURRENT_TIMESTAMP
		WHERE id = ?
	`, fullName, email, email, bio, location, website, avatarURL, userID)
	if err != nil {
		return nil, err
	}
	return GetUserByID(userID)
}

func UpdateUserPasswordHash(userID int64, newHash string) error {
	_, err := DB.Exec(`UPDATE users SET password_hash = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`, newHash, userID)
	return err
}

func DeleteUser(userID int64) error {
	repos, _ := ListUserRepositories(userID, true)
	for _, r := range repos {
		_ = DeleteRepository(r.ID)
	}
	_, _ = DB.Exec(`DELETE FROM access_tokens WHERE user_id = ?`, userID)
	_, _ = DB.Exec(`DELETE FROM ssh_keys WHERE user_id = ?`, userID)
	_, _ = DB.Exec(`DELETE FROM stars WHERE user_id = ?`, userID)
	_, _ = DB.Exec(`DELETE FROM follows WHERE follower_id = ? OR following_id = ?`, userID, userID)
	_, _ = DB.Exec(`DELETE FROM activities WHERE user_id = ?`, userID)
	_, err := DB.Exec(`DELETE FROM users WHERE id = ?`, userID)
	return err
}

func VacuumDB() error {
	_, err := DB.Exec(`VACUUM`)
	return err
}

// Access Token Methods

func HashToken(rawToken string) string {
	h := sha256.Sum256([]byte(rawToken))
	return hex.EncodeToString(h[:])
}

func CreateAccessToken(userID int64, name, rawToken, scopes string) (*AccessToken, error) {
	tokenHash := HashToken(rawToken)
	prefix := ""
	if len(rawToken) >= 8 {
		prefix = rawToken[:8]
	}

	res, err := DB.Exec(`
		INSERT INTO access_tokens (user_id, name, token_hash, token_prefix, scopes)
		VALUES (?, ?, ?, ?, ?)
	`, userID, name, tokenHash, prefix, scopes)
	if err != nil {
		return nil, err
	}
	id, _ := res.LastInsertId()
	return &AccessToken{
		ID:          id,
		UserID:      userID,
		Name:        name,
		TokenHash:   tokenHash,
		TokenPrefix: prefix,
		Scopes:      scopes,
		CreatedAt:   time.Now(),
	}, nil
}

const tokenLastUsedUpdateInterval = 5 * time.Minute

var (
	tokenLastUsedMu   sync.Mutex
	tokenLastUsedSeen = make(map[string]int64)
)

func shouldTouchAccessTokenLastUsed(tokenHash string, nowUnix int64) bool {
	tokenLastUsedMu.Lock()
	defer tokenLastUsedMu.Unlock()

	if last, ok := tokenLastUsedSeen[tokenHash]; ok && nowUnix-last < int64(tokenLastUsedUpdateInterval.Seconds()) {
		return false
	}
	if len(tokenLastUsedSeen) >= 4096 {
		clear(tokenLastUsedSeen)
	}
	tokenLastUsedSeen[tokenHash] = nowUnix
	return true
}

func GetUserByAccessToken(rawToken string) (*User, error) {
	tokenHash := HashToken(rawToken)
	var userID int64
	err := DB.QueryRow(`
		SELECT user_id FROM access_tokens WHERE token_hash = ?
	`, tokenHash).Scan(&userID)
	if err != nil {
		return nil, err
	}

	if shouldTouchAccessTokenLastUsed(tokenHash, time.Now().Unix()) {
		_, _ = DB.Exec(`UPDATE access_tokens SET last_used_at = CURRENT_TIMESTAMP WHERE token_hash = ?`, tokenHash)
	}
	return GetUserByID(userID)
}

func ListAccessTokensByUserID(userID int64) ([]*AccessToken, error) {
	rows, err := DB.Query(`
		SELECT id, user_id, name, token_prefix, scopes, created_at, last_used_at
		FROM access_tokens WHERE user_id = ? ORDER BY id DESC
	`, userID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	list := []*AccessToken{}
	for rows.Next() {
		t := &AccessToken{}
		if err := rows.Scan(&t.ID, &t.UserID, &t.Name, &t.TokenPrefix, &t.Scopes, &t.CreatedAt, &t.LastUsedAt); err != nil {
			return nil, err
		}
		list = append(list, t)
	}
	return list, rows.Err()
}

func DeleteAccessToken(userID, tokenID int64) error {
	_, err := DB.Exec(`DELETE FROM access_tokens WHERE id = ? AND user_id = ?`, tokenID, userID)
	return err
}

// SSH Key Methods

func CreateSSHKey(userID int64, title, fingerprint, publicKey string) (*SSHKey, error) {
	res, err := DB.Exec(`
		INSERT INTO ssh_keys (user_id, title, fingerprint, public_key)
		VALUES (?, ?, ?, ?)
	`, userID, title, fingerprint, publicKey)
	if err != nil {
		return nil, err
	}
	id, _ := res.LastInsertId()
	return &SSHKey{
		ID:          id,
		UserID:      userID,
		Title:       title,
		Fingerprint: fingerprint,
		PublicKey:   publicKey,
		CreatedAt:   time.Now(),
	}, nil
}

func GetSSHKeyByFingerprint(fingerprint string) (*SSHKey, *User, error) {
	k := &SSHKey{}
	var userID int64
	err := DB.QueryRow(`
		SELECT id, user_id, title, fingerprint, public_key, created_at
		FROM ssh_keys WHERE fingerprint = ?
	`, fingerprint).Scan(&k.ID, &userID, &k.Title, &k.Fingerprint, &k.PublicKey, &k.CreatedAt)
	if err != nil {
		return nil, nil, err
	}
	u, err := GetUserByID(userID)
	return k, u, err
}

func ListSSHKeysByUserID(userID int64) ([]*SSHKey, error) {
	rows, err := DB.Query(`
		SELECT id, user_id, title, fingerprint, public_key, created_at
		FROM ssh_keys WHERE user_id = ? ORDER BY id DESC
	`, userID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	list := []*SSHKey{}
	for rows.Next() {
		k := &SSHKey{}
		if err := rows.Scan(&k.ID, &k.UserID, &k.Title, &k.Fingerprint, &k.PublicKey, &k.CreatedAt); err != nil {
			return nil, err
		}
		list = append(list, k)
	}
	return list, rows.Err()
}

func DeleteSSHKey(userID, keyID int64) error {
	_, err := DB.Exec(`DELETE FROM ssh_keys WHERE id = ? AND user_id = ?`, keyID, userID)
	return err
}

// Repository Methods

func CreateRepository(ownerID int64, name, description string, isPrivate bool) (*Repository, error) {
	return CreateRepositoryWithDefaultBranch(ownerID, name, description, isPrivate, "main")
}

func CreateRepositoryWithDefaultBranch(ownerID int64, name, description string, isPrivate bool, defaultBranch string) (*Repository, error) {
	name = strings.TrimSpace(name)
	defaultBranch = strings.TrimSpace(defaultBranch)
	if defaultBranch == "" {
		defaultBranch = "main"
	}
	res, err := DB.Exec(`
		INSERT INTO repositories (owner_id, name, description, is_private, default_branch, enable_wiki, enable_pages, enable_packages, enable_projects, enable_actions, pages_branch, pages_folder, allow_download_and_pulls, secret_scan_enabled, secret_scan_severity, secret_scan_block)
		VALUES (?, ?, ?, ?, ?, 1, 1, 1, 1, 1, ?, '/', 1, 1, 'medium', 1)
	`, ownerID, name, description, isPrivate, defaultBranch, defaultBranch)
	if err != nil {
		return nil, err
	}
	id, _ := res.LastInsertId()
	return GetRepositoryByID(id)
}

func GetRepositoryByID(id int64) (*Repository, error) {
	r := &Repository{}
	err := DB.QueryRow(`
		SELECT r.id, r.owner_id, u.username, r.name, r.description, r.is_private, r.is_fork, r.fork_parent_id,
		       r.default_branch, r.num_stars, r.num_forks, r.num_watches, r.num_issues, r.num_pulls, r.size_bytes, r.is_archived,
		       r.enable_wiki, r.enable_pages, r.enable_packages, r.enable_projects, r.enable_actions, r.pages_branch, r.pages_folder, r.allow_download_and_pulls, r.secret_scan_enabled, r.secret_scan_severity, r.secret_scan_block, COALESCE(r.repo_type, 'development'), r.created_at, r.updated_at
		FROM repositories r
		JOIN users u ON u.id = r.owner_id
		WHERE r.id = ?
	`, id).Scan(&r.ID, &r.OwnerID, &r.OwnerName, &r.Name, &r.Description, &r.IsPrivate, &r.IsFork, &r.ForkParentID,
		&r.DefaultBranch, &r.NumStars, &r.NumForks, &r.NumWatches, &r.NumIssues, &r.NumPulls, &r.SizeBytes, &r.IsArchived,
		&r.EnableWiki, &r.EnablePages, &r.EnablePackages, &r.EnableProjects, &r.EnableActions, &r.PagesBranch, &r.PagesFolder, &r.AllowDownloadAndPulls, &r.SecretScanEnabled, &r.SecretScanSeverity, &r.SecretScanBlock, &r.RepoType, &r.CreatedAt, &r.UpdatedAt)
	if err != nil {
		return nil, err
	}
	if r.IsFork && r.ForkParentID != nil {
		parent := &Repository{}
		if err := DB.QueryRow(`
			SELECT r.id, r.owner_id, u.username, r.name, r.description, r.is_private, r.default_branch
			FROM repositories r
			JOIN users u ON u.id = r.owner_id
			WHERE r.id = ?
		`, *r.ForkParentID).Scan(&parent.ID, &parent.OwnerID, &parent.OwnerName, &parent.Name, &parent.Description, &parent.IsPrivate, &parent.DefaultBranch); err == nil {
			r.ForkParent = parent
		}
	}
	return r, nil
}

func GetRepositoryByName(ownerUsername, repoName string) (*Repository, error) {
	r := &Repository{}
	err := DB.QueryRow(`
		SELECT r.id, r.owner_id, u.username, r.name, r.description, r.is_private, r.is_fork, r.fork_parent_id,
		       r.default_branch, r.num_stars, r.num_forks, r.num_watches, r.num_issues, r.num_pulls, r.size_bytes, r.is_archived,
		       r.enable_wiki, r.enable_pages, r.enable_packages, r.enable_projects, r.enable_actions, r.pages_branch, r.pages_folder, r.allow_download_and_pulls, r.secret_scan_enabled, r.secret_scan_severity, r.secret_scan_block, COALESCE(r.repo_type, 'development'), r.created_at, r.updated_at
		FROM repositories r
		JOIN users u ON u.id = r.owner_id
		WHERE u.username = ? COLLATE NOCASE AND r.name = ? COLLATE NOCASE
	`, strings.TrimSpace(ownerUsername), strings.TrimSpace(repoName)).Scan(&r.ID, &r.OwnerID, &r.OwnerName, &r.Name, &r.Description, &r.IsPrivate, &r.IsFork, &r.ForkParentID,
		&r.DefaultBranch, &r.NumStars, &r.NumForks, &r.NumWatches, &r.NumIssues, &r.NumPulls, &r.SizeBytes, &r.IsArchived,
		&r.EnableWiki, &r.EnablePages, &r.EnablePackages, &r.EnableProjects, &r.EnableActions, &r.PagesBranch, &r.PagesFolder, &r.AllowDownloadAndPulls, &r.SecretScanEnabled, &r.SecretScanSeverity, &r.SecretScanBlock, &r.RepoType, &r.CreatedAt, &r.UpdatedAt)
	if err != nil {
		return nil, err
	}
	if r.IsFork && r.ForkParentID != nil {
		parent := &Repository{}
		if err := DB.QueryRow(`
			SELECT r.id, r.owner_id, u.username, r.name, r.description, r.is_private, r.default_branch
			FROM repositories r
			JOIN users u ON u.id = r.owner_id
			WHERE r.id = ?
		`, *r.ForkParentID).Scan(&parent.ID, &parent.OwnerID, &parent.OwnerName, &parent.Name, &parent.Description, &parent.IsPrivate, &parent.DefaultBranch); err == nil {
			r.ForkParent = parent
		}
	}
	return r, nil
}

func ForkRepository(parentRepo *Repository, newOwnerID int64, newRepoName string) (*Repository, error) {
	newRepoName = strings.TrimSpace(newRepoName)
	if newRepoName == "" {
		newRepoName = parentRepo.Name
	}

	var count int
	_ = DB.QueryRow(`SELECT COUNT(*) FROM repositories WHERE owner_id = ? AND name = ? COLLATE NOCASE`, newOwnerID, newRepoName).Scan(&count)
	if count > 0 {
		return nil, fmt.Errorf("a repository named '%s' already exists for this owner", newRepoName)
	}

	res, err := DB.Exec(`
		INSERT INTO repositories (owner_id, name, description, is_private, is_fork, fork_parent_id, default_branch, enable_wiki, enable_pages, enable_packages, enable_projects, enable_actions, pages_branch, pages_folder, allow_download_and_pulls, secret_scan_enabled, secret_scan_severity, secret_scan_block)
		VALUES (?, ?, ?, ?, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
	`, newOwnerID, newRepoName, parentRepo.Description, parentRepo.IsPrivate, parentRepo.ID, parentRepo.DefaultBranch, parentRepo.EnableWiki, parentRepo.EnablePages, parentRepo.EnablePackages, parentRepo.EnableProjects, parentRepo.EnableActions, parentRepo.PagesBranch, parentRepo.PagesFolder, parentRepo.AllowDownloadAndPulls, parentRepo.SecretScanEnabled, NormalizeSecretScanSeverity(parentRepo.SecretScanSeverity), parentRepo.SecretScanBlock)
	if err != nil {
		return nil, err
	}
	id, _ := res.LastInsertId()

	// Increment parent forks counter
	_, _ = DB.Exec(`UPDATE repositories SET num_forks = num_forks + 1, updated_at = CURRENT_TIMESTAMP WHERE id = ?`, parentRepo.ID)

	return GetRepositoryByID(id)
}

func GetForks(parentRepoID int64) ([]*Repository, error) {
	rows, err := DB.Query(`
		SELECT r.id, r.owner_id, u.username, r.name, r.description, r.is_private, r.is_fork, r.fork_parent_id,
		       r.default_branch, r.num_stars, r.num_forks, r.num_watches, r.num_issues, r.num_pulls, r.size_bytes, r.is_archived,
		       r.enable_wiki, r.enable_pages, r.enable_packages, r.enable_projects, r.enable_actions, r.pages_branch, r.pages_folder, r.allow_download_and_pulls, r.secret_scan_enabled, r.secret_scan_severity, r.secret_scan_block, COALESCE(r.repo_type, 'development'), r.created_at, r.updated_at
		FROM repositories r
		JOIN users u ON u.id = r.owner_id
		WHERE r.fork_parent_id = ?
		ORDER BY r.created_at DESC
	`, parentRepoID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var forks []*Repository
	for rows.Next() {
		r := &Repository{}
		if err := rows.Scan(&r.ID, &r.OwnerID, &r.OwnerName, &r.Name, &r.Description, &r.IsPrivate, &r.IsFork, &r.ForkParentID,
			&r.DefaultBranch, &r.NumStars, &r.NumForks, &r.NumWatches, &r.NumIssues, &r.NumPulls, &r.SizeBytes, &r.IsArchived,
			&r.EnableWiki, &r.EnablePages, &r.EnablePackages, &r.EnableProjects, &r.EnableActions, &r.PagesBranch, &r.PagesFolder, &r.AllowDownloadAndPulls, &r.SecretScanEnabled, &r.SecretScanSeverity, &r.SecretScanBlock, &r.RepoType, &r.CreatedAt, &r.UpdatedAt); err == nil {
			forks = append(forks, r)
		}
	}
	return forks, nil
}

func ListRepositories(limit, offset int, publicOnly bool) ([]*Repository, error) {
	query := `
		SELECT r.id, r.owner_id, u.username, r.name, r.description, r.is_private, r.is_fork, r.fork_parent_id,
		       r.default_branch, r.num_stars, r.num_forks, r.num_watches, r.num_issues, r.num_pulls, r.size_bytes, r.is_archived,
		       r.enable_wiki, r.enable_pages, r.enable_packages, r.enable_projects, r.enable_actions, r.pages_branch, r.pages_folder, r.allow_download_and_pulls, r.secret_scan_enabled, r.secret_scan_severity, r.secret_scan_block, COALESCE(r.repo_type, 'development'), r.created_at, r.updated_at
		FROM repositories r
		JOIN users u ON u.id = r.owner_id
	`
	if publicOnly {
		query += ` WHERE r.is_private = 0 `
	}
	query += ` ORDER BY r.updated_at DESC LIMIT ? OFFSET ? `

	rows, err := DB.Query(query, limit, offset)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var list []*Repository
	for rows.Next() {
		r := &Repository{}
		if err := rows.Scan(&r.ID, &r.OwnerID, &r.OwnerName, &r.Name, &r.Description, &r.IsPrivate, &r.IsFork, &r.ForkParentID,
			&r.DefaultBranch, &r.NumStars, &r.NumForks, &r.NumWatches, &r.NumIssues, &r.NumPulls, &r.SizeBytes, &r.IsArchived,
			&r.EnableWiki, &r.EnablePages, &r.EnablePackages, &r.EnableProjects, &r.EnableActions, &r.PagesBranch, &r.PagesFolder, &r.AllowDownloadAndPulls, &r.SecretScanEnabled, &r.SecretScanSeverity, &r.SecretScanBlock, &r.RepoType, &r.CreatedAt, &r.UpdatedAt); err != nil {
			return nil, err
		}
		list = append(list, r)
	}
	return list, rows.Err()
}

// SearchRepositories queries repositories matching a keyword across name, description, and owner username,
// enforcing visibility rules based on the authenticated user.
func SearchRepositories(keyword string, userID int64, isAdmin bool, limit, offset int) ([]*Repository, error) {
	if limit <= 0 {
		limit = 50
	}
	if limit > 100 {
		limit = 100
	}
	keyword = strings.TrimSpace(keyword)
	param := "%" + keyword + "%"

	baseQuery := `
		SELECT r.id, r.owner_id, u.username, r.name, r.description, r.is_private, r.is_fork, r.fork_parent_id,
		       r.default_branch, r.num_stars, r.num_forks, r.num_watches, r.num_issues, r.num_pulls, r.size_bytes, r.is_archived,
		       r.enable_wiki, r.enable_pages, r.enable_packages, r.enable_projects, r.enable_actions, r.pages_branch, r.pages_folder, r.allow_download_and_pulls, r.secret_scan_enabled, r.secret_scan_severity, r.secret_scan_block, COALESCE(r.repo_type, 'development'), r.created_at, r.updated_at
		FROM repositories r
		JOIN users u ON u.id = r.owner_id
	`
	var whereClauses []string
	var args []any

	if !isAdmin {
		if userID > 0 {
			whereClauses = append(whereClauses, `(
				r.is_private = 0 
				OR r.owner_id = ?
				OR EXISTS (SELECT 1 FROM collaborators c WHERE c.repo_id = r.id AND c.user_id = ?)
				OR EXISTS (SELECT 1 FROM org_members om WHERE om.org_id = r.owner_id AND om.user_id = ?)
			)`)
			args = append(args, userID, userID, userID)
		} else {
			whereClauses = append(whereClauses, "r.is_private = 0")
		}
	}

	if keyword != "" && keyword != "/" {
		whereClauses = append(whereClauses, "(r.name LIKE ? OR r.description LIKE ? OR u.username LIKE ? OR (u.username || '/' || r.name) LIKE ?)")
		args = append(args, param, param, param, param)
	}

	query := baseQuery
	if len(whereClauses) > 0 {
		query += " WHERE " + strings.Join(whereClauses, " AND ")
	}
	query += " ORDER BY r.num_stars DESC, r.updated_at DESC LIMIT ? OFFSET ?"
	args = append(args, limit, offset)

	rows, err := DB.Query(query, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var list []*Repository
	for rows.Next() {
		r := &Repository{}
		if err := rows.Scan(&r.ID, &r.OwnerID, &r.OwnerName, &r.Name, &r.Description, &r.IsPrivate, &r.IsFork, &r.ForkParentID,
			&r.DefaultBranch, &r.NumStars, &r.NumForks, &r.NumWatches, &r.NumIssues, &r.NumPulls, &r.SizeBytes, &r.IsArchived,
			&r.EnableWiki, &r.EnablePages, &r.EnablePackages, &r.EnableProjects, &r.EnableActions, &r.PagesBranch, &r.PagesFolder, &r.AllowDownloadAndPulls, &r.SecretScanEnabled, &r.SecretScanSeverity, &r.SecretScanBlock, &r.RepoType, &r.CreatedAt, &r.UpdatedAt); err != nil {
			return nil, err
		}
		list = append(list, r)
	}
	if list == nil {
		list = []*Repository{}
	}
	return list, rows.Err()
}

// CountSearchRepositories counts total repositories matching search criteria and visibility rules.
func CountSearchRepositories(keyword string, userID int64, isAdmin bool) (int, error) {
	keyword = strings.TrimSpace(keyword)
	param := "%" + keyword + "%"

	baseQuery := `
		SELECT COUNT(*)
		FROM repositories r
		JOIN users u ON u.id = r.owner_id
	`
	var whereClauses []string
	var args []any

	if !isAdmin {
		if userID > 0 {
			whereClauses = append(whereClauses, `(
				r.is_private = 0 
				OR r.owner_id = ?
				OR EXISTS (SELECT 1 FROM collaborators c WHERE c.repo_id = r.id AND c.user_id = ?)
				OR EXISTS (SELECT 1 FROM org_members om WHERE om.org_id = r.owner_id AND om.user_id = ?)
			)`)
			args = append(args, userID, userID, userID)
		} else {
			whereClauses = append(whereClauses, "r.is_private = 0")
		}
	}

	if keyword != "" && keyword != "/" {
		whereClauses = append(whereClauses, "(r.name LIKE ? OR r.description LIKE ? OR u.username LIKE ? OR (u.username || '/' || r.name) LIKE ?)")
		args = append(args, param, param, param, param)
	}

	query := baseQuery
	if len(whereClauses) > 0 {
		query += " WHERE " + strings.Join(whereClauses, " AND ")
	}

	var count int
	err := DB.QueryRow(query, args...).Scan(&count)
	return count, err
}

func ListUserRepositories(userID int64, includePrivate bool) ([]*Repository, error) {
	query := `
		SELECT r.id, r.owner_id, u.username, r.name, r.description, r.is_private, r.is_fork, r.fork_parent_id,
		       r.default_branch, r.num_stars, r.num_forks, r.num_watches, r.num_issues, r.num_pulls, r.size_bytes, r.is_archived,
		       r.enable_wiki, r.enable_pages, r.enable_packages, r.enable_projects, r.enable_actions, r.pages_branch, r.pages_folder, r.allow_download_and_pulls, r.secret_scan_enabled, r.secret_scan_severity, r.secret_scan_block, COALESCE(r.repo_type, 'development'), r.created_at, r.updated_at
		FROM repositories r
		JOIN users u ON u.id = r.owner_id
		WHERE r.owner_id = ?
	`
	if !includePrivate {
		query += ` AND r.is_private = 0 `
	}
	query += ` ORDER BY r.updated_at DESC `

	rows, err := DB.Query(query, userID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var list []*Repository
	for rows.Next() {
		r := &Repository{}
		if err := rows.Scan(&r.ID, &r.OwnerID, &r.OwnerName, &r.Name, &r.Description, &r.IsPrivate, &r.IsFork, &r.ForkParentID,
			&r.DefaultBranch, &r.NumStars, &r.NumForks, &r.NumWatches, &r.NumIssues, &r.NumPulls, &r.SizeBytes, &r.IsArchived,
			&r.EnableWiki, &r.EnablePages, &r.EnablePackages, &r.EnableProjects, &r.EnableActions, &r.PagesBranch, &r.PagesFolder, &r.AllowDownloadAndPulls, &r.SecretScanEnabled, &r.SecretScanSeverity, &r.SecretScanBlock, &r.RepoType, &r.CreatedAt, &r.UpdatedAt); err != nil {
			return nil, err
		}
		list = append(list, r)
	}
	return list, rows.Err()
}

func UpdateRepoType(repoID int64, repoType string) error {
	if repoType != "executive" {
		repoType = "development"
	}
	_, err := DB.Exec(`UPDATE repositories SET repo_type = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`, repoType, repoID)
	return err
}

func UpdateRepositorySettings(repoID int64, description string, isPrivate, enableWiki, enablePages bool, pagesBranch, pagesFolder string, allowDownloadAndPulls bool) error {
	if pagesBranch == "" {
		pagesBranch = "gh-pages"
	}
	if pagesFolder == "" {
		pagesFolder = "/"
	}
	_, err := DB.Exec(`
		UPDATE repositories 
		SET description = ?, is_private = ?, enable_wiki = ?, enable_pages = ?, pages_branch = ?, pages_folder = ?, allow_download_and_pulls = ?, updated_at = CURRENT_TIMESTAMP
		WHERE id = ?
	`, description, isPrivate, enableWiki, enablePages, pagesBranch, pagesFolder, allowDownloadAndPulls, repoID)
	return err
}

// NormalizeSecretScanSeverity canonicalizes a repository secret-scan severity string.
func NormalizeSecretScanSeverity(s string) string {
	switch strings.ToLower(strings.TrimSpace(s)) {
	case "high":
		return "high"
	case "critical":
		return "critical"
	default:
		return "medium"
	}
}

// NormalizeBranchScanMode canonicalizes a per-branch secret-scan override mode.
func NormalizeBranchScanMode(s string) string {
	switch strings.ToLower(strings.TrimSpace(s)) {
	case "disabled", "off", "none":
		return "disabled"
	case "medium":
		return "medium"
	case "high":
		return "high"
	case "critical":
		return "critical"
	default:
		return "inherit"
	}
}

// UpdateRepoSecretScanPolicy persists the secret-scan enablement, minimum severity, and fail-on-findings mode.
func UpdateRepoSecretScanPolicy(repoID int64, enabled bool, severity string, block bool) error {
	if DB == nil {
		return fmt.Errorf("database not initialized")
	}
	_, err := DB.Exec(`
		UPDATE repositories
		SET secret_scan_enabled = ?, secret_scan_severity = ?, secret_scan_block = ?, updated_at = CURRENT_TIMESTAMP
		WHERE id = ?
	`, enabled, NormalizeSecretScanSeverity(severity), block, repoID)
	return err
}

// UpdateRepoPackagesEnabled toggles per-repository Packages / Container Registry visibility.
func UpdateRepoPackagesEnabled(repoID int64, enabled bool) error {
	if DB == nil {
		return fmt.Errorf("database not initialized")
	}
	_, err := DB.Exec(`
		UPDATE repositories
		SET enable_packages = ?, updated_at = CURRENT_TIMESTAMP
		WHERE id = ?
	`, enabled, repoID)
	return err
}

// UpdateRepoProjectsEnabled toggles per-repository Projects Kanban boards availability.
func UpdateRepoProjectsEnabled(repoID int64, enabled bool) error {
	if DB == nil {
		return fmt.Errorf("database not initialized")
	}
	_, err := DB.Exec(`
		UPDATE repositories
		SET enable_projects = ?, updated_at = CURRENT_TIMESTAMP
		WHERE id = ?
	`, enabled, repoID)
	return err
}

// UpdateRepoActionsEnabled toggles per-repository ProGit Actions CI/CD pipelines.
func UpdateRepoActionsEnabled(repoID int64, enabled bool) error {
	if DB == nil {
		return fmt.Errorf("database not initialized")
	}
	_, err := DB.Exec(`
		UPDATE repositories
		SET enable_actions = ?, updated_at = CURRENT_TIMESTAMP
		WHERE id = ?
	`, enabled, repoID)
	return err
}

func SetRepositoryDefaultBranch(repoID int64, defaultBranch string) error {
	defaultBranch = strings.TrimSpace(defaultBranch)
	if defaultBranch == "" {
		defaultBranch = "main"
	}
	_, err := DB.Exec(`
		UPDATE repositories 
		SET default_branch = ?, pages_branch = CASE WHEN enable_pages = 0 AND (pages_branch = 'main' OR pages_branch = 'master') THEN ? ELSE pages_branch END, updated_at = CURRENT_TIMESTAMP
		WHERE id = ?
	`, defaultBranch, defaultBranch, repoID)
	return err
}

func CountRepositories() (int, error) {
	var count int
	err := DB.QueryRow(`SELECT COUNT(*) FROM repositories`).Scan(&count)
	return count, err
}

// SearchReposAdmin searches repositories globally for administrators with optional visibility/archive filtering.
func buildAdminRepoWhere(query, visibility string) (whereSQL string, args []any, orderBy string, orderArgs []any) {
	query = strings.TrimSpace(query)
	visibility = strings.ToLower(strings.TrimSpace(visibility))

	var whereClauses []string
	switch visibility {
	case "public":
		whereClauses = append(whereClauses, "r.is_private = ?")
		args = append(args, false)
	case "private":
		whereClauses = append(whereClauses, "r.is_private = ?")
		args = append(args, true)
	case "archived":
		whereClauses = append(whereClauses, "r.is_archived = ?")
		args = append(args, true)
	case "active":
		whereClauses = append(whereClauses, "r.is_archived = ?")
		args = append(args, false)
	}

	if query != "" && query != "/" {
		escaped := strings.NewReplacer(`\`, `\\`, `%`, `\%`, `_`, `\_`).Replace(query)
		containsPattern := "%" + escaped + "%"
		prefixPattern := escaped + "%"
		whereClauses = append(whereClauses, `(
			LOWER(r.name) LIKE LOWER(?) ESCAPE '\'
			OR LOWER(r.description) LIKE LOWER(?) ESCAPE '\'
			OR LOWER(u.username) LIKE LOWER(?) ESCAPE '\'
			OR LOWER(u.username || '/' || r.name) LIKE LOWER(?) ESCAPE '\'
			OR LOWER(r.default_branch) LIKE LOWER(?) ESCAPE '\'
		)`)
		args = append(args, containsPattern, containsPattern, containsPattern, containsPattern, containsPattern)
		orderBy = ` ORDER BY CASE
			WHEN LOWER(u.username || '/' || r.name) = LOWER(?) THEN 0
			WHEN LOWER(r.name) = LOWER(?) THEN 1
			WHEN LOWER(r.name) LIKE LOWER(?) ESCAPE '\' THEN 2
			ELSE 3
		END, r.updated_at DESC, r.id DESC`
		orderArgs = append(orderArgs, query, query, prefixPattern)
	} else {
		orderBy = " ORDER BY r.updated_at DESC, r.id DESC"
	}

	if len(whereClauses) > 0 {
		whereSQL = " WHERE " + strings.Join(whereClauses, " AND ")
	}
	return whereSQL, args, orderBy, orderArgs
}

func CountReposAdmin(query, visibility string) (int, error) {
	whereSQL, args, _, _ := buildAdminRepoWhere(query, visibility)
	var total int
	err := DB.QueryRow(`SELECT COUNT(*) FROM repositories r JOIN users u ON u.id = r.owner_id`+whereSQL, args...).Scan(&total)
	return total, err
}

func SetRepositoryArchived(repoID int64, archived bool) error {
	_, err := DB.Exec(`UPDATE repositories SET is_archived = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`, archived, repoID)
	return err
}

func SearchReposAdmin(query, visibility string, limit, offset int) ([]*Repository, error) {
	if limit <= 0 {
		limit = 100
	}
	if limit > 500 {
		limit = 500
	}
	if offset < 0 {
		offset = 0
	}

	baseQuery := `
		SELECT r.id, r.owner_id, u.username, r.name, r.description, r.is_private, r.is_fork, r.fork_parent_id,
		       r.default_branch, r.num_stars, r.num_forks, r.num_watches, r.num_issues, r.num_pulls, r.size_bytes, r.is_archived,
		       r.enable_wiki, r.enable_pages, r.enable_packages, r.enable_projects, r.enable_actions, r.pages_branch, r.pages_folder, r.allow_download_and_pulls, r.secret_scan_enabled, r.secret_scan_severity, r.secret_scan_block, COALESCE(r.repo_type, 'development'), r.created_at, r.updated_at
		FROM repositories r
		JOIN users u ON u.id = r.owner_id
	`

	whereSQL, args, orderBy, orderArgs := buildAdminRepoWhere(query, visibility)
	fullQuery := baseQuery + whereSQL + orderBy + " LIMIT ? OFFSET ?"
	args = append(args, orderArgs...)
	args = append(args, limit, offset)

	rows, err := DB.Query(fullQuery, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	list := make([]*Repository, 0)
	for rows.Next() {
		r := &Repository{}
		if err := rows.Scan(&r.ID, &r.OwnerID, &r.OwnerName, &r.Name, &r.Description, &r.IsPrivate, &r.IsFork, &r.ForkParentID,
			&r.DefaultBranch, &r.NumStars, &r.NumForks, &r.NumWatches, &r.NumIssues, &r.NumPulls, &r.SizeBytes, &r.IsArchived,
			&r.EnableWiki, &r.EnablePages, &r.EnablePackages, &r.EnableProjects, &r.EnableActions, &r.PagesBranch, &r.PagesFolder, &r.AllowDownloadAndPulls, &r.SecretScanEnabled, &r.SecretScanSeverity, &r.SecretScanBlock, &r.RepoType, &r.CreatedAt, &r.UpdatedAt); err != nil {
			return nil, err
		}
		list = append(list, r)
	}
	return list, rows.Err()
}

// AdminRepoSummary holds aggregated database breakdowns for the Git Management Dashboard.
type AdminRepoSummary struct {
	TotalRepos    int `json:"total_repos"`
	PublicRepos   int `json:"public_repos"`
	PrivateRepos  int `json:"private_repos"`
	ArchivedRepos int `json:"archived_repos"`
	ForkRepos     int `json:"fork_repos"`
	WikiRepos     int `json:"wiki_repos"`
}

// GetAdminRepoSummary returns repository breakdowns across visibility, archive, fork, and wiki flags.
func GetAdminRepoSummary() (*AdminRepoSummary, error) {
	s := &AdminRepoSummary{}
	if err := DB.QueryRow(`SELECT COUNT(*) FROM repositories`).Scan(&s.TotalRepos); err != nil {
		return nil, err
	}
	_ = DB.QueryRow(`SELECT COUNT(*) FROM repositories WHERE is_private = ?`, false).Scan(&s.PublicRepos)
	_ = DB.QueryRow(`SELECT COUNT(*) FROM repositories WHERE is_private = ?`, true).Scan(&s.PrivateRepos)
	_ = DB.QueryRow(`SELECT COUNT(*) FROM repositories WHERE is_archived = ?`, true).Scan(&s.ArchivedRepos)
	_ = DB.QueryRow(`SELECT COUNT(*) FROM repositories WHERE is_fork = ?`, true).Scan(&s.ForkRepos)
	_ = DB.QueryRow(`SELECT COUNT(*) FROM repositories WHERE enable_wiki = ?`, true).Scan(&s.WikiRepos)
	return s, nil
}

// ListReposForGitScan returns lightweight repository metadata ordered by most recently updated for admin disk telemetry.
func ListReposForGitScan(limit int) ([]*Repository, error) {
	if limit <= 0 {
		limit = 2000
	}
	rows, err := DB.Query(`
		SELECT r.id, r.owner_id, u.username, r.name, r.description, r.is_private, r.is_fork, r.fork_parent_id,
		       r.default_branch, r.num_stars, r.num_forks, r.num_watches, r.num_issues, r.num_pulls, r.size_bytes, r.is_archived,
		       r.enable_wiki, r.enable_pages, r.enable_packages, r.enable_projects, r.enable_actions, r.pages_branch, r.pages_folder, r.allow_download_and_pulls, r.secret_scan_enabled, r.secret_scan_severity, r.secret_scan_block, COALESCE(r.repo_type, 'development'), r.created_at, r.updated_at
		FROM repositories r
		JOIN users u ON u.id = r.owner_id
		ORDER BY r.updated_at DESC, r.id DESC
		LIMIT ?
	`, limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	list := make([]*Repository, 0)
	for rows.Next() {
		r := &Repository{}
		if err := rows.Scan(&r.ID, &r.OwnerID, &r.OwnerName, &r.Name, &r.Description, &r.IsPrivate, &r.IsFork, &r.ForkParentID,
			&r.DefaultBranch, &r.NumStars, &r.NumForks, &r.NumWatches, &r.NumIssues, &r.NumPulls, &r.SizeBytes, &r.IsArchived,
			&r.EnableWiki, &r.EnablePages, &r.EnablePackages, &r.EnableProjects, &r.EnableActions, &r.PagesBranch, &r.PagesFolder, &r.AllowDownloadAndPulls, &r.SecretScanEnabled, &r.SecretScanSeverity, &r.SecretScanBlock, &r.RepoType, &r.CreatedAt, &r.UpdatedAt); err != nil {
			return nil, err
		}
		list = append(list, r)
	}
	return list, rows.Err()
}

// UpdateRepoSizeBytes persists the calculated bare repository disk size (without bumping updated_at).
func UpdateRepoSizeBytes(repoID int64, sizeBytes int64) error {
	_, err := DB.Exec(`UPDATE repositories SET size_bytes = ? WHERE id = ?`, sizeBytes, repoID)
	return err
}

func DeleteRepository(repoID int64) error {
	_, err := DB.Exec(`DELETE FROM repositories WHERE id = ?`, repoID)
	return err
}

// UpdateRepoVisibility toggles repository public/private visibility.
func UpdateRepoVisibility(repoID int64, isPrivate bool) error {
	_, err := DB.Exec(`
		UPDATE repositories 
		SET is_private = ?, updated_at = CURRENT_TIMESTAMP 
		WHERE id = ?
	`, isPrivate, repoID)
	return err
}

// ToggleRepoArchive toggles repository archived (read-only) status.
func ToggleRepoArchive(repoID int64, archive bool) error {
	_, err := DB.Exec(`
		UPDATE repositories 
		SET is_archived = ?, updated_at = CURRENT_TIMESTAMP 
		WHERE id = ?
	`, archive, repoID)
	return err
}

// TransferRepository safely moves repository files on disk and transfers ownership in the database.
func TransferRepository(repoID int64, newOwnerID int64, newOwnerName string, repoRoot string) (*Repository, error) {
	repo, err := GetRepositoryByID(repoID)
	if err != nil {
		return nil, fmt.Errorf("repository not found: %w", err)
	}
	oldOwnerName := repo.OwnerName
	repoName := repo.Name

	if strings.EqualFold(oldOwnerName, newOwnerName) {
		return nil, fmt.Errorf("repository is already owned by %s", newOwnerName)
	}

	// Verify new owner does not already have a repository with this name
	var existingID int64
	err = DB.QueryRow(`SELECT id FROM repositories WHERE owner_id = ? AND name = ? COLLATE NOCASE`, newOwnerID, repoName).Scan(&existingID)
	if err == nil {
		return nil, fmt.Errorf("a repository named '%s' already exists for %s", repoName, newOwnerName)
	}

	// Paths on disk
	oldRepoDir := filepath.Join(repoRoot, oldOwnerName, repoName+".git")
	newRepoDir := filepath.Join(repoRoot, newOwnerName, repoName+".git")
	oldWikiDir := filepath.Join(repoRoot, oldOwnerName, repoName+".wiki.git")
	newWikiDir := filepath.Join(repoRoot, newOwnerName, repoName+".wiki.git")

	if err := os.MkdirAll(filepath.Dir(newRepoDir), 0755); err != nil {
		return nil, fmt.Errorf("failed to create destination directory: %w", err)
	}

	if _, err := os.Stat(newRepoDir); err == nil {
		return nil, fmt.Errorf("destination repository path '%s' already exists on disk", newRepoDir)
	}

	// Move git repository directory
	movedRepo := false
	if _, err := os.Stat(oldRepoDir); err == nil {
		if err := os.Rename(oldRepoDir, newRepoDir); err != nil {
			return nil, fmt.Errorf("failed to move repository directory: %w", err)
		}
		movedRepo = true
	}

	// Move wiki repo directory if exists
	movedWiki := false
	if _, err := os.Stat(oldWikiDir); err == nil {
		if err := os.Rename(oldWikiDir, newWikiDir); err == nil {
			movedWiki = true
		}
	}

	// Update owner in database
	_, err = DB.Exec(`
		UPDATE repositories 
		SET owner_id = ?, updated_at = CURRENT_TIMESTAMP 
		WHERE id = ?
	`, newOwnerID, repoID)
	if err != nil {
		// Roll back disk moves if DB update fails
		if movedRepo {
			_ = os.Rename(newRepoDir, oldRepoDir)
		}
		if movedWiki {
			_ = os.Rename(newWikiDir, oldWikiDir)
		}
		return nil, fmt.Errorf("failed to update repository owner in database: %w", err)
	}

	// Clean up any collaborator records for the new owner so they become the legitimate owner
	_, _ = DB.Exec(`DELETE FROM collaborators WHERE repo_id = ? AND user_id = ?`, repoID, newOwnerID)

	return GetRepositoryByID(repoID)
}

func ToggleStar(userID, repoID int64) (bool, error) {
	var exists int
	err := DB.QueryRow(`SELECT COUNT(*) FROM stars WHERE user_id = ? AND repo_id = ?`, userID, repoID).Scan(&exists)
	if err != nil {
		return false, err
	}

	if exists > 0 {
		_, _ = DB.Exec(`DELETE FROM stars WHERE user_id = ? AND repo_id = ?`, userID, repoID)
		_, _ = DB.Exec(`UPDATE repositories SET num_stars = MAX(0, num_stars - 1) WHERE id = ?`, repoID)
		return false, nil
	} else {
		_, _ = DB.Exec(`INSERT INTO stars (user_id, repo_id) VALUES (?, ?)`, userID, repoID)
		_, _ = DB.Exec(`UPDATE repositories SET num_stars = num_stars + 1 WHERE id = ?`, repoID)
		return true, nil
	}
}

func HasStarred(userID, repoID int64) bool {
	var exists int
	_ = DB.QueryRow(`SELECT COUNT(*) FROM stars WHERE user_id = ? AND repo_id = ?`, userID, repoID).Scan(&exists)
	return exists > 0
}

func ListStarredRepositories(userID int64) ([]*Repository, error) {
	query := `
		SELECT r.id, r.owner_id, u.username, r.name, r.description, r.is_private, r.is_fork, r.fork_parent_id,
		       r.default_branch, r.num_stars, r.num_forks, r.num_watches, r.num_issues, r.num_pulls, r.size_bytes, r.is_archived,
		       r.enable_wiki, r.enable_pages, r.enable_packages, r.enable_projects, r.enable_actions, r.pages_branch, r.pages_folder, r.allow_download_and_pulls, r.secret_scan_enabled, r.secret_scan_severity, r.secret_scan_block, COALESCE(r.repo_type, 'development'), r.created_at, r.updated_at
		FROM repositories r
		JOIN users u ON u.id = r.owner_id
		JOIN stars s ON s.repo_id = r.id
		WHERE s.user_id = ?
		ORDER BY s.created_at DESC
	`
	rows, err := DB.Query(query, userID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	list := []*Repository{}
	for rows.Next() {
		r := &Repository{}
		if err := rows.Scan(
			&r.ID, &r.OwnerID, &r.OwnerName, &r.Name, &r.Description, &r.IsPrivate, &r.IsFork, &r.ForkParentID,
			&r.DefaultBranch, &r.NumStars, &r.NumForks, &r.NumWatches, &r.NumIssues, &r.NumPulls, &r.SizeBytes, &r.IsArchived,
			&r.EnableWiki, &r.EnablePages, &r.EnablePackages, &r.EnableProjects, &r.EnableActions, &r.PagesBranch, &r.PagesFolder, &r.AllowDownloadAndPulls, &r.SecretScanEnabled, &r.SecretScanSeverity, &r.SecretScanBlock, &r.RepoType, &r.CreatedAt, &r.UpdatedAt,
		); err != nil {
			return nil, err
		}
		list = append(list, r)
	}
	return list, rows.Err()
}

// ============================================================================
// User Follow / Social Graph Functions
// ============================================================================

func FollowUser(followerID, followingID int64) error {
	if followerID == followingID {
		return fmt.Errorf("cannot follow yourself")
	}
	_, err := DB.Exec(`INSERT OR IGNORE INTO follows (follower_id, following_id) VALUES (?, ?)`, followerID, followingID)
	return err
}

func UnfollowUser(followerID, followingID int64) error {
	_, err := DB.Exec(`DELETE FROM follows WHERE follower_id = ? AND following_id = ?`, followerID, followingID)
	return err
}

func IsFollowing(followerID, followingID int64) bool {
	if followerID == 0 || followingID == 0 || followerID == followingID {
		return false
	}
	var count int
	_ = DB.QueryRow(`SELECT COUNT(*) FROM follows WHERE follower_id = ? AND following_id = ?`, followerID, followingID).Scan(&count)
	return count > 0
}

func CountFollowers(userID int64) (int, error) {
	var count int
	err := DB.QueryRow(`SELECT COUNT(*) FROM follows WHERE following_id = ?`, userID).Scan(&count)
	return count, err
}

func CountFollowing(userID int64) (int, error) {
	var count int
	err := DB.QueryRow(`SELECT COUNT(*) FROM follows WHERE follower_id = ?`, userID).Scan(&count)
	return count, err
}

func ListFollowers(userID int64, limit, offset int) ([]*User, error) {
	if limit <= 0 {
		limit = 50
	}
	query := `
		SELECT u.id, u.username, u.email, u.full_name, u.avatar_url, u.is_admin, u.is_active, u.can_download,
		       u.location, u.website, u.bio, u.max_repo_creation, u.max_org_creation, u.created_at, u.updated_at
		FROM users u
		JOIN follows f ON f.follower_id = u.id
		WHERE f.following_id = ?
		ORDER BY f.created_at DESC
		LIMIT ? OFFSET ?
	`
	rows, err := DB.Query(query, userID, limit, offset)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var users []*User
	for rows.Next() {
		var u User
		if err := rows.Scan(
			&u.ID, &u.Username, &u.Email, &u.FullName, &u.AvatarURL,
			&u.IsAdmin, &u.IsActive, &u.CanDownload, &u.Location, &u.Website, &u.Bio,
			&u.MaxRepoCreation, &u.MaxOrgCreation, &u.CreatedAt, &u.UpdatedAt,
		); err != nil {
			return nil, err
		}
		u.NumFollowers, _ = CountFollowers(u.ID)
		u.NumFollowing, _ = CountFollowing(u.ID)
		users = append(users, &u)
	}
	return users, nil
}

func ListFollowing(userID int64, limit, offset int) ([]*User, error) {
	if limit <= 0 {
		limit = 50
	}
	query := `
		SELECT u.id, u.username, u.email, u.full_name, u.avatar_url, u.is_admin, u.is_active, u.can_download,
		       u.location, u.website, u.bio, u.max_repo_creation, u.max_org_creation, u.created_at, u.updated_at
		FROM users u
		JOIN follows f ON f.following_id = u.id
		WHERE f.follower_id = ?
		ORDER BY f.created_at DESC
		LIMIT ? OFFSET ?
	`
	rows, err := DB.Query(query, userID, limit, offset)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var users []*User
	for rows.Next() {
		var u User
		if err := rows.Scan(
			&u.ID, &u.Username, &u.Email, &u.FullName, &u.AvatarURL,
			&u.IsAdmin, &u.IsActive, &u.CanDownload, &u.Location, &u.Website, &u.Bio,
			&u.MaxRepoCreation, &u.MaxOrgCreation, &u.CreatedAt, &u.UpdatedAt,
		); err != nil {
			return nil, err
		}
		u.NumFollowers, _ = CountFollowers(u.ID)
		u.NumFollowing, _ = CountFollowing(u.ID)
		users = append(users, &u)
	}
	return users, nil
}

func roleRank(role string) int {
	switch strings.ToLower(strings.TrimSpace(role)) {
	case "view_only":
		return 1
	case "read":
		return 2
	case "write":
		return 3
	case "admin":
		return 4
	default:
		return 0
	}
}

func IsValidRepoRole(role string) bool {
	return roleRank(role) > 0
}

func GetRepoPermissions(user *User, repo *Repository) RepoPermissions {
	var perms RepoPermissions
	if repo == nil {
		return perms
	}

	isSiteAdmin := user != nil && user.IsAdmin
	isOwner := user != nil && user.ID == repo.OwnerID

	maxRank := 0
	hasCollab := false
	if isSiteAdmin || isOwner {
		maxRank = 4
	} else if user != nil {
		// 1. Direct collaborator check
		var mode string
		if err := DB.QueryRow(`SELECT mode FROM collaborators WHERE repo_id = ? AND user_id = ?`, repo.ID, user.ID).Scan(&mode); err == nil {
			if r := roleRank(mode); r > 0 {
				hasCollab = true
				if r > maxRank {
					maxRank = r
				}
			}
		}

		// 2. Organization check (if repo is owned by an organization)
		var orgID int64
		if err := DB.QueryRow(`SELECT id FROM organizations WHERE name = ? COLLATE NOCASE`, repo.OwnerName).Scan(&orgID); err == nil {
			var role string
			if err := DB.QueryRow(`SELECT role FROM org_members WHERE org_id = ? AND user_id = ?`, orgID, user.ID).Scan(&role); err == nil {
				if role == "owner" || role == "admin" {
					maxRank = 4
				} else {
					rows, err := DB.Query(`
						SELECT t.permission
						FROM team_members tm
						JOIN teams t ON tm.team_id = t.id
						LEFT JOIN team_repos tr ON t.id = tr.team_id
						WHERE t.org_id = ? AND tm.user_id = ? AND (tr.repo_id = ? OR tr.repo_id IS NULL)
					`, orgID, user.ID, repo.ID)
					if err == nil {
						hasTeam := false
						bestTeamRank := 0
						for rows.Next() {
							var perm string
							if scanErr := rows.Scan(&perm); scanErr == nil {
								hasTeam = true
								if r := roleRank(perm); r > bestTeamRank {
									bestTeamRank = r
								}
							}
						}
						_ = rows.Close()
						if hasTeam {
							if bestTeamRank > maxRank {
								maxRank = bestTeamRank
							}
						} else if !hasCollab && maxRank < 2 {
							// Backwards-compatible default for org members with no teams assigned
							maxRank = 2
						}
					}
				}
			}
		}
	}

	// Public repository fallback (only when no explicit collaborator/org/owner grant applied)
	if maxRank == 0 && !repo.IsPrivate {
		maxRank = 2
	}

	perms.Read = maxRank >= 1
	perms.Write = maxRank >= 3
	perms.Admin = maxRank >= 4
	perms.Download = perms.Read && maxRank >= 2

	// Repo setting: when AllowDownloadAndPulls is disabled, block Read, View-Only, and anonymous/public downloads
	if !repo.AllowDownloadAndPulls && !perms.Write && !perms.Admin {
		perms.Download = false
	}

	// Global Admin User Restriction: block all downloads/clones/forks for restricted non-admin accounts
	if user != nil && !user.CanDownload && !user.IsAdmin {
		perms.Download = false
	}

	perms.ViewOnly = perms.Read && !perms.Download
	return perms
}

func CanUserAccessRepo(user *User, repo *Repository, writeRequired bool) bool {
	perms := GetRepoPermissions(user, repo)
	if writeRequired {
		return perms.Write
	}
	return perms.Read
}

// IsCollaborator returns true if the user is a direct collaborator on the repository.
func IsCollaborator(repoID, userID int64) bool {
	var dummy int
	err := DB.QueryRow(`SELECT 1 FROM collaborators WHERE repo_id = ? AND user_id = ? LIMIT 1`, repoID, userID).Scan(&dummy)
	return err == nil
}

// IsUserPartOfRepo returns true only if user is a site admin, repo owner, direct collaborator, or member of the owning organization.
func IsUserPartOfRepo(user *User, repo *Repository) bool {
	if user == nil || repo == nil {
		return false
	}
	if user.IsAdmin || user.ID == repo.OwnerID {
		return true
	}
	var dummy int
	if err := DB.QueryRow(`SELECT 1 FROM collaborators WHERE repo_id = ? AND user_id = ? LIMIT 1`, repo.ID, user.ID).Scan(&dummy); err == nil {
		return true
	}
	var orgID int64
	if err := DB.QueryRow(`SELECT id FROM organizations WHERE name = ? COLLATE NOCASE`, repo.OwnerName).Scan(&orgID); err == nil {
		if IsOrgMember(orgID, user.ID) {
			return true
		}
	}
	return false
}

// Issue Methods

func CreateIssue(repoID, posterID int64, title, content string, isPull bool, assigneeID *int64) (*Issue, error) {
	tx, err := DB.Begin()
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()

	var nextIndex int64 = 1
	err = tx.QueryRow(`SELECT COALESCE(MAX(index_number), 0) + 1 FROM issues WHERE repo_id = ?`, repoID).Scan(&nextIndex)
	if err != nil {
		return nil, err
	}

	res, err := tx.Exec(`
		INSERT INTO issues (repo_id, index_number, poster_id, assignee_id, title, content, is_pull)
		VALUES (?, ?, ?, ?, ?, ?, ?)
	`, repoID, nextIndex, posterID, assigneeID, title, content, isPull)
	if err != nil {
		return nil, err
	}

	if isPull {
		_, _ = tx.Exec(`UPDATE repositories SET num_pulls = num_pulls + 1 WHERE id = ?`, repoID)
	} else {
		_, _ = tx.Exec(`UPDATE repositories SET num_issues = num_issues + 1 WHERE id = ?`, repoID)
	}

	issueID, _ := res.LastInsertId()
	if err := tx.Commit(); err != nil {
		return nil, err
	}

	return GetIssueByID(issueID)
}

func GetIssueByID(id int64) (*Issue, error) {
	iss := &Issue{}
	var assigneeID *int64
	var assigneeName, assigneeAvatar string
	var reviewerID *int64
	var reviewerName, reviewerAvatar string
	var reviewApproved int
	var reviewApprovedBy string
	var reviewApprovedAt *time.Time
	err := DB.QueryRow(`
		SELECT i.id, i.repo_id, u.username, r.name, i.index_number, i.poster_id, pu.username, pu.avatar_url,
		       i.title, i.content, i.is_pull, i.is_closed, i.closed_at,
		       (SELECT COUNT(*) FROM comments c WHERE c.issue_id = i.id),
		       i.created_at, i.updated_at,
		       i.assignee_id, COALESCE(au.username, ''), COALESCE(au.avatar_url, ''),
		       COALESCE(i.issue_type, 'task'), COALESCE(i.priority, 'medium'), COALESCE(i.story_points, 0),
		       i.sprint_id, COALESCE(i.status_column, 'todo'), COALESCE(i.due_date, ''), COALESCE(i.labels, ''),
		       i.reviewer_id, COALESCE(ru.username, ''), COALESCE(ru.avatar_url, ''),
		       COALESCE(i.review_approved, 0), COALESCE(rbu.username, ''), i.review_approved_at
		FROM issues i
		JOIN repositories r ON r.id = i.repo_id
		JOIN users u ON u.id = r.owner_id
		JOIN users pu ON pu.id = i.poster_id
		LEFT JOIN users au ON au.id = i.assignee_id
		LEFT JOIN users ru ON ru.id = i.reviewer_id
		LEFT JOIN users rbu ON rbu.id = i.review_approved_by
		WHERE i.id = ?
	`, id).Scan(&iss.ID, &iss.RepoID, &iss.RepoOwner, &iss.RepoName, &iss.IndexNumber, &iss.PosterID, &iss.PosterName, &iss.PosterAvatar,
		&iss.Title, &iss.Content, &iss.IsPull, &iss.IsClosed, &iss.ClosedAt, &iss.NumComments, &iss.CreatedAt, &iss.UpdatedAt,
		&assigneeID, &assigneeName, &assigneeAvatar,
		&iss.IssueType, &iss.Priority, &iss.StoryPoints, &iss.SprintID, &iss.StatusColumn, &iss.DueDate, &iss.Labels,
		&reviewerID, &reviewerName, &reviewerAvatar,
		&reviewApproved, &reviewApprovedBy, &reviewApprovedAt)
	if err != nil {
		return nil, err
	}
	iss.AssigneeID = assigneeID
	iss.AssigneeName = assigneeName
	iss.AssigneeAvatar = assigneeAvatar
	iss.ReviewerID = reviewerID
	iss.ReviewerName = reviewerName
	iss.ReviewerAvatar = reviewerAvatar
	iss.ReviewApproved = reviewApproved != 0
	iss.ReviewApprovedBy = reviewApprovedBy
	iss.ReviewApprovedAt = reviewApprovedAt
	return iss, nil
}

func GetIssueByIndex(repoID, indexNumber int64) (*Issue, error) {
	var id int64
	err := DB.QueryRow(`SELECT id FROM issues WHERE repo_id = ? AND index_number = ?`, repoID, indexNumber).Scan(&id)
	if err != nil {
		return nil, err
	}
	return GetIssueByID(id)
}

func ListIssues(repoID int64, isPull bool, state string) ([]*Issue, error) {
	return ListIssuesFiltered(repoID, isPull, state, "")
}

func ListIssuesFiltered(repoID int64, isPull bool, state string, assigneeUsername string) ([]*Issue, error) {
	query := `
		SELECT i.id, i.repo_id, u.username, r.name, i.index_number, i.poster_id, pu.username, pu.avatar_url,
		       i.title, i.content, i.is_pull, i.is_closed, i.closed_at,
		       (SELECT COUNT(*) FROM comments c WHERE c.issue_id = i.id),
		       i.created_at, i.updated_at,
		       i.assignee_id, COALESCE(au.username, ''), COALESCE(au.avatar_url, ''),
		       COALESCE(i.issue_type, 'task'), COALESCE(i.priority, 'medium'), COALESCE(i.story_points, 0),
		       i.sprint_id, COALESCE(i.status_column, 'todo'), COALESCE(i.due_date, ''), COALESCE(i.labels, ''),
		       i.reviewer_id, COALESCE(ru.username, ''), COALESCE(ru.avatar_url, ''),
		       COALESCE(i.review_approved, 0), COALESCE(rbu.username, ''), i.review_approved_at
		FROM issues i
		JOIN repositories r ON r.id = i.repo_id
		JOIN users u ON u.id = r.owner_id
		JOIN users pu ON pu.id = i.poster_id
		LEFT JOIN users au ON au.id = i.assignee_id
		LEFT JOIN users ru ON ru.id = i.reviewer_id
		LEFT JOIN users rbu ON rbu.id = i.review_approved_by
		WHERE i.repo_id = ? AND i.is_pull = ?
	`
	args := []any{repoID, isPull}
	if state == "closed" {
		query += ` AND i.is_closed = 1 `
	} else if state == "open" {
		query += ` AND i.is_closed = 0 `
	}
	if strings.TrimSpace(assigneeUsername) != "" {
		query += ` AND au.username = ? `
		args = append(args, strings.TrimSpace(assigneeUsername))
	}
	query += ` ORDER BY i.index_number DESC `

	rows, err := DB.Query(query, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var list []*Issue
	for rows.Next() {
		iss := &Issue{}
		var assigneeID *int64
		var assigneeName, assigneeAvatar string
		var reviewerID *int64
		var reviewerName, reviewerAvatar string
		var reviewApproved int
		var reviewApprovedBy string
		var reviewApprovedAt *time.Time
		if err := rows.Scan(&iss.ID, &iss.RepoID, &iss.RepoOwner, &iss.RepoName, &iss.IndexNumber, &iss.PosterID, &iss.PosterName, &iss.PosterAvatar,
			&iss.Title, &iss.Content, &iss.IsPull, &iss.IsClosed, &iss.ClosedAt, &iss.NumComments, &iss.CreatedAt, &iss.UpdatedAt,
			&assigneeID, &assigneeName, &assigneeAvatar,
			&iss.IssueType, &iss.Priority, &iss.StoryPoints, &iss.SprintID, &iss.StatusColumn, &iss.DueDate, &iss.Labels,
			&reviewerID, &reviewerName, &reviewerAvatar,
			&reviewApproved, &reviewApprovedBy, &reviewApprovedAt); err != nil {
			return nil, err
		}
		iss.AssigneeID = assigneeID
		iss.AssigneeName = assigneeName
		iss.AssigneeAvatar = assigneeAvatar
		iss.ReviewerID = reviewerID
		iss.ReviewerName = reviewerName
		iss.ReviewerAvatar = reviewerAvatar
		iss.ReviewApproved = reviewApproved != 0
		iss.ReviewApprovedBy = reviewApprovedBy
		iss.ReviewApprovedAt = reviewApprovedAt
		list = append(list, iss)
	}
	return list, rows.Err()
}

func UpdateIssueAssignee(issueID int64, assigneeID *int64) error {
	_, err := DB.Exec(`UPDATE issues SET assignee_id = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`, assigneeID, issueID)
	return err
}

// IsEligibleAssignee checks whether a user can be assigned to issues in a repository.
// Only repository owners, direct collaborators, and organization members (if org-owned)
// are eligible assignees.
func IsEligibleAssignee(repo *Repository, user *User) bool {
	if repo == nil || user == nil {
		return false
	}
	// Repository owner is always eligible
	if user.ID == repo.OwnerID {
		return true
	}
	// Direct collaborator check
	var collabsCount int
	_ = DB.QueryRow(`SELECT COUNT(*) FROM collaborators WHERE repo_id = ? AND user_id = ?`, repo.ID, user.ID).Scan(&collabsCount)
	if collabsCount > 0 {
		return true
	}
	// Organization member check if repository belongs to an organization
	var orgID int64
	if err := DB.QueryRow(`SELECT id FROM organizations WHERE name = ? COLLATE NOCASE`, repo.OwnerName).Scan(&orgID); err == nil {
		var memberCount int
		_ = DB.QueryRow(`SELECT COUNT(*) FROM org_members WHERE org_id = ? AND user_id = ?`, orgID, user.ID).Scan(&memberCount)
		if memberCount > 0 {
			return true
		}
	}
	return false
}

// ListRepoAssignees returns all users eligible to be assigned to issues in a repository:
// the repository owner, organization members (if org-owned), and all direct collaborators.
func ListRepoAssignees(repo *Repository) ([]*User, error) {
	if repo == nil {
		return nil, fmt.Errorf("repository is nil")
	}

	query := `
		SELECT DISTINCT u.id, u.username, u.email, u.full_name, u.avatar_url, u.is_admin
		FROM users u
		WHERE u.password_hash != 'disabled'
		  AND (
		    u.id = ?
		    OR u.id IN (SELECT user_id FROM collaborators WHERE repo_id = ?)
	`
	args := []any{repo.OwnerID, repo.ID}

	var orgID int64
	if err := DB.QueryRow(`SELECT id FROM organizations WHERE name = ? COLLATE NOCASE`, repo.OwnerName).Scan(&orgID); err == nil {
		query += ` OR u.id IN (SELECT user_id FROM org_members WHERE org_id = ?)`
		args = append(args, orgID)
	}

	query += `) ORDER BY u.username ASC`

	rows, err := DB.Query(query, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var users []*User
	for rows.Next() {
		u := &User{}
		if err := rows.Scan(&u.ID, &u.Username, &u.Email, &u.FullName, &u.AvatarURL, &u.IsAdmin); err != nil {
			return nil, err
		}
		users = append(users, u)
	}
	return users, rows.Err()
}

func UpdateIssueStatus(issueID int64, closed bool) error {
	var closedAt *time.Time
	if closed {
		now := time.Now()
		closedAt = &now
	}
	_, err := DB.Exec(`
		UPDATE issues SET is_closed = ?, closed_at = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?
	`, closed, closedAt, issueID)
	return err
}

// Comments

func AddComment(issueID, posterID int64, commentType, content string) (*Comment, error) {
	res, err := DB.Exec(`
		INSERT INTO comments (issue_id, poster_id, type, content)
		VALUES (?, ?, ?, ?)
	`, issueID, posterID, commentType, content)
	if err != nil {
		return nil, err
	}
	id, _ := res.LastInsertId()

	u, _ := GetUserByID(posterID)
	posterName := ""
	posterAvatar := ""
	if u != nil {
		posterName = u.Username
		posterAvatar = u.AvatarURL
	}

	return &Comment{
		ID:           id,
		IssueID:      issueID,
		PosterID:     posterID,
		PosterName:   posterName,
		PosterAvatar: posterAvatar,
		Type:         commentType,
		Content:      content,
		CreatedAt:    time.Now(),
		UpdatedAt:    time.Now(),
	}, nil
}

func ListComments(issueID int64) ([]*Comment, error) {
	rows, err := DB.Query(`
		SELECT c.id, c.issue_id, c.poster_id, u.username, u.avatar_url, c.type, c.content, c.created_at, c.updated_at
		FROM comments c
		JOIN users u ON u.id = c.poster_id
		WHERE c.issue_id = ?
		ORDER BY c.created_at ASC
	`, issueID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var list []*Comment
	for rows.Next() {
		c := &Comment{}
		if err := rows.Scan(&c.ID, &c.IssueID, &c.PosterID, &c.PosterName, &c.PosterAvatar, &c.Type, &c.Content, &c.CreatedAt, &c.UpdatedAt); err != nil {
			return nil, err
		}
		list = append(list, c)
	}
	return list, rows.Err()
}

// Pull Requests

func CreatePullRequest(headRepoID, baseRepoID, posterID int64, title, content, headBranch, baseBranch string) (*PullRequest, error) {
	issue, err := CreateIssue(baseRepoID, posterID, title, content, true, nil)
	if err != nil {
		return nil, err
	}

	res, err := DB.Exec(`
		INSERT INTO pull_requests (issue_id, head_repo_id, base_repo_id, head_branch, base_branch)
		VALUES (?, ?, ?, ?, ?)
	`, issue.ID, headRepoID, baseRepoID, headBranch, baseBranch)
	if err != nil {
		return nil, err
	}

	prID, _ := res.LastInsertId()
	return &PullRequest{
		ID:         prID,
		IssueID:    issue.ID,
		Issue:      issue,
		HeadRepoID: headRepoID,
		BaseRepoID: baseRepoID,
		HeadBranch: headBranch,
		BaseBranch: baseBranch,
	}, nil
}

func GetPullRequestByIssueID(issueID int64) (*PullRequest, error) {
	pr := &PullRequest{}
	err := DB.QueryRow(`
		SELECT id, issue_id, head_repo_id, base_repo_id, head_branch, base_branch, merge_base, is_merged, merged_at, merged_by_id, merge_commit_sha
		FROM pull_requests WHERE issue_id = ?
	`, issueID).Scan(&pr.ID, &pr.IssueID, &pr.HeadRepoID, &pr.BaseRepoID, &pr.HeadBranch, &pr.BaseBranch, &pr.MergeBase,
		&pr.IsMerged, &pr.MergedAt, &pr.MergedByID, &pr.MergeCommitSHA)
	if err != nil {
		return nil, err
	}
	iss, err := GetIssueByID(issueID)
	if err == nil {
		pr.Issue = iss
	}
	return pr, nil
}

func MarkPullRequestMerged(prID, mergedByID int64, mergeCommitSHA string) error {
	now := time.Now()
	_, err := DB.Exec(`
		UPDATE pull_requests
		SET is_merged = 1, merged_at = ?, merged_by_id = ?, merge_commit_sha = ?
		WHERE id = ?
	`, now, mergedByID, mergeCommitSHA, prID)
	if err != nil {
		return err
	}

	var issueID int64
	_ = DB.QueryRow(`SELECT issue_id FROM pull_requests WHERE id = ?`, prID).Scan(&issueID)
	if issueID > 0 {
		_ = UpdateIssueStatus(issueID, true)
		_, _ = AddComment(issueID, mergedByID, "merge", fmt.Sprintf("Merged via commit %s", mergeCommitSHA))
	}
	return nil
}

func HasOpenPullForBranch(repoID int64, headBranch string) (bool, error) {
	if DB == nil {
		return false, nil
	}
	var count int
	err := DB.QueryRow(`
		SELECT COUNT(*)
		FROM pull_requests pr
		JOIN issues i ON i.id = pr.issue_id
		WHERE pr.head_repo_id = ? AND pr.head_branch = ? AND i.is_closed = 0 AND pr.is_merged = 0
	`, repoID, headBranch).Scan(&count)
	return count > 0, err
}

// HasMergedPullCoveringCommit reports whether the latest merged PR for headBranch was merged
// at or after commitTime (so squash/rebase merges don't keep showing stale recent-push banners).
func HasMergedPullCoveringCommit(repoID int64, headBranch string, commitTime time.Time) (bool, error) {
	if DB == nil {
		return false, nil
	}
	var mergedAt sql.NullTime
	err := DB.QueryRow(`
		SELECT merged_at
		FROM pull_requests
		WHERE head_repo_id = ? AND head_branch = ? AND is_merged = 1 AND merged_at IS NOT NULL
		ORDER BY id DESC
		LIMIT 1
	`, repoID, headBranch).Scan(&mergedAt)
	if err == sql.ErrNoRows {
		return false, nil
	}
	if err != nil {
		return false, err
	}
	if !mergedAt.Valid {
		return false, nil
	}
	return !mergedAt.Time.Before(commitTime), nil
}

// Pull Request Reviews

func CreatePullReview(issueID, pullID, reviewerID int64, state, content string, comments []PullReviewComment) (*PullReview, error) {
	state = strings.ToUpper(strings.TrimSpace(state))
	if state != "APPROVED" && state != "CHANGES_REQUESTED" && state != "COMMENTED" {
		state = "COMMENTED"
	}
	content = strings.TrimSpace(content)

	res, err := DB.Exec(`
		INSERT INTO pull_reviews (issue_id, pull_id, reviewer_id, state, content)
		VALUES (?, ?, ?, ?, ?)
	`, issueID, pullID, reviewerID, state, content)
	if err != nil {
		return nil, err
	}
	reviewID, _ := res.LastInsertId()

	for _, c := range comments {
		if strings.TrimSpace(c.Content) == "" {
			continue
		}
		line := c.LineNumber
		if line <= 0 {
			line = 1
		}
		_, _ = DB.Exec(`
			INSERT INTO pull_review_comments (review_id, issue_id, user_id, file_path, line_number, diff_hunk, content)
			VALUES (?, ?, ?, ?, ?, ?, ?)
		`, reviewID, issueID, reviewerID, c.FilePath, line, c.DiffHunk, c.Content)
	}

	// Add timeline comment
	actionDesc := "approved these changes"
	if state == "CHANGES_REQUESTED" {
		actionDesc = "requested changes"
	} else if state == "COMMENTED" {
		actionDesc = "left a review"
	}
	timelineContent := actionDesc
	if content != "" {
		timelineContent = fmt.Sprintf("%s\n\n%s", actionDesc, content)
	}
	_, _ = AddComment(issueID, reviewerID, "review", timelineContent)

	return GetPullReviewByID(reviewID)
}

func GetPullReviewByID(id int64) (*PullReview, error) {
	rv := &PullReview{}
	err := DB.QueryRow(`
		SELECT pr.id, pr.issue_id, pr.pull_id, pr.reviewer_id, u.username, pr.state, pr.content, pr.created_at, pr.updated_at
		FROM pull_reviews pr
		JOIN users u ON u.id = pr.reviewer_id
		WHERE pr.id = ?
	`, id).Scan(&rv.ID, &rv.IssueID, &rv.PullID, &rv.ReviewerID, &rv.ReviewerName, &rv.State, &rv.Content, &rv.CreatedAt, &rv.UpdatedAt)
	if err != nil {
		return nil, err
	}
	rv.Comments, _ = GetReviewCommentsByReviewID(rv.ID)
	return rv, nil
}

func GetPullReviews(pullID int64) ([]*PullReview, error) {
	rows, err := DB.Query(`
		SELECT pr.id, pr.issue_id, pr.pull_id, pr.reviewer_id, u.username, pr.state, pr.content, pr.created_at, pr.updated_at
		FROM pull_reviews pr
		JOIN users u ON u.id = pr.reviewer_id
		WHERE pr.pull_id = ?
		ORDER BY pr.created_at ASC
	`, pullID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var reviews []*PullReview
	for rows.Next() {
		rv := &PullReview{}
		if err := rows.Scan(&rv.ID, &rv.IssueID, &rv.PullID, &rv.ReviewerID, &rv.ReviewerName, &rv.State, &rv.Content, &rv.CreatedAt, &rv.UpdatedAt); err == nil {
			rv.Comments, _ = GetReviewCommentsByReviewID(rv.ID)
			reviews = append(reviews, rv)
		}
	}
	return reviews, nil
}

func CreatePullReviewComment(issueID, pullID, reviewID, userID int64, filePath string, lineNumber int, diffHunk, content string) (*PullReviewComment, error) {
	content = strings.TrimSpace(content)
	if content == "" {
		return nil, fmt.Errorf("comment content cannot be empty")
	}
	if lineNumber <= 0 {
		lineNumber = 1
	}

	var revIDArg any
	if reviewID > 0 {
		revIDArg = reviewID
	}

	res, err := DB.Exec(`
		INSERT INTO pull_review_comments (review_id, issue_id, user_id, file_path, line_number, diff_hunk, content)
		VALUES (?, ?, ?, ?, ?, ?, ?)
	`, revIDArg, issueID, userID, filePath, lineNumber, diffHunk, content)
	if err != nil {
		return nil, err
	}
	cID, _ := res.LastInsertId()

	u, _ := GetUserByID(userID)
	userName := "User"
	if u != nil {
		userName = u.Username
	}

	return &PullReviewComment{
		ID:         cID,
		ReviewID:   reviewID,
		IssueID:    issueID,
		UserID:     userID,
		UserName:   userName,
		FilePath:   filePath,
		LineNumber: lineNumber,
		DiffHunk:   diffHunk,
		Content:    content,
		CreatedAt:  time.Now(),
	}, nil
}

func GetPullReviewComments(issueID int64) ([]*PullReviewComment, error) {
	rows, err := DB.Query(`
		SELECT prc.id, COALESCE(prc.review_id, 0), prc.issue_id, prc.user_id, u.username, prc.file_path, prc.line_number, prc.diff_hunk, prc.content, prc.created_at
		FROM pull_review_comments prc
		JOIN users u ON u.id = prc.user_id
		WHERE prc.issue_id = ?
		ORDER BY prc.created_at ASC
	`, issueID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var comments []*PullReviewComment
	for rows.Next() {
		c := &PullReviewComment{}
		if err := rows.Scan(&c.ID, &c.ReviewID, &c.IssueID, &c.UserID, &c.UserName, &c.FilePath, &c.LineNumber, &c.DiffHunk, &c.Content, &c.CreatedAt); err == nil {
			comments = append(comments, c)
		}
	}
	return comments, nil
}

func GetReviewCommentsByReviewID(reviewID int64) ([]PullReviewComment, error) {
	rows, err := DB.Query(`
		SELECT prc.id, COALESCE(prc.review_id, 0), prc.issue_id, prc.user_id, u.username, prc.file_path, prc.line_number, prc.diff_hunk, prc.content, prc.created_at
		FROM pull_review_comments prc
		JOIN users u ON u.id = prc.user_id
		WHERE prc.review_id = ?
		ORDER BY prc.created_at ASC
	`, reviewID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var comments []PullReviewComment
	for rows.Next() {
		var c PullReviewComment
		if err := rows.Scan(&c.ID, &c.ReviewID, &c.IssueID, &c.UserID, &c.UserName, &c.FilePath, &c.LineNumber, &c.DiffHunk, &c.Content, &c.CreatedAt); err == nil {
			comments = append(comments, c)
		}
	}
	return comments, nil
}

// Activity Methods

func CreateActivity(userID int64, username string, repoID *int64, repoName, opType, content string) {
	_, _ = DB.Exec(`
		INSERT INTO activities (user_id, repo_id, op_type, content)
		VALUES (?, ?, ?, ?)
	`, userID, repoID, opType, content)
}

func ListActivities(limit int) ([]*Activity, error) {
	rows, err := DB.Query(`
		SELECT a.id, a.user_id, u.username, a.repo_id, COALESCE(r.name, ''), a.op_type, a.content, a.created_at
		FROM activities a
		JOIN users u ON u.id = a.user_id
		LEFT JOIN repositories r ON r.id = a.repo_id
		ORDER BY a.created_at DESC LIMIT ?
	`, limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	list := []*Activity{}
	for rows.Next() {
		act := &Activity{}
		if err := rows.Scan(&act.ID, &act.UserID, &act.Username, &act.RepoID, &act.RepoName, &act.OpType, &act.Content, &act.CreatedAt); err != nil {
			return nil, err
		}
		list = append(list, act)
	}
	return list, rows.Err()
}

func ListUserActivities(userID int64, limit int) ([]*Activity, error) {
	if limit <= 0 {
		limit = 30
	}
	rows, err := DB.Query(`
		SELECT a.id, a.user_id, u.username, a.repo_id, COALESCE(r.name, ''), a.op_type, a.content, a.created_at
		FROM activities a
		JOIN users u ON u.id = a.user_id
		LEFT JOIN repositories r ON r.id = a.repo_id
		WHERE a.user_id = ?
		ORDER BY a.created_at DESC LIMIT ?
	`, userID, limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	list := []*Activity{}
	for rows.Next() {
		act := &Activity{}
		if err := rows.Scan(&act.ID, &act.UserID, &act.Username, &act.RepoID, &act.RepoName, &act.OpType, &act.Content, &act.CreatedAt); err != nil {
			return nil, err
		}
		list = append(list, act)
	}
	return list, rows.Err()
}

// Collaborator Methods

func AddCollaborator(repoID, userID int64, mode string) error {
	mode = strings.ToLower(strings.TrimSpace(mode))
	if mode == "" {
		mode = "write"
	}
	if !IsValidRepoRole(mode) {
		return fmt.Errorf("invalid collaborator mode '%s': must be view_only, read, write, or admin", mode)
	}
	_, err := DB.Exec(`
		INSERT INTO collaborators (repo_id, user_id, mode)
		VALUES (?, ?, ?)
		ON CONFLICT(repo_id, user_id) DO UPDATE SET mode = excluded.mode
	`, repoID, userID, mode)
	return err
}

func RemoveCollaborator(repoID, userID int64) error {
	_, err := DB.Exec(`DELETE FROM collaborators WHERE repo_id = ? AND user_id = ?`, repoID, userID)
	return err
}

func ListCollaborators(repoID int64) ([]CollaboratorUser, error) {
	rows, err := DB.Query(`
		SELECT u.id, u.username, u.email, u.full_name, u.avatar_url, c.mode, c.created_at
		FROM collaborators c
		JOIN users u ON c.user_id = u.id
		WHERE c.repo_id = ?
		ORDER BY c.created_at ASC
	`, repoID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var result []CollaboratorUser
	for rows.Next() {
		var c CollaboratorUser
		if err := rows.Scan(&c.UserID, &c.Username, &c.Email, &c.FullName, &c.AvatarURL, &c.Mode, &c.CreatedAt); err != nil {
			return nil, err
		}
		result = append(result, c)
	}
	return result, nil
}

// Organization Methods

func CreateOrganization(name, fullName, description, location, website string, creatorID int64) (*Organization, error) {
	name = strings.TrimSpace(name)
	if name == "" {
		return nil, fmt.Errorf("organization name is required")
	}

	var userExists int
	_ = DB.QueryRow(`SELECT COUNT(*) FROM users WHERE username = ? COLLATE NOCASE`, name).Scan(&userExists)
	if userExists > 0 {
		return nil, fmt.Errorf("name '%s' is already taken", name)
	}

	tx, err := DB.Begin()
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()

	orgEmail := fmt.Sprintf("%s@org.progit.local", strings.ToLower(name))
	_, err = tx.Exec(`
		INSERT INTO users (username, email, password_hash, full_name, is_admin)
		VALUES (?, ?, 'disabled', ?, 0)
	`, name, orgEmail, fullName)
	if err != nil {
		return nil, fmt.Errorf("create organization account stub: %w", err)
	}

	res, err := tx.Exec(`
		INSERT INTO organizations (name, full_name, description, location, website)
		VALUES (?, ?, ?, ?, ?)
	`, name, fullName, description, location, website)
	if err != nil {
		return nil, fmt.Errorf("create organization: %w", err)
	}
	orgID, _ := res.LastInsertId()

	_, err = tx.Exec(`
		INSERT INTO org_members (org_id, user_id, role)
		VALUES (?, ?, 'owner')
	`, orgID, creatorID)
	if err != nil {
		return nil, fmt.Errorf("add org owner: %w", err)
	}

	_, err = tx.Exec(`
		INSERT INTO teams (org_id, name, description, permission)
		VALUES (?, 'Owners', 'Organization Administrators with full access', 'admin')
	`, orgID)
	if err != nil {
		return nil, fmt.Errorf("create owners team: %w", err)
	}

	if err := tx.Commit(); err != nil {
		return nil, err
	}

	return GetOrgByID(orgID)
}

func GetOrgByID(id int64) (*Organization, error) {
	org := &Organization{}
	err := DB.QueryRow(`
		SELECT id, name, full_name, description, avatar_url, location, website, max_repo_creation, created_at, updated_at
		FROM organizations WHERE id = ?
	`, id).Scan(&org.ID, &org.Name, &org.FullName, &org.Description, &org.AvatarURL, &org.Location, &org.Website, &org.MaxRepoCreation, &org.CreatedAt, &org.UpdatedAt)
	if err != nil {
		return nil, err
	}
	_ = DB.QueryRow(`SELECT COUNT(*) FROM org_members WHERE org_id = ?`, org.ID).Scan(&org.NumMembers)
	_ = DB.QueryRow(`SELECT COUNT(*) FROM repositories WHERE owner_name = ? COLLATE NOCASE`, org.Name).Scan(&org.NumRepos)
	_ = DB.QueryRow(`SELECT COUNT(*) FROM teams WHERE org_id = ?`, org.ID).Scan(&org.NumTeams)
	return org, nil
}

func GetOrgByName(name string) (*Organization, error) {
	org := &Organization{}
	err := DB.QueryRow(`
		SELECT id, name, full_name, description, avatar_url, location, website, max_repo_creation, created_at, updated_at
		FROM organizations WHERE name = ? COLLATE NOCASE
	`, strings.TrimSpace(name)).Scan(&org.ID, &org.Name, &org.FullName, &org.Description, &org.AvatarURL, &org.Location, &org.Website, &org.MaxRepoCreation, &org.CreatedAt, &org.UpdatedAt)
	if err != nil {
		return nil, err
	}
	_ = DB.QueryRow(`SELECT COUNT(*) FROM org_members WHERE org_id = ?`, org.ID).Scan(&org.NumMembers)
	_ = DB.QueryRow(`SELECT COUNT(*) FROM repositories WHERE owner_name = ? COLLATE NOCASE`, org.Name).Scan(&org.NumRepos)
	_ = DB.QueryRow(`SELECT COUNT(*) FROM teams WHERE org_id = ?`, org.ID).Scan(&org.NumTeams)
	return org, nil
}

func UpdateOrganization(orgID int64, fullName, description, location, website, avatarURL string) (*Organization, error) {
	tx, err := DB.Begin()
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()

	var orgName string
	if err := tx.QueryRow(`SELECT name FROM organizations WHERE id = ?`, orgID).Scan(&orgName); err != nil {
		return nil, err
	}

	_, err = tx.Exec(`
		UPDATE organizations
		SET full_name = ?, description = ?, location = ?, website = ?, avatar_url = ?, updated_at = CURRENT_TIMESTAMP
		WHERE id = ?
	`, strings.TrimSpace(fullName), strings.TrimSpace(description), strings.TrimSpace(location), strings.TrimSpace(website), strings.TrimSpace(avatarURL), orgID)
	if err != nil {
		return nil, fmt.Errorf("update organization: %w", err)
	}

	// Synchronize full_name in corresponding user account stub if present
	_, _ = tx.Exec(`UPDATE users SET full_name = ? WHERE username = ? COLLATE NOCASE`, strings.TrimSpace(fullName), orgName)

	if err := tx.Commit(); err != nil {
		return nil, err
	}

	return GetOrgByID(orgID)
}

func DeleteOrganization(orgID int64) (string, error) {
	var orgName string
	if err := DB.QueryRow(`SELECT name FROM organizations WHERE id = ?`, orgID).Scan(&orgName); err != nil {
		return "", err
	}

	// Delete all repositories owned by the organization
	rows, err := DB.Query(`SELECT id FROM repositories WHERE owner_name = ? COLLATE NOCASE`, orgName)
	if err == nil {
		var repoIDs []int64
		for rows.Next() {
			var rid int64
			if err := rows.Scan(&rid); err == nil {
				repoIDs = append(repoIDs, rid)
			}
		}
		rows.Close()
		for _, rid := range repoIDs {
			_ = DeleteRepository(rid)
		}
	}

	_, _ = DB.Exec(`DELETE FROM sprints WHERE org_id = ?`, orgID)
	_, _ = DB.Exec(`DELETE FROM team_members WHERE team_id IN (SELECT id FROM teams WHERE org_id = ?)`, orgID)
	_, _ = DB.Exec(`DELETE FROM teams WHERE org_id = ?`, orgID)
	_, _ = DB.Exec(`DELETE FROM org_members WHERE org_id = ?`, orgID)
	if _, err := DB.Exec(`DELETE FROM organizations WHERE id = ?`, orgID); err != nil {
		return "", fmt.Errorf("delete organization: %w", err)
	}
	_, _ = DB.Exec(`DELETE FROM users WHERE username = ? COLLATE NOCASE`, orgName)
	return orgName, nil
}

func ListUserOrganizations(userID int64) ([]Organization, error) {
	rows, err := DB.Query(`
		SELECT o.id, o.name, o.full_name, o.description, o.avatar_url, o.location, o.website, o.created_at, o.updated_at
		FROM organizations o
		JOIN org_members om ON o.id = om.org_id
		WHERE om.user_id = ?
		ORDER BY o.name ASC
	`, userID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var list []Organization
	for rows.Next() {
		var o Organization
		if err := rows.Scan(&o.ID, &o.Name, &o.FullName, &o.Description, &o.AvatarURL, &o.Location, &o.Website, &o.CreatedAt, &o.UpdatedAt); err != nil {
			return nil, err
		}
		_ = DB.QueryRow(`SELECT COUNT(*) FROM org_members WHERE org_id = ?`, o.ID).Scan(&o.NumMembers)
		_ = DB.QueryRow(`SELECT COUNT(*) FROM repositories WHERE owner_name = ? COLLATE NOCASE`, o.Name).Scan(&o.NumRepos)
		list = append(list, o)
	}
	return list, nil
}


func ListAllOrganizations() ([]Organization, error) {
	rows, err := DB.Query(`
		SELECT id, name, full_name, description, avatar_url, location, website, created_at, updated_at
		FROM organizations
		ORDER BY name ASC
	`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var list []Organization
	for rows.Next() {
		var o Organization
		if err := rows.Scan(&o.ID, &o.Name, &o.FullName, &o.Description, &o.AvatarURL, &o.Location, &o.Website, &o.CreatedAt, &o.UpdatedAt); err != nil {
			return nil, err
		}
		_ = DB.QueryRow(`SELECT COUNT(*) FROM org_members WHERE org_id = ?`, o.ID).Scan(&o.NumMembers)
		_ = DB.QueryRow(`SELECT COUNT(*) FROM repositories WHERE owner_name = ? COLLATE NOCASE`, o.Name).Scan(&o.NumRepos)
		list = append(list, o)
	}
	return list, nil
}


func AddOrgMember(orgID, userID int64, role string) error {
	if role == "" {
		role = "member"
	}
	_, err := DB.Exec(`
		INSERT INTO org_members (org_id, user_id, role)
		VALUES (?, ?, ?)
		ON CONFLICT(org_id, user_id) DO UPDATE SET role = excluded.role
	`, orgID, userID, role)
	return err
}

func RemoveOrgMember(orgID, userID int64) error {
	_, err := DB.Exec(`DELETE FROM org_members WHERE org_id = ? AND user_id = ?`, orgID, userID)
	return err
}

func ListOrgMembers(orgID int64) ([]OrgMember, error) {
	rows, err := DB.Query(`
		SELECT om.org_id, om.user_id, u.username, u.full_name, u.email, u.avatar_url, om.role, om.created_at
		FROM org_members om
		JOIN users u ON om.user_id = u.id
		WHERE om.org_id = ?
		ORDER BY om.role DESC, u.username ASC
	`, orgID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var members []OrgMember
	for rows.Next() {
		var m OrgMember
		if err := rows.Scan(&m.OrgID, &m.UserID, &m.Username, &m.FullName, &m.Email, &m.AvatarURL, &m.Role, &m.CreatedAt); err != nil {
			return nil, err
		}
		members = append(members, m)
	}
	return members, nil
}

func IsOrgMember(orgID, userID int64) bool {
	if DB == nil || userID <= 0 {
		return false
	}
	var cnt int
	_ = DB.QueryRow(`SELECT COUNT(*) FROM org_members WHERE org_id = ? AND user_id = ?`, orgID, userID).Scan(&cnt)
	return cnt > 0
}

func IsOrgAdmin(orgID, userID int64) bool {
	var role string
	err := DB.QueryRow(`SELECT role FROM org_members WHERE org_id = ? AND user_id = ?`, orgID, userID).Scan(&role)
	if err == nil && (role == "owner" || role == "admin") {
		return true
	}
	// Fallback: If only 1 member exists in the organization, treat that member as admin
	var memberCount int
	_ = DB.QueryRow(`SELECT COUNT(*) FROM org_members WHERE org_id = ?`, orgID).Scan(&memberCount)
	if memberCount <= 1 {
		var singleUserID int64
		if err := DB.QueryRow(`SELECT user_id FROM org_members WHERE org_id = ? LIMIT 1`, orgID).Scan(&singleUserID); err == nil && singleUserID == userID {
			return true
		}
	}
	return false
}

func CreateTeam(orgID int64, name, description, permission string) (*Team, error) {
	name = strings.TrimSpace(name)
	if name == "" {
		return nil, fmt.Errorf("team name required")
	}
	permission = strings.ToLower(strings.TrimSpace(permission))
	if permission == "" {
		permission = "write"
	}
	if !IsValidRepoRole(permission) {
		return nil, fmt.Errorf("invalid team permission '%s': must be view_only, read, write, or admin", permission)
	}
	res, err := DB.Exec(`
		INSERT INTO teams (org_id, name, description, permission)
		VALUES (?, ?, ?, ?)
	`, orgID, name, description, permission)
	if err != nil {
		return nil, err
	}
	id, _ := res.LastInsertId()
	return &Team{
		ID:          id,
		OrgID:       orgID,
		Name:        name,
		Description: description,
		Permission:  permission,
		CreatedAt:   time.Now(),
	}, nil
}

func ListTeams(orgID int64) ([]Team, error) {
	rows, err := DB.Query(`
		SELECT id, org_id, name, description, permission, created_at
		FROM teams
		WHERE org_id = ?
		ORDER BY name ASC
	`, orgID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var teams []Team
	for rows.Next() {
		var t Team
		if err := rows.Scan(&t.ID, &t.OrgID, &t.Name, &t.Description, &t.Permission, &t.CreatedAt); err != nil {
			return nil, err
		}
		_ = DB.QueryRow(`SELECT COUNT(*) FROM team_members WHERE team_id = ?`, t.ID).Scan(&t.NumMembers)
		teams = append(teams, t)
	}
	return teams, nil
}

func AddTeamMember(teamID, userID int64) error {
	_, err := DB.Exec(`
		INSERT OR IGNORE INTO team_members (team_id, user_id)
		VALUES (?, ?)
	`, teamID, userID)
	return err
}

func RemoveTeamMember(teamID, userID int64) error {
	_, err := DB.Exec(`DELETE FROM team_members WHERE team_id = ? AND user_id = ?`, teamID, userID)
	return err
}

// Project Methods

func CreateProject(repoID, creatorID int64, title, description string) (*Project, error) {
	title = strings.TrimSpace(title)
	if title == "" {
		return nil, fmt.Errorf("project title is required")
	}

	tx, err := DB.Begin()
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()

	res, err := tx.Exec(`
		INSERT INTO projects (repo_id, title, description, creator_id)
		VALUES (?, ?, ?, ?)
	`, repoID, title, description, creatorID)
	if err != nil {
		return nil, err
	}
	projectID, _ := res.LastInsertId()

	defaultCols := []string{"To do", "In progress", "Done"}
	for i, col := range defaultCols {
		_, err := tx.Exec(`
			INSERT INTO project_columns (project_id, title, order_num)
			VALUES (?, ?, ?)
		`, projectID, col, i+1)
		if err != nil {
			return nil, err
		}
	}

	if err := tx.Commit(); err != nil {
		return nil, err
	}

	return GetProjectByID(projectID)
}

func GetProjectByID(id int64) (*Project, error) {
	p := &Project{}
	err := DB.QueryRow(`
		SELECT p.id, p.repo_id, p.title, p.description, p.is_closed, p.creator_id, u.username, p.created_at, p.updated_at
		FROM projects p
		JOIN users u ON p.creator_id = u.id
		WHERE p.id = ?
	`, id).Scan(&p.ID, &p.RepoID, &p.Title, &p.Description, &p.IsClosed, &p.CreatorID, &p.CreatorName, &p.CreatedAt, &p.UpdatedAt)
	if err != nil {
		return nil, err
	}

	cols, err := ListProjectColumns(p.ID)
	if err == nil {
		p.Columns = cols
	}

	_ = DB.QueryRow(`SELECT COUNT(*) FROM project_cards WHERE project_id = ?`, p.ID).Scan(&p.TotalCards)
	_ = DB.QueryRow(`
		SELECT COUNT(*) FROM project_cards pc
		JOIN project_columns col ON pc.column_id = col.id
		WHERE pc.project_id = ? AND (
			LOWER(TRIM(col.title)) IN ('done', 'completed', 'finished', 'closed')
			OR col.order_num = (SELECT MAX(order_num) FROM project_columns WHERE project_id = pc.project_id)
		)
	`, p.ID).Scan(&p.DoneCards)

	return p, nil
}

func ListRepoProjects(repoID int64) ([]Project, error) {
	rows, err := DB.Query(`
		SELECT p.id, p.repo_id, p.title, p.description, p.is_closed, p.creator_id, u.username, p.created_at, p.updated_at
		FROM projects p
		JOIN users u ON p.creator_id = u.id
		WHERE p.repo_id = ?
		ORDER BY p.is_closed ASC, p.created_at DESC
	`, repoID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var projects []Project
	for rows.Next() {
		var p Project
		if err := rows.Scan(&p.ID, &p.RepoID, &p.Title, &p.Description, &p.IsClosed, &p.CreatorID, &p.CreatorName, &p.CreatedAt, &p.UpdatedAt); err != nil {
			return nil, err
		}
		_ = DB.QueryRow(`SELECT COUNT(*) FROM project_cards WHERE project_id = ?`, p.ID).Scan(&p.TotalCards)
		_ = DB.QueryRow(`
			SELECT COUNT(*) FROM project_cards pc
			JOIN project_columns col ON pc.column_id = col.id
			WHERE pc.project_id = ? AND (
				LOWER(TRIM(col.title)) IN ('done', 'completed', 'finished', 'closed')
				OR col.order_num = (SELECT MAX(order_num) FROM project_columns WHERE project_id = pc.project_id)
			)
		`, p.ID).Scan(&p.DoneCards)
		projects = append(projects, p)
	}
	return projects, nil
}

func UpdateProject(id int64, title, description string, isClosed bool) error {
	_, err := DB.Exec(`
		UPDATE projects SET title = ?, description = ?, is_closed = ?, updated_at = CURRENT_TIMESTAMP
		WHERE id = ?
	`, title, description, isClosed, id)
	return err
}

func DeleteProject(id int64) error {
	_, err := DB.Exec(`DELETE FROM projects WHERE id = ?`, id)
	return err
}

func ListProjectColumns(projectID int64) ([]ProjectColumn, error) {
	rows, err := DB.Query(`
		SELECT id, project_id, title, order_num, created_at
		FROM project_columns
		WHERE project_id = ?
		ORDER BY order_num ASC, id ASC
	`, projectID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var cols []ProjectColumn
	for rows.Next() {
		var c ProjectColumn
		if err := rows.Scan(&c.ID, &c.ProjectID, &c.Title, &c.OrderNum, &c.CreatedAt); err != nil {
			return nil, err
		}
		cards, _ := ListColumnCards(c.ID)
		c.Cards = cards
		cols = append(cols, c)
	}
	return cols, nil
}

func CreateProjectColumn(projectID int64, title string, orderNum int) (*ProjectColumn, error) {
	title = strings.TrimSpace(title)
	if title == "" {
		return nil, fmt.Errorf("column title is required")
	}
	res, err := DB.Exec(`
		INSERT INTO project_columns (project_id, title, order_num)
		VALUES (?, ?, ?)
	`, projectID, title, orderNum)
	if err != nil {
		return nil, err
	}
	id, _ := res.LastInsertId()
	return &ProjectColumn{
		ID:        id,
		ProjectID: projectID,
		Title:     title,
		OrderNum:  orderNum,
		CreatedAt: time.Now(),
	}, nil
}

func UpdateProjectColumn(columnID int64, title string, orderNum int) error {
	title = strings.TrimSpace(title)
	if title == "" {
		return fmt.Errorf("column title is required")
	}
	_, err := DB.Exec(`UPDATE project_columns SET title = ?, order_num = ? WHERE id = ?`, title, orderNum, columnID)
	return err
}

func DeleteProjectColumn(columnID int64) error {
	_, err := DB.Exec(`DELETE FROM project_columns WHERE id = ?`, columnID)
	return err
}

func ListColumnCards(columnID int64) ([]ProjectCard, error) {
	rows, err := DB.Query(`
		SELECT pc.id, pc.column_id, pc.project_id, pc.issue_id, pc.content, pc.order_num, pc.creator_id, u.username, pc.created_at, pc.updated_at
		FROM project_cards pc
		JOIN users u ON pc.creator_id = u.id
		WHERE pc.column_id = ?
		ORDER BY pc.order_num ASC, pc.id ASC
	`, columnID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var cards []ProjectCard
	for rows.Next() {
		var c ProjectCard
		if err := rows.Scan(&c.ID, &c.ColumnID, &c.ProjectID, &c.IssueID, &c.Content, &c.OrderNum, &c.CreatorID, &c.CreatorName, &c.CreatedAt, &c.UpdatedAt); err != nil {
			return nil, err
		}
		if c.IssueID != nil {
			issue, _ := GetIssueByID(*c.IssueID)
			c.Issue = issue
		}
		cards = append(cards, c)
	}
	return cards, nil
}

func CreateProjectCard(projectID, columnID, creatorID int64, issueID *int64, content string, orderNum int) (*ProjectCard, error) {
	res, err := DB.Exec(`
		INSERT INTO project_cards (project_id, column_id, creator_id, issue_id, content, order_num)
		VALUES (?, ?, ?, ?, ?, ?)
	`, projectID, columnID, creatorID, issueID, content, orderNum)
	if err != nil {
		return nil, err
	}
	cardID, _ := res.LastInsertId()
	c := &ProjectCard{
		ID:        cardID,
		ProjectID: projectID,
		ColumnID:  columnID,
		CreatorID: creatorID,
		IssueID:   issueID,
		Content:   content,
		OrderNum:  orderNum,
		CreatedAt: time.Now(),
		UpdatedAt: time.Now(),
	}
	if issueID != nil {
		c.Issue, _ = GetIssueByID(*issueID)
	}
	return c, nil
}

func MoveProjectCard(cardID, targetColumnID int64, orderNum int) error {
	_, err := DB.Exec(`
		UPDATE project_cards
		SET column_id = ?, order_num = ?, updated_at = CURRENT_TIMESTAMP
		WHERE id = ?
	`, targetColumnID, orderNum, cardID)
	return err
}

func UpdateProjectCard(cardID int64, columnID *int64, orderNum *int, content *string) error {
	query := `UPDATE project_cards SET updated_at = CURRENT_TIMESTAMP`
	var args []any
	if columnID != nil {
		query += `, column_id = ?`
		args = append(args, *columnID)
	}
	if orderNum != nil {
		query += `, order_num = ?`
		args = append(args, *orderNum)
	}
	if content != nil {
		query += `, content = ?`
		args = append(args, *content)
	}
	query += ` WHERE id = ?`
	args = append(args, cardID)
	_, err := DB.Exec(query, args...)
	return err
}

func DeleteProjectCard(cardID int64) error {
	_, err := DB.Exec(`DELETE FROM project_cards WHERE id = ?`, cardID)
	return err
}

// Message Methods (Send Messages to Developers)

func SendMessage(senderID, recipientID int64, subject, content string) (*Message, error) {
	subject = strings.TrimSpace(subject)
	content = strings.TrimSpace(content)
	if content == "" {
		return nil, fmt.Errorf("message content cannot be empty")
	}

	res, err := DB.Exec(`
		INSERT INTO messages (sender_id, recipient_id, subject, content, status)
		VALUES (?, ?, ?, ?, 'pending')
	`, senderID, recipientID, subject, content)
	if err != nil {
		return nil, err
	}
	msgID, _ := res.LastInsertId()
	return GetMessageByID(msgID, senderID)
}

func CreateInvitationMessage(senderID, recipientID int64, subject, content, inviteType string, targetID int64, role string) (*Message, error) {
	var existingID int64
	err := DB.QueryRow(`
		SELECT id FROM messages
		WHERE recipient_id = ? AND invite_type = ? AND invite_target_id = ? AND status = 'pending'
		LIMIT 1
	`, recipientID, inviteType, targetID).Scan(&existingID)
	if err == nil && existingID > 0 {
		_, err = DB.Exec(`
			UPDATE messages
			SET sender_id = ?, subject = ?, content = ?, invite_role = ?, is_read = 0, read_at = NULL, created_at = CURRENT_TIMESTAMP
			WHERE id = ?
		`, senderID, subject, content, role, existingID)
		if err != nil {
			return nil, err
		}
		return GetMessageByID(existingID, senderID)
	}

	res, err := DB.Exec(`
		INSERT INTO messages (sender_id, recipient_id, subject, content, status, invite_type, invite_target_id, invite_role, is_read)
		VALUES (?, ?, ?, ?, 'pending', ?, ?, ?, 0)
	`, senderID, recipientID, subject, content, inviteType, targetID, role)
	if err != nil {
		return nil, err
	}
	id, _ := res.LastInsertId()
	return GetMessageByID(id, senderID)
}

func ListInboxMessages(userID int64) ([]Message, error) {
	rows, err := DB.Query(`
		SELECT m.id, m.sender_id, su.username, su.full_name, su.avatar_url,
		       m.recipient_id, ru.username, ru.full_name, ru.avatar_url,
		       m.subject, m.content, m.status, COALESCE(m.invite_type, ''), COALESCE(m.invite_target_id, 0), COALESCE(m.invite_role, ''), m.is_read, m.read_at, m.created_at
		FROM messages m
		JOIN users su ON su.id = m.sender_id
		JOIN users ru ON ru.id = m.recipient_id
		WHERE m.recipient_id = ?
		ORDER BY m.created_at DESC
	`, userID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var list []Message
	for rows.Next() {
		var m Message
		if err := rows.Scan(&m.ID, &m.SenderID, &m.SenderUsername, &m.SenderFullName, &m.SenderAvatarURL,
			&m.RecipientID, &m.RecipientUsername, &m.RecipientFullName, &m.RecipientAvatarURL,
			&m.Subject, &m.Content, &m.Status, &m.InviteType, &m.InviteTargetID, &m.InviteRole, &m.IsRead, &m.ReadAt, &m.CreatedAt); err != nil {
			return nil, err
		}
		list = append(list, m)
	}
	return list, nil
}


func ListSentMessages(userID int64) ([]Message, error) {
	rows, err := DB.Query(`
		SELECT m.id, m.sender_id, su.username, su.full_name, su.avatar_url,
		       m.recipient_id, ru.username, ru.full_name, ru.avatar_url,
		       m.subject, m.content, m.status, COALESCE(m.invite_type, ''), COALESCE(m.invite_target_id, 0), COALESCE(m.invite_role, ''), m.is_read, m.read_at, m.created_at
		FROM messages m
		JOIN users su ON su.id = m.sender_id
		JOIN users ru ON ru.id = m.recipient_id
		WHERE m.sender_id = ?
		ORDER BY m.created_at DESC
	`, userID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var list []Message
	for rows.Next() {
		var m Message
		if err := rows.Scan(&m.ID, &m.SenderID, &m.SenderUsername, &m.SenderFullName, &m.SenderAvatarURL,
			&m.RecipientID, &m.RecipientUsername, &m.RecipientFullName, &m.RecipientAvatarURL,
			&m.Subject, &m.Content, &m.Status, &m.InviteType, &m.InviteTargetID, &m.InviteRole, &m.IsRead, &m.ReadAt, &m.CreatedAt); err != nil {
			return nil, err
		}
		list = append(list, m)
	}
	return list, nil
}


func GetMessageByID(messageID, userID int64) (*Message, error) {
	var m Message
	err := DB.QueryRow(`
		SELECT m.id, m.sender_id, su.username, su.full_name, su.avatar_url,
		       m.recipient_id, ru.username, ru.full_name, ru.avatar_url,
		       m.subject, m.content, m.status, COALESCE(m.invite_type, ''), COALESCE(m.invite_target_id, 0), COALESCE(m.invite_role, ''), m.is_read, m.read_at, m.created_at
		FROM messages m
		JOIN users su ON su.id = m.sender_id
		JOIN users ru ON ru.id = m.recipient_id
		WHERE m.id = ? AND (m.sender_id = ? OR m.recipient_id = ?)
	`, messageID, userID, userID).Scan(&m.ID, &m.SenderID, &m.SenderUsername, &m.SenderFullName, &m.SenderAvatarURL,
		&m.RecipientID, &m.RecipientUsername, &m.RecipientFullName, &m.RecipientAvatarURL,
		&m.Subject, &m.Content, &m.Status, &m.InviteType, &m.InviteTargetID, &m.InviteRole, &m.IsRead, &m.ReadAt, &m.CreatedAt)
	if err != nil {
		return nil, err
	}

	// Auto mark as read if recipient is accessing
	if m.RecipientID == userID && !m.IsRead {
		_ = MarkMessageRead(messageID, userID)
		m.IsRead = true
		now := time.Now()
		m.ReadAt = &now
	}

	return &m, nil
}

func AcceptMessage(messageID, recipientID int64) (*Message, error) {
	msg, err := GetMessageByID(messageID, recipientID)
	if err != nil || msg == nil || msg.RecipientID != recipientID {
		return nil, fmt.Errorf("message not found or unauthorized")
	}
	if msg.Status == "rejected" {
		return nil, fmt.Errorf("cannot accept a declined invitation")
	}
	if msg.Status != "accepted" {
		res, err := DB.Exec(`
			UPDATE messages SET status = 'accepted'
			WHERE id = ? AND recipient_id = ?
		`, messageID, recipientID)
		if err != nil {
			return nil, err
		}
		rowsAff, _ := res.RowsAffected()
		if rowsAff == 0 {
			return nil, fmt.Errorf("message not found or unauthorized")
		}

		switch msg.InviteType {
		case "org_invite":
			if msg.InviteTargetID > 0 {
				role := msg.InviteRole
				if role == "" {
					role = "member"
				}
				if err := AddOrgMember(msg.InviteTargetID, recipientID, role); err != nil {
					return nil, err
				}
				CreateActivity(recipientID, msg.RecipientUsername, nil, "", "org_invite_accepted", fmt.Sprintf("Accepted invitation to join organization (%s)", msg.Subject))
			}
		case "repo_invite":
			if msg.InviteTargetID > 0 {
				mode := msg.InviteRole
				if mode == "" {
					mode = "write"
				}
				if err := AddCollaborator(msg.InviteTargetID, recipientID, mode); err != nil {
					return nil, err
				}
				repoID := msg.InviteTargetID
				CreateActivity(recipientID, msg.RecipientUsername, &repoID, "", "repo_invite_accepted", fmt.Sprintf("Accepted invitation to collaborate (%s)", msg.Subject))
			}
		}
	}
	return GetMessageByID(messageID, recipientID)
}

func RejectMessage(messageID, recipientID int64) (*Message, error) {
	msg, err := GetMessageByID(messageID, recipientID)
	if err != nil || msg == nil {
		return nil, fmt.Errorf("message not found or unauthorized")
	}

	_, err = DB.Exec(`
		UPDATE messages SET status = 'rejected'
		WHERE id = ? AND recipient_id = ?
	`, messageID, recipientID)
	if err != nil {
		return nil, err
	}

	msg.Status = "rejected"

	// Create rejection notification & system notice for sender
	declineContent := fmt.Sprintf("Your direct message request regarding \"%s\" was declined by @%s. Further replies are blocked.", msg.Subject, msg.RecipientUsername)
	_, _ = DB.Exec(`
		INSERT INTO messages (sender_id, recipient_id, subject, content, status, is_read)
		VALUES (?, ?, ?, ?, 'rejected', 0)
	`, recipientID, msg.SenderID, "Declined: "+msg.Subject, declineContent)

	CreateActivity(recipientID, msg.RecipientUsername, nil, "", "message_declined", fmt.Sprintf("Declined message request from @%s", msg.SenderUsername))

	return msg, nil
}

func MarkMessageRead(messageID, recipientID int64) error {
	_, err := DB.Exec(`
		UPDATE messages SET is_read = 1, read_at = CURRENT_TIMESTAMP
		WHERE id = ? AND recipient_id = ?
	`, messageID, recipientID)
	return err
}

func DeleteMessage(messageID, userID int64) error {
	_, err := DB.Exec(`
		DELETE FROM messages
		WHERE id = ? AND (sender_id = ? OR recipient_id = ?)
	`, messageID, userID, userID)
	return err
}

func CountUnreadMessages(userID int64) (int, error) {
	var count int
	err := DB.QueryRow(`SELECT COUNT(*) FROM messages WHERE recipient_id = ? AND is_read = 0`, userID).Scan(&count)
	return count, err
}

func SearchActiveDevelopers(excludeUserID int64, query string, limit int) ([]User, error) {
	if limit <= 0 || limit > 50 {
		limit = 10
	}
	query = strings.TrimSpace(query)
	if query == "" {
		return []User{}, nil
	}

	var parsedID int64 = -1
	if id, err := strconv.ParseInt(query, 10, 64); err == nil {
		parsedID = id
	}

	pattern := "%" + query + "%"
	rows, err := DB.Query(`
		SELECT id, username, full_name, avatar_url, is_active, is_admin, created_at
		FROM users
		WHERE is_active = 1 AND id != ? AND (username LIKE ? OR id = ? OR full_name LIKE ?)
		ORDER BY 
			CASE 
				WHEN LOWER(username) = LOWER(?) THEN 0
				WHEN id = ? THEN 1
				WHEN LOWER(username) LIKE LOWER(?) THEN 2
				ELSE 3
			END,
			username ASC
		LIMIT ?
	`, excludeUserID, pattern, parsedID, pattern, query, parsedID, query+"%", limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var users []User
	for rows.Next() {
		var u User
		if err := rows.Scan(&u.ID, &u.Username, &u.FullName, &u.AvatarURL, &u.IsActive, &u.IsAdmin, &u.CreatedAt); err != nil {
			return nil, err
		}
		users = append(users, u)
	}
	if users == nil {
		users = []User{}
	}
	return users, nil
}

func ListActiveDevelopers(limit int) ([]User, error) {
	if limit <= 0 {
		limit = 100
	}
	rows, err := DB.Query(`
		SELECT id, username, email, full_name, avatar_url, is_active, is_admin, created_at
		FROM users
		WHERE is_active = 1
		ORDER BY username ASC
		LIMIT ?
	`, limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var users []User
	for rows.Next() {
		var u User
		if err := rows.Scan(&u.ID, &u.Username, &u.Email, &u.FullName, &u.AvatarURL, &u.IsActive, &u.IsAdmin, &u.CreatedAt); err != nil {
			return nil, err
		}
		users = append(users, u)
	}
	return users, nil
}

// ============================================================================
// Session Persistence (P0)
// ============================================================================

type DBSession struct {
	Token     string    `json:"token"`
	UserID    int64     `json:"user_id"`
	Username  string    `json:"username"`
	CreatedAt time.Time `json:"created_at"`
	ExpiresAt time.Time `json:"expires_at"`
}

func SaveDBSession(token string, userID int64, username string, createdAt, expiresAt time.Time) error {
	if DB == nil {
		return nil
	}
	_, err := DB.Exec(`
		INSERT INTO sessions (token, user_id, username, created_at, expires_at)
		VALUES (?, ?, ?, ?, ?)
		ON CONFLICT(token) DO UPDATE SET
			user_id = excluded.user_id,
			username = excluded.username,
			expires_at = excluded.expires_at
	`, token, userID, username, createdAt, expiresAt)
	return err
}

func GetDBSession(token string) (*DBSession, error) {
	if DB == nil {
		return nil, nil
	}
	var s DBSession
	err := DB.QueryRow(`
		SELECT token, user_id, username, created_at, expires_at
		FROM sessions
		WHERE token = ?
	`, token).Scan(&s.Token, &s.UserID, &s.Username, &s.CreatedAt, &s.ExpiresAt)
	if err != nil {
		if err == sql.ErrNoRows {
			return nil, nil
		}
		return nil, err
	}
	if time.Now().After(s.ExpiresAt) {
		_ = DeleteDBSession(token)
		return nil, nil
	}
	return &s, nil
}

func DeleteDBSession(token string) error {
	if DB == nil {
		return nil
	}
	_, err := DB.Exec(`DELETE FROM sessions WHERE token = ?`, token)
	return err
}

func CleanExpiredDBSessions() error {
	if DB == nil {
		return nil
	}
	_, err := DB.Exec(`DELETE FROM sessions WHERE expires_at <= CURRENT_TIMESTAMP`)
	return err
}

// ============================================================================
// Branch Protection (P3)
// ============================================================================

type BranchProtection struct {
	ID                int64     `json:"id"`
	RepoID            int64     `json:"repo_id"`
	BranchName        string    `json:"branch_name"`
	RequirePR         bool      `json:"require_pr"`
	RequiredApprovals int       `json:"required_approvals"`
	PreventForcePush  bool      `json:"prevent_force_push"`
	SecretScanMode    string    `json:"secret_scan_mode"`
	RequireOTP        bool      `json:"require_otp"`
	CreatedAt         time.Time `json:"created_at"`
}

func GetBranchProtection(repoID int64, branchName string) (*BranchProtection, error) {
	if DB == nil {
		return nil, nil
	}
	var bp BranchProtection
	err := DB.QueryRow(`
		SELECT id, repo_id, branch_name, require_pr, required_approvals, prevent_force_push, secret_scan_mode, require_otp, created_at
		FROM branch_protections
		WHERE repo_id = ? AND branch_name = ?
	`, repoID, branchName).Scan(&bp.ID, &bp.RepoID, &bp.BranchName, &bp.RequirePR, &bp.RequiredApprovals, &bp.PreventForcePush, &bp.SecretScanMode, &bp.RequireOTP, &bp.CreatedAt)
	if err != nil {
		if err == sql.ErrNoRows {
			return nil, nil
		}
		return nil, err
	}
	return &bp, nil
}

func ListBranchProtections(repoID int64) ([]BranchProtection, error) {
	if DB == nil {
		return nil, nil
	}
	rows, err := DB.Query(`
		SELECT id, repo_id, branch_name, require_pr, required_approvals, prevent_force_push, secret_scan_mode, require_otp, created_at
		FROM branch_protections
		WHERE repo_id = ?
		ORDER BY branch_name ASC
	`, repoID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var list []BranchProtection
	for rows.Next() {
		var bp BranchProtection
		if err := rows.Scan(&bp.ID, &bp.RepoID, &bp.BranchName, &bp.RequirePR, &bp.RequiredApprovals, &bp.PreventForcePush, &bp.SecretScanMode, &bp.RequireOTP, &bp.CreatedAt); err != nil {
			return nil, err
		}
		list = append(list, bp)
	}
	return list, nil
}


func SetBranchProtection(repoID int64, branchName string, requirePR bool, requiredApprovals int, preventForcePush bool, secretScanMode ...string) (*BranchProtection, error) {
	return SetBranchProtectionFull(repoID, branchName, requirePR, requiredApprovals, preventForcePush, false, secretScanMode...)
}

func SetBranchProtectionFull(repoID int64, branchName string, requirePR bool, requiredApprovals int, preventForcePush bool, requireOTP bool, secretScanMode ...string) (*BranchProtection, error) {
	if DB == nil {
		return nil, fmt.Errorf("database not initialized")
	}
	if requiredApprovals < 0 {
		requiredApprovals = 0
	}
	mode := "inherit"
	if len(secretScanMode) > 0 && strings.TrimSpace(secretScanMode[0]) != "" {
		mode = NormalizeBranchScanMode(secretScanMode[0])
	}
	_, err := DB.Exec(`
		INSERT INTO branch_protections (repo_id, branch_name, require_pr, required_approvals, prevent_force_push, secret_scan_mode, require_otp)
		VALUES (?, ?, ?, ?, ?, ?, ?)
		ON CONFLICT(repo_id, branch_name) DO UPDATE SET
			require_pr = excluded.require_pr,
			required_approvals = excluded.required_approvals,
			prevent_force_push = excluded.prevent_force_push,
			secret_scan_mode = excluded.secret_scan_mode,
			require_otp = excluded.require_otp
	`, repoID, branchName, requirePR, requiredApprovals, preventForcePush, mode, requireOTP)
	if err != nil {
		return nil, err
	}
	return GetBranchProtection(repoID, branchName)
}

func DeleteBranchProtection(repoID int64, branchName string) error {
	if DB == nil {
		return nil
	}
	_, err := DB.Exec(`DELETE FROM branch_protections WHERE repo_id = ? AND branch_name = ?`, repoID, branchName)
	return err
}

// ============================================================================
// Releases & Assets (P3)
// ============================================================================

type Release struct {
	ID            int64          `json:"id"`
	RepoID        int64          `json:"repo_id"`
	PublisherID   int64          `json:"publisher_id"`
	PublisherName string         `json:"publisher_name"`
	TagName       string         `json:"tag_name"`
	Title         string         `json:"title"`
	Note          string         `json:"note"`
	IsDraft       bool           `json:"is_draft"`
	IsPrerelease  bool           `json:"is_prerelease"`
	CreatedAt     time.Time      `json:"created_at"`
	PublishedAt   *time.Time     `json:"published_at"`
	Assets        []ReleaseAsset `json:"assets"`
}

type ReleaseAsset struct {
	ID            int64     `json:"id"`
	ReleaseID     int64     `json:"release_id"`
	Name          string    `json:"name"`
	SizeBytes     int64     `json:"size_bytes"`
	DownloadCount int64     `json:"download_count"`
	FilePath      string    `json:"file_path,omitempty"`
	ContentType   string    `json:"content_type"`
	CreatedAt     time.Time `json:"created_at"`
}

func CreateRelease(repoID, publisherID int64, tagName, title, note string, isDraft, isPrerelease bool) (*Release, error) {
	if DB == nil {
		return nil, fmt.Errorf("database not initialized")
	}
	res, err := DB.Exec(`
		INSERT INTO releases (repo_id, publisher_id, tag_name, title, note, is_draft, is_prerelease, published_at)
		VALUES (?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
	`, repoID, publisherID, tagName, title, note, isDraft, isPrerelease)
	if err != nil {
		return nil, err
	}
	id, _ := res.LastInsertId()
	return GetReleaseByID(id)
}

func GetReleaseByID(id int64) (*Release, error) {
	if DB == nil {
		return nil, nil
	}
	var r Release
	var pubName sql.NullString
	err := DB.QueryRow(`
		SELECT r.id, r.repo_id, r.publisher_id, u.username, r.tag_name, r.title, r.note,
		       r.is_draft, r.is_prerelease, r.created_at, r.published_at
		FROM releases r
		LEFT JOIN users u ON u.id = r.publisher_id
		WHERE r.id = ?
	`, id).Scan(&r.ID, &r.RepoID, &r.PublisherID, &pubName, &r.TagName, &r.Title, &r.Note,
		&r.IsDraft, &r.IsPrerelease, &r.CreatedAt, &r.PublishedAt)
	if err != nil {
		return nil, err
	}
	r.PublisherName = pubName.String
	assets, _ := ListReleaseAssets(r.ID)
	r.Assets = assets
	return &r, nil
}

func ListReleases(repoID int64) ([]Release, error) {
	if DB == nil {
		return nil, nil
	}
	rows, err := DB.Query(`
		SELECT r.id, r.repo_id, r.publisher_id, u.username, r.tag_name, r.title, r.note,
		       r.is_draft, r.is_prerelease, r.created_at, r.published_at
		FROM releases r
		LEFT JOIN users u ON u.id = r.publisher_id
		WHERE r.repo_id = ?
		ORDER BY r.created_at DESC
	`, repoID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var list []Release
	for rows.Next() {
		var r Release
		var pubName sql.NullString
		if err := rows.Scan(&r.ID, &r.RepoID, &r.PublisherID, &pubName, &r.TagName, &r.Title, &r.Note,
			&r.IsDraft, &r.IsPrerelease, &r.CreatedAt, &r.PublishedAt); err != nil {
			return nil, err
		}
		r.PublisherName = pubName.String
		assets, _ := ListReleaseAssets(r.ID)
		r.Assets = assets
		list = append(list, r)
	}
	return list, nil
}


func DeleteRelease(releaseID int64) error {
	if DB == nil {
		return nil
	}
	_, err := DB.Exec(`DELETE FROM releases WHERE id = ?`, releaseID)
	return err
}

// UpdateRelease updates release metadata fields and returns the refreshed release row.
func UpdateRelease(releaseID int64, title, note string, isDraft, isPrerelease bool) (*Release, error) {
	if DB == nil {
		return nil, fmt.Errorf("database not initialized")
	}
	_, err := DB.Exec(`
		UPDATE releases
		SET title = ?, note = ?, is_draft = ?, is_prerelease = ?
		WHERE id = ?
	`, title, note, isDraft, isPrerelease, releaseID)
	if err != nil {
		return nil, err
	}
	return GetReleaseByID(releaseID)
}

// DeleteReleaseAsset deletes an uploaded release asset record by ID.
func DeleteReleaseAsset(assetID int64) error {
	if DB == nil {
		return nil
	}
	_, err := DB.Exec(`DELETE FROM release_assets WHERE id = ?`, assetID)
	return err
}

func CreateReleaseAsset(releaseID int64, name string, sizeBytes int64, filePath, contentType string) (*ReleaseAsset, error) {
	if DB == nil {
		return nil, fmt.Errorf("database not initialized")
	}
	res, err := DB.Exec(`
		INSERT INTO release_assets (release_id, name, size_bytes, file_path, content_type)
		VALUES (?, ?, ?, ?, ?)
	`, releaseID, name, sizeBytes, filePath, contentType)
	if err != nil {
		return nil, err
	}
	id, _ := res.LastInsertId()
	return GetReleaseAsset(id)
}

func GetReleaseAsset(assetID int64) (*ReleaseAsset, error) {
	if DB == nil {
		return nil, nil
	}
	var a ReleaseAsset
	err := DB.QueryRow(`
		SELECT id, release_id, name, size_bytes, download_count, file_path, content_type, created_at
		FROM release_assets
		WHERE id = ?
	`, assetID).Scan(&a.ID, &a.ReleaseID, &a.Name, &a.SizeBytes, &a.DownloadCount, &a.FilePath, &a.ContentType, &a.CreatedAt)
	if err != nil {
		return nil, err
	}
	return &a, nil
}

func ListReleaseAssets(releaseID int64) ([]ReleaseAsset, error) {
	if DB == nil {
		return nil, nil
	}
	rows, err := DB.Query(`
		SELECT id, release_id, name, size_bytes, download_count, file_path, content_type, created_at
		FROM release_assets
		WHERE release_id = ?
		ORDER BY id ASC
	`, releaseID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var list []ReleaseAsset
	for rows.Next() {
		var a ReleaseAsset
		if err := rows.Scan(&a.ID, &a.ReleaseID, &a.Name, &a.SizeBytes, &a.DownloadCount, &a.FilePath, &a.ContentType, &a.CreatedAt); err != nil {
			return nil, err
		}
		list = append(list, a)
	}
	return list, nil
}


func IncrementReleaseAssetDownloads(assetID int64) error {
	if DB == nil {
		return nil
	}
	_, err := DB.Exec(`UPDATE release_assets SET download_count = download_count + 1 WHERE id = ?`, assetID)
	return err
}

// ==============================================================================
// Built-in CI/CD Actions, Runs, Steps, Artifacts & Encrypted Secrets
// ==============================================================================

// WorkflowTriggerFunc is invoked asynchronously on push and pull_request events.
type WorkflowTriggerFunc func(repoID int64, event, branch, sha, actor string, prIndex int64)

var (
	workflowTriggerMu sync.RWMutex
	workflowTriggerFn WorkflowTriggerFunc
)

// RegisterWorkflowTrigger registers the Actions engine hook without creating package cycles.
func RegisterWorkflowTrigger(fn WorkflowTriggerFunc) {
	workflowTriggerMu.Lock()
	workflowTriggerFn = fn
	workflowTriggerMu.Unlock()
}

// DispatchWorkflowTrigger notifies the registered Actions engine asynchronously.
func DispatchWorkflowTrigger(repoID int64, event, branch, sha, actor string, prIndex int64) {
	workflowTriggerMu.RLock()
	fn := workflowTriggerFn
	workflowTriggerMu.RUnlock()
	if fn == nil {
		return
	}
	go fn(repoID, event, branch, sha, actor, prIndex)
}

type RepoSecret struct {
	ID        int64     `json:"id"`
	RepoID    int64     `json:"repo_id"`
	Name      string    `json:"name"`
	CreatedBy string    `json:"created_by"`
	CreatedAt time.Time `json:"created_at"`
	UpdatedAt time.Time `json:"updated_at"`
}

type WorkflowRun struct {
	ID            int64      `json:"id"`
	RepoID        int64      `json:"repo_id"`
	RunNumber     int64      `json:"run_number"`
	WorkflowName  string     `json:"workflow_name"`
	WorkflowPath  string     `json:"workflow_path"`
	Event         string     `json:"event"`
	Status        string     `json:"status"`
	Conclusion    string     `json:"conclusion"`
	Branch        string     `json:"branch"`
	HeadSHA       string     `json:"head_sha"`
	CommitMessage string     `json:"commit_message"`
	Actor         string     `json:"actor"`
	PRIndex       int64      `json:"pr_index"`
	StartedAt     *time.Time `json:"started_at"`
	CompletedAt   *time.Time `json:"completed_at"`
	CreatedAt     time.Time  `json:"created_at"`
}

type WorkflowJob struct {
	ID          int64          `json:"id"`
	RunID       int64          `json:"run_id"`
	RepoID      int64          `json:"repo_id"`
	JobKey      string         `json:"job_key"`
	JobName     string         `json:"job_name"`
	Status      string         `json:"status"`
	Conclusion  string         `json:"conclusion"`
	RunnerName  string         `json:"runner_name"`
	StartedAt   *time.Time     `json:"started_at"`
	CompletedAt *time.Time     `json:"completed_at"`
	Steps       []WorkflowStep `json:"steps,omitempty"`
}

type WorkflowStep struct {
	ID          int64      `json:"id"`
	JobID       int64      `json:"job_id"`
	RunID       int64      `json:"run_id"`
	StepOrder   int        `json:"step_order"`
	Name        string     `json:"name"`
	Status      string     `json:"status"`
	Conclusion  string     `json:"conclusion"`
	Command     string     `json:"command"`
	LogOutput   string     `json:"log_output"`
	StartedAt   *time.Time `json:"started_at"`
	CompletedAt *time.Time `json:"completed_at"`
}

type WorkflowArtifact struct {
	ID        int64     `json:"id"`
	RunID     int64     `json:"run_id"`
	RepoID    int64     `json:"repo_id"`
	Name      string    `json:"name"`
	FilePath  string    `json:"-"`
	SizeBytes int64     `json:"size_bytes"`
	CreatedAt time.Time `json:"created_at"`
}

func secretEncryptionKey() []byte {
	raw := "progit_actions_default_key"
	if config.App != nil && strings.TrimSpace(config.App.Security.SecretKey) != "" {
		raw = config.App.Security.SecretKey
	}
	sum := sha256.Sum256([]byte("progit-actions-secrets:" + raw))
	return sum[:]
}

func encryptSecretValue(plaintext string) (string, error) {
	block, err := aes.NewCipher(secretEncryptionKey())
	if err != nil {
		return "", err
	}
	gcm, err := cipher.NewGCM(block)
	if err != nil {
		return "", err
	}
	nonce := make([]byte, gcm.NonceSize())
	if _, err := io.ReadFull(rand.Reader, nonce); err != nil {
		return "", err
	}
	sealed := gcm.Seal(nonce, nonce, []byte(plaintext), nil)
	return base64.StdEncoding.EncodeToString(sealed), nil
}

func decryptSecretValue(ciphertext string) (string, error) {
	raw, err := base64.StdEncoding.DecodeString(ciphertext)
	if err != nil {
		return "", err
	}
	block, err := aes.NewCipher(secretEncryptionKey())
	if err != nil {
		return "", err
	}
	gcm, err := cipher.NewGCM(block)
	if err != nil {
		return "", err
	}
	if len(raw) < gcm.NonceSize() {
		return "", errors.New("corrupt encrypted secret")
	}
	nonce := raw[:gcm.NonceSize()]
	plain, err := gcm.Open(nil, nonce, raw[gcm.NonceSize():], nil)
	if err != nil {
		return "", err
	}
	return string(plain), nil
}

// SetRepoSecret creates or updates an AES-256-GCM encrypted repository secret.
func SetRepoSecret(repoID int64, name, value, actor string) error {
	if DB == nil {
		return errors.New("database not initialized")
	}
	cleanName := strings.ToUpper(strings.TrimSpace(name))
	if cleanName == "" {
		return errors.New("secret name required")
	}
	enc, err := encryptSecretValue(value)
	if err != nil {
		return err
	}
	_, err = DB.Exec(`
		INSERT INTO repo_secrets (repo_id, name, encrypted_value, created_by)
		VALUES (?, ?, ?, ?)
		ON CONFLICT(repo_id, name) DO UPDATE SET
			encrypted_value = excluded.encrypted_value,
			created_by = excluded.created_by,
			updated_at = CURRENT_TIMESTAMP
	`, repoID, cleanName, enc, actor)
	return err
}

// ListRepoSecrets returns non-sensitive secret metadata for a repository.
func ListRepoSecrets(repoID int64) ([]RepoSecret, error) {
	if DB == nil {
		return nil, nil
	}
	rows, err := DB.Query(`
		SELECT id, repo_id, name, created_by, created_at, updated_at
		FROM repo_secrets
		WHERE repo_id = ?
		ORDER BY name ASC
	`, repoID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	list := make([]RepoSecret, 0)
	for rows.Next() {
		var s RepoSecret
		if err := rows.Scan(&s.ID, &s.RepoID, &s.Name, &s.CreatedBy, &s.CreatedAt, &s.UpdatedAt); err != nil {
			return nil, err
		}
		list = append(list, s)
	}
	return list, nil
}


// DeleteRepoSecret removes a secret from a repository.
func DeleteRepoSecret(repoID int64, name string) error {
	if DB == nil {
		return nil
	}
	cleanName := strings.ToUpper(strings.TrimSpace(name))
	_, err := DB.Exec(`DELETE FROM repo_secrets WHERE repo_id = ? AND name = ?`, repoID, cleanName)
	return err
}

// GetDecryptedRepoSecrets loads decrypted secrets for workflow execution only.
func GetDecryptedRepoSecrets(repoID int64) (map[string]string, error) {
	out := make(map[string]string)
	if DB == nil {
		return out, nil
	}
	rows, err := DB.Query(`SELECT name, encrypted_value FROM repo_secrets WHERE repo_id = ?`, repoID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	for rows.Next() {
		var name, enc string
		if err := rows.Scan(&name, &enc); err != nil {
			continue
		}
		if plain, err := decryptSecretValue(enc); err == nil {
			out[name] = plain
		}
	}
	return out, nil
}

// CreateWorkflowRun inserts a queued workflow run with an auto-incrementing per-repo run_number.
func CreateWorkflowRun(repoID int64, workflowName, workflowPath, event, branch, headSHA, commitMessage, actor string, prIndex int64) (*WorkflowRun, error) {
	if DB == nil {
		return nil, errors.New("database not initialized")
	}
	res, err := DB.Exec(`
		INSERT INTO workflow_runs (repo_id, run_number, workflow_name, workflow_path, event, status, conclusion, branch, head_sha, commit_message, actor, pr_index)
		SELECT ?, COALESCE(MAX(run_number), 0) + 1, ?, ?, ?, 'queued', '', ?, ?, ?, ?, ?
		FROM workflow_runs
		WHERE repo_id = ?
	`, repoID, workflowName, workflowPath, event, branch, headSHA, commitMessage, actor, prIndex, repoID)
	if err != nil {
		return nil, err
	}
	id, _ := res.LastInsertId()
	return GetWorkflowRun(id)
}

func scanWorkflowRun(row interface{ Scan(...any) error }) (*WorkflowRun, error) {
	var r WorkflowRun
	var started, completed sql.NullTime
	err := row.Scan(
		&r.ID, &r.RepoID, &r.RunNumber, &r.WorkflowName, &r.WorkflowPath,
		&r.Event, &r.Status, &r.Conclusion, &r.Branch, &r.HeadSHA,
		&r.CommitMessage, &r.Actor, &r.PRIndex, &started, &completed, &r.CreatedAt,
	)
	if err != nil {
		return nil, err
	}
	if started.Valid {
		t := started.Time
		r.StartedAt = &t
	}
	if completed.Valid {
		t := completed.Time
		r.CompletedAt = &t
	}
	return &r, nil
}

// GetWorkflowRun returns a single workflow run by ID.
func GetWorkflowRun(runID int64) (*WorkflowRun, error) {
	if DB == nil {
		return nil, sql.ErrNoRows
	}
	row := DB.QueryRow(`
		SELECT id, repo_id, run_number, workflow_name, workflow_path, event, status, conclusion,
		       branch, head_sha, commit_message, actor, pr_index, started_at, completed_at, created_at
		FROM workflow_runs
		WHERE id = ?
	`, runID)
	return scanWorkflowRun(row)
}

// ListWorkflowRuns returns recent workflow runs for a repository with optional filters.
func ListWorkflowRuns(repoID int64, branch, headSHA string, prIndex int64, limit int) ([]WorkflowRun, error) {
	if DB == nil {
		return nil, nil
	}
	if limit <= 0 || limit > 200 {
		limit = 50
	}

	query := `
		SELECT id, repo_id, run_number, workflow_name, workflow_path, event, status, conclusion,
		       branch, head_sha, commit_message, actor, pr_index, started_at, completed_at, created_at
		FROM workflow_runs
		WHERE repo_id = ?
	`
	args := []any{repoID}
	if branch != "" {
		query += ` AND branch = ?`
		args = append(args, branch)
	}
	if headSHA != "" {
		query += ` AND head_sha = ?`
		args = append(args, headSHA)
	}
	if prIndex > 0 {
		query += ` AND pr_index = ?`
		args = append(args, prIndex)
	}
	query += ` ORDER BY id DESC LIMIT ?`
	args = append(args, limit)

	rows, err := DB.Query(query, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	list := make([]WorkflowRun, 0)
	for rows.Next() {
		r, err := scanWorkflowRun(rows)
		if err != nil {
			return nil, err
		}
		list = append(list, *r)
	}
	return list, nil
}


// UpdateWorkflowRunStatus updates run lifecycle timestamps and status/conclusion.
func UpdateWorkflowRunStatus(runID int64, status, conclusion string) error {
	if DB == nil {
		return nil
	}
	switch status {
	case "in_progress":
		_, err := DB.Exec(`
			UPDATE workflow_runs
			SET status = ?, conclusion = ?, started_at = COALESCE(started_at, CURRENT_TIMESTAMP)
			WHERE id = ?
		`, status, conclusion, runID)
		return err
	case "completed":
		_, err := DB.Exec(`
			UPDATE workflow_runs
			SET status = ?, conclusion = ?,
			    started_at = COALESCE(started_at, CURRENT_TIMESTAMP),
			    completed_at = CURRENT_TIMESTAMP
			WHERE id = ?
		`, status, conclusion, runID)
		return err
	default:
		_, err := DB.Exec(`UPDATE workflow_runs SET status = ?, conclusion = ? WHERE id = ?`, status, conclusion, runID)
		return err
	}
}

func CreateWorkflowJob(runID, repoID int64, jobKey, jobName string) (*WorkflowJob, error) {
	if DB == nil {
		return nil, errors.New("database not initialized")
	}
	res, err := DB.Exec(`
		INSERT INTO workflow_jobs (run_id, repo_id, job_key, job_name, status, conclusion)
		VALUES (?, ?, ?, ?, 'queued', '')
	`, runID, repoID, jobKey, jobName)
	if err != nil {
		return nil, err
	}
	id, _ := res.LastInsertId()
	return &WorkflowJob{
		ID:         id,
		RunID:      runID,
		RepoID:     repoID,
		JobKey:     jobKey,
		JobName:    jobName,
		Status:     "queued",
		RunnerName: "progit-local",
	}, nil
}

func SetWorkflowJobRunner(jobID int64, runnerName string) error {
	if DB == nil || strings.TrimSpace(runnerName) == "" {
		return nil
	}
	_, err := DB.Exec(`UPDATE workflow_jobs SET runner_name = ? WHERE id = ?`, runnerName, jobID)
	return err
}

func UpdateWorkflowJobStatus(jobID int64, status, conclusion string) error {
	if DB == nil {
		return nil
	}
	switch status {
	case "in_progress":
		_, err := DB.Exec(`UPDATE workflow_jobs SET status = ?, conclusion = ?, started_at = COALESCE(started_at, CURRENT_TIMESTAMP) WHERE id = ?`, status, conclusion, jobID)
		return err
	case "completed":
		_, err := DB.Exec(`UPDATE workflow_jobs SET status = ?, conclusion = ?, started_at = COALESCE(started_at, CURRENT_TIMESTAMP), completed_at = CURRENT_TIMESTAMP WHERE id = ?`, status, conclusion, jobID)
		return err
	default:
		_, err := DB.Exec(`UPDATE workflow_jobs SET status = ?, conclusion = ? WHERE id = ?`, status, conclusion, jobID)
		return err
	}
}

func ListWorkflowJobs(runID int64) ([]WorkflowJob, error) {
	if DB == nil {
		return nil, nil
	}
	rows, err := DB.Query(`
		SELECT id, run_id, repo_id, job_key, job_name, status, conclusion, runner_name, started_at, completed_at
		FROM workflow_jobs
		WHERE run_id = ?
		ORDER BY id ASC
	`, runID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	jobs := make([]WorkflowJob, 0)
	for rows.Next() {
		var j WorkflowJob
		var started, completed sql.NullTime
		if err := rows.Scan(&j.ID, &j.RunID, &j.RepoID, &j.JobKey, &j.JobName, &j.Status, &j.Conclusion, &j.RunnerName, &started, &completed); err != nil {
			return nil, err
		}
		if started.Valid {
			t := started.Time
			j.StartedAt = &t
		}
		if completed.Valid {
			t := completed.Time
			j.CompletedAt = &t
		}
		steps, err := ListWorkflowSteps(j.ID)
		if err == nil {
			j.Steps = steps
		}
		jobs = append(jobs, j)
	}
	return jobs, nil
}

func CreateWorkflowStep(jobID, runID int64, stepOrder int, name, command string) (*WorkflowStep, error) {
	if DB == nil {
		return nil, errors.New("database not initialized")
	}
	res, err := DB.Exec(`
		INSERT INTO workflow_steps (job_id, run_id, step_order, name, status, conclusion, command, log_output)
		VALUES (?, ?, ?, ?, 'queued', '', ?, '')
	`, jobID, runID, stepOrder, name, command)
	if err != nil {
		return nil, err
	}
	id, _ := res.LastInsertId()
	return &WorkflowStep{
		ID:        id,
		JobID:     jobID,
		RunID:     runID,
		StepOrder: stepOrder,
		Name:      name,
		Status:    "queued",
		Command:   command,
	}, nil
}

func UpdateWorkflowStepStatus(stepID int64, status, conclusion string) error {
	if DB == nil {
		return nil
	}
	switch status {
	case "in_progress":
		_, err := DB.Exec(`UPDATE workflow_steps SET status = ?, conclusion = ?, started_at = COALESCE(started_at, CURRENT_TIMESTAMP) WHERE id = ?`, status, conclusion, stepID)
		return err
	case "completed":
		_, err := DB.Exec(`UPDATE workflow_steps SET status = ?, conclusion = ?, started_at = COALESCE(started_at, CURRENT_TIMESTAMP), completed_at = CURRENT_TIMESTAMP WHERE id = ?`, status, conclusion, stepID)
		return err
	default:
		_, err := DB.Exec(`UPDATE workflow_steps SET status = ?, conclusion = ? WHERE id = ?`, status, conclusion, stepID)
		return err
	}
}

func SetWorkflowStepLog(stepID int64, logText string) error {
	if DB == nil {
		return nil
	}
	const maxStepLogBytes = 1024 * 1024 // 1 MB per step cap
	if len(logText) > maxStepLogBytes {
		logText = logText[:maxStepLogBytes] + "\n... [log output truncated after 1 MB] ...\n"
	}
	_, err := DB.Exec(`UPDATE workflow_steps SET log_output = ? WHERE id = ?`, logText, stepID)
	return err
}

func ListWorkflowSteps(jobID int64) ([]WorkflowStep, error) {
	if DB == nil {
		return nil, nil
	}
	rows, err := DB.Query(`
		SELECT id, job_id, run_id, step_order, name, status, conclusion, command, log_output, started_at, completed_at
		FROM workflow_steps
		WHERE job_id = ?
		ORDER BY step_order ASC, id ASC
	`, jobID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	steps := make([]WorkflowStep, 0)
	for rows.Next() {
		var s WorkflowStep
		var started, completed sql.NullTime
		if err := rows.Scan(&s.ID, &s.JobID, &s.RunID, &s.StepOrder, &s.Name, &s.Status, &s.Conclusion, &s.Command, &s.LogOutput, &started, &completed); err != nil {
			return nil, err
		}
		if started.Valid {
			t := started.Time
			s.StartedAt = &t
		}
		if completed.Valid {
			t := completed.Time
			s.CompletedAt = &t
		}
		steps = append(steps, s)
	}
	return steps, nil
}

func CreateWorkflowArtifact(runID, repoID int64, name, filePath string, sizeBytes int64) (*WorkflowArtifact, error) {
	if DB == nil {
		return nil, errors.New("database not initialized")
	}
	res, err := DB.Exec(`
		INSERT INTO workflow_artifacts (run_id, repo_id, name, file_path, size_bytes)
		VALUES (?, ?, ?, ?, ?)
	`, runID, repoID, name, filePath, sizeBytes)
	if err != nil {
		return nil, err
	}
	id, _ := res.LastInsertId()
	return GetWorkflowArtifact(id)
}

func GetWorkflowArtifact(artifactID int64) (*WorkflowArtifact, error) {
	if DB == nil {
		return nil, sql.ErrNoRows
	}
	var a WorkflowArtifact
	err := DB.QueryRow(`
		SELECT id, run_id, repo_id, name, file_path, size_bytes, created_at
		FROM workflow_artifacts
		WHERE id = ?
	`, artifactID).Scan(&a.ID, &a.RunID, &a.RepoID, &a.Name, &a.FilePath, &a.SizeBytes, &a.CreatedAt)
	if err != nil {
		return nil, err
	}
	return &a, nil
}

func ListWorkflowArtifacts(runID int64) ([]WorkflowArtifact, error) {
	if DB == nil {
		return nil, nil
	}
	rows, err := DB.Query(`
		SELECT id, run_id, repo_id, name, file_path, size_bytes, created_at
		FROM workflow_artifacts
		WHERE run_id = ?
		ORDER BY id ASC
	`, runID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	list := make([]WorkflowArtifact, 0)
	for rows.Next() {
		var a WorkflowArtifact
		if err := rows.Scan(&a.ID, &a.RunID, &a.RepoID, &a.Name, &a.FilePath, &a.SizeBytes, &a.CreatedAt); err != nil {
			return nil, err
		}
		list = append(list, a)
	}
	return list, nil
}

// ==============================================================================
// Built-in OCI Container Registry Metadata, Tags, Blobs & Retention Policies
// ==============================================================================

type ContainerRepository struct {
	ID             int64          `json:"id"`
	OwnerName      string         `json:"owner_name"`
	OwnerID        int64          `json:"owner_id"`
	RepoID         int64          `json:"repo_id"`
	RepoName       string         `json:"repo_name,omitempty"`
	Name           string         `json:"name"`
	FullName       string         `json:"full_name"`
	Visibility     string         `json:"visibility"`
	PullCount      int64          `json:"pull_count"`
	TagCount       int64          `json:"tag_count"`
	TotalSizeBytes int64          `json:"total_size_bytes"`
	CreatedAt      time.Time      `json:"created_at"`
	UpdatedAt      time.Time      `json:"updated_at"`
	Tags           []ContainerTag `json:"tags,omitempty"`
}

type ContainerManifest struct {
	ID              int64     `json:"id"`
	ContainerRepoID int64     `json:"container_repo_id"`
	Digest          string    `json:"digest"`
	MediaType       string    `json:"media_type"`
	SchemaVersion   int       `json:"schema_version"`
	ConfigDigest    string    `json:"config_digest"`
	TotalSizeBytes  int64     `json:"total_size_bytes"`
	Architecture    string    `json:"architecture"`
	OS              string    `json:"os"`
	IsIndex         bool      `json:"is_index"`
	RawJSON         string    `json:"-"`
	PushedBy        string    `json:"pushed_by"`
	CommitSHA       string    `json:"commit_sha"`
	WorkflowRunID   int64     `json:"workflow_run_id"`
	CreatedAt       time.Time `json:"created_at"`
}

type ContainerTag struct {
	ID              int64     `json:"id"`
	ContainerRepoID int64     `json:"container_repo_id"`
	Tag             string    `json:"tag"`
	Digest          string    `json:"digest"`
	ManifestID      int64     `json:"manifest_id"`
	Architecture    string    `json:"architecture"`
	OS              string    `json:"os"`
	SizeBytes       int64     `json:"size_bytes"`
	PushedBy        string    `json:"pushed_by"`
	UpdatedAt       time.Time `json:"updated_at"`
}

type ContainerRetentionPolicy struct {
	ID                 int64     `json:"id"`
	OwnerName          string    `json:"owner_name"`
	KeepLastTags       int       `json:"keep_last_tags"`
	ExpireUntaggedDays int       `json:"expire_untagged_days"`
	UpdatedAt          time.Time `json:"updated_at"`
}

func GetOrCreateContainerRepo(ownerName string, ownerID, repoID int64, name, defaultVisibility string) (*ContainerRepository, error) {
	if DB == nil {
		return nil, errors.New("database not initialized")
	}
	if defaultVisibility != "public" && defaultVisibility != "private" {
		defaultVisibility = "private"
	}
	_, err := DB.Exec(`
		INSERT INTO container_repositories (owner_name, owner_id, repo_id, name, visibility)
		VALUES (?, ?, ?, ?, ?)
		ON CONFLICT(owner_name, name) DO UPDATE SET
			updated_at = CURRENT_TIMESTAMP
	`, ownerName, ownerID, repoID, name, defaultVisibility)
	if err != nil {
		return nil, err
	}
	return GetContainerRepoByName(ownerName, name)
}

func scanContainerRepo(row interface{ Scan(...any) error }) (*ContainerRepository, error) {
	var c ContainerRepository
	err := row.Scan(
		&c.ID, &c.OwnerName, &c.OwnerID, &c.RepoID, &c.Name, &c.Visibility, &c.PullCount, &c.CreatedAt, &c.UpdatedAt,
	)
	if err != nil {
		return nil, err
	}
	c.FullName = c.OwnerName + "/" + c.Name
	if DB != nil {
		_ = DB.QueryRow(`SELECT COUNT(*) FROM container_tags WHERE container_repo_id = ?`, c.ID).Scan(&c.TagCount)
		_ = DB.QueryRow(`
			SELECT COALESCE(SUM(total_size_bytes), 0) FROM (
				SELECT DISTINCT m.id, m.total_size_bytes
				FROM container_manifests m
				JOIN container_tags t ON t.manifest_id = m.id
				WHERE m.container_repo_id = ?
			)
		`, c.ID).Scan(&c.TotalSizeBytes)
		if c.RepoID > 0 {
			_ = DB.QueryRow(`SELECT name FROM repositories WHERE id = ?`, c.RepoID).Scan(&c.RepoName)
		}
	}
	return &c, nil
}

func GetContainerRepoByID(id int64) (*ContainerRepository, error) {
	if DB == nil {
		return nil, sql.ErrNoRows
	}
	row := DB.QueryRow(`
		SELECT id, owner_name, owner_id, repo_id, name, visibility, pull_count, created_at, updated_at
		FROM container_repositories
		WHERE id = ?
	`, id)
	return scanContainerRepo(row)
}

func GetContainerRepoByName(ownerName, name string) (*ContainerRepository, error) {
	if DB == nil {
		return nil, sql.ErrNoRows
	}
	row := DB.QueryRow(`
		SELECT id, owner_name, owner_id, repo_id, name, visibility, pull_count, created_at, updated_at
		FROM container_repositories
		WHERE owner_name = ? COLLATE NOCASE AND name = ? COLLATE NOCASE
	`, ownerName, name)
	return scanContainerRepo(row)
}

func ListContainerRepos(ownerFilter string, repoID int64, search string) ([]ContainerRepository, error) {
	if DB == nil {
		return nil, nil
	}
	query := `
		SELECT id, owner_name, owner_id, repo_id, name, visibility, pull_count, created_at, updated_at
		FROM container_repositories
		WHERE 1=1
	`
	var args []any
	if ownerFilter != "" {
		query += ` AND owner_name = ? COLLATE NOCASE`
		args = append(args, ownerFilter)
	}
	if repoID > 0 {
		query += ` AND repo_id = ?`
		args = append(args, repoID)
	}
	if search != "" {
		query += ` AND (name LIKE ? OR owner_name LIKE ?)`
		like := "%" + search + "%"
		args = append(args, like, like)
	}
	query += ` ORDER BY updated_at DESC, id DESC`

	rows, err := DB.Query(query, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	list := make([]ContainerRepository, 0)
	for rows.Next() {
		c, err := scanContainerRepo(rows)
		if err != nil {
			return nil, err
		}
		tags, err := ListContainerTags(c.ID)
		if err == nil && len(tags) > 0 {
			if len(tags) > 5 {
				c.Tags = tags[:5]
			} else {
				c.Tags = tags
			}
		}
		list = append(list, *c)
	}
	return list, nil
}

func UpdateContainerRepoVisibility(id int64, visibility string) error {
	if DB == nil {
		return nil
	}
	if visibility != "public" && visibility != "private" {
		return errors.New("visibility must be public or private")
	}
	_, err := DB.Exec(`UPDATE container_repositories SET visibility = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`, visibility, id)
	return err
}

func DeleteContainerRepo(id int64) error {
	if DB == nil {
		return nil
	}
	_, err := DB.Exec(`DELETE FROM container_repositories WHERE id = ?`, id)
	return err
}

func IncrementContainerRepoPulls(id int64) {
	if DB == nil {
		return
	}
	_, _ = DB.Exec(`UPDATE container_repositories SET pull_count = pull_count + 1 WHERE id = ?`, id)
}

type BlobRefEntry struct {
	Digest string
	Size   int64
}

func SaveContainerManifest(
	containerRepoID int64,
	digest, mediaType string,
	schemaVersion int,
	configDigest string,
	totalSize int64,
	arch, osName string,
	isIndex bool,
	rawJSON, pushedBy, commitSHA string,
	workflowRunID int64,
	refs []BlobRefEntry,
	tag string,
) (*ContainerManifest, error) {
	if DB == nil {
		return nil, errors.New("database not initialized")
	}
	isIdxInt := 0
	if isIndex {
		isIdxInt = 1
	}

	_, err := DB.Exec(`
		INSERT INTO container_manifests (container_repo_id, digest, media_type, schema_version, config_digest, total_size_bytes, architecture, os, is_index, raw_json, pushed_by, commit_sha, workflow_run_id)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
		ON CONFLICT(container_repo_id, digest) DO UPDATE SET
			media_type = excluded.media_type,
			total_size_bytes = excluded.total_size_bytes,
			architecture = CASE WHEN excluded.architecture != '' THEN excluded.architecture ELSE container_manifests.architecture END,
			os = CASE WHEN excluded.os != '' THEN excluded.os ELSE container_manifests.os END,
			raw_json = excluded.raw_json
	`, containerRepoID, digest, mediaType, schemaVersion, configDigest, totalSize, arch, osName, isIdxInt, rawJSON, pushedBy, commitSHA, workflowRunID)
	if err != nil {
		return nil, err
	}

	var manifestID int64
	if err := DB.QueryRow(`SELECT id FROM container_manifests WHERE container_repo_id = ? AND digest = ?`, containerRepoID, digest).Scan(&manifestID); err != nil {
		return nil, err
	}

	for _, ref := range refs {
		if ref.Digest == "" {
			continue
		}
		_, _ = DB.Exec(`
			INSERT INTO container_manifest_refs (container_repo_id, manifest_id, blob_digest, blob_size)
			VALUES (?, ?, ?, ?)
			ON CONFLICT(manifest_id, blob_digest) DO NOTHING
		`, containerRepoID, manifestID, ref.Digest, ref.Size)
	}

	if tag != "" {
		_, err = DB.Exec(`
			INSERT INTO container_tags (container_repo_id, tag, digest, manifest_id, pushed_by)
			VALUES (?, ?, ?, ?, ?)
			ON CONFLICT(container_repo_id, tag) DO UPDATE SET
				digest = excluded.digest,
				manifest_id = excluded.manifest_id,
				pushed_by = excluded.pushed_by,
				updated_at = CURRENT_TIMESTAMP
		`, containerRepoID, tag, digest, manifestID, pushedBy)
		if err != nil {
			return nil, err
		}
	}

	_, _ = DB.Exec(`UPDATE container_repositories SET updated_at = CURRENT_TIMESTAMP WHERE id = ?`, containerRepoID)
	return GetContainerManifestByDigest(containerRepoID, digest)
}

func scanContainerManifest(row interface{ Scan(...any) error }) (*ContainerManifest, error) {
	var m ContainerManifest
	var idxInt int
	err := row.Scan(
		&m.ID, &m.ContainerRepoID, &m.Digest, &m.MediaType, &m.SchemaVersion,
		&m.ConfigDigest, &m.TotalSizeBytes, &m.Architecture, &m.OS, &idxInt,
		&m.RawJSON, &m.PushedBy, &m.CommitSHA, &m.WorkflowRunID, &m.CreatedAt,
	)
	if err != nil {
		return nil, err
	}
	m.IsIndex = idxInt != 0
	return &m, nil
}

func GetContainerManifestByDigest(containerRepoID int64, digest string) (*ContainerManifest, error) {
	if DB == nil {
		return nil, sql.ErrNoRows
	}
	row := DB.QueryRow(`
		SELECT id, container_repo_id, digest, media_type, schema_version, config_digest,
		       total_size_bytes, architecture, os, is_index, raw_json, pushed_by, commit_sha, workflow_run_id, created_at
		FROM container_manifests
		WHERE container_repo_id = ? AND digest = ?
	`, containerRepoID, digest)
	return scanContainerManifest(row)
}

func GetContainerManifestByRef(containerRepoID int64, ref string) (*ContainerManifest, error) {
	if DB == nil {
		return nil, sql.ErrNoRows
	}
	if strings.HasPrefix(ref, "sha256:") {
		return GetContainerManifestByDigest(containerRepoID, ref)
	}
	var digest string
	err := DB.QueryRow(`SELECT digest FROM container_tags WHERE container_repo_id = ? AND tag = ?`, containerRepoID, ref).Scan(&digest)
	if err != nil {
		return nil, err
	}
	return GetContainerManifestByDigest(containerRepoID, digest)
}

func ListContainerManifests(containerRepoID int64) ([]ContainerManifest, error) {
	if DB == nil {
		return nil, nil
	}
	rows, err := DB.Query(`
		SELECT id, container_repo_id, digest, media_type, schema_version, config_digest,
		       total_size_bytes, architecture, os, is_index, raw_json, pushed_by, commit_sha, workflow_run_id, created_at
		FROM container_manifests
		WHERE container_repo_id = ?
		ORDER BY created_at DESC, id DESC
	`, containerRepoID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	list := make([]ContainerManifest, 0)
	for rows.Next() {
		m, err := scanContainerManifest(rows)
		if err != nil {
			return nil, err
		}
		list = append(list, *m)
	}
	return list, nil
}

func ListContainerTags(containerRepoID int64) ([]ContainerTag, error) {
	if DB == nil {
		return nil, nil
	}
	rows, err := DB.Query(`
		SELECT t.id, t.container_repo_id, t.tag, t.digest, t.manifest_id,
		       COALESCE(m.architecture, ''), COALESCE(m.os, ''), COALESCE(m.total_size_bytes, 0),
		       t.pushed_by, t.updated_at
		FROM container_tags t
		JOIN container_manifests m ON m.id = t.manifest_id
		WHERE t.container_repo_id = ?
		ORDER BY t.updated_at DESC, t.id DESC
	`, containerRepoID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	tags := make([]ContainerTag, 0)
	for rows.Next() {
		var t ContainerTag
		if err := rows.Scan(&t.ID, &t.ContainerRepoID, &t.Tag, &t.Digest, &t.ManifestID, &t.Architecture, &t.OS, &t.SizeBytes, &t.PushedBy, &t.UpdatedAt); err != nil {
			return nil, err
		}
		tags = append(tags, t)
	}
	return tags, nil
}

func DeleteContainerRef(containerRepoID int64, ref string) error {
	if DB == nil {
		return nil
	}
	if strings.HasPrefix(ref, "sha256:") {
		_, err := DB.Exec(`DELETE FROM container_manifests WHERE container_repo_id = ? AND digest = ?`, containerRepoID, ref)
		return err
	}
	_, err := DB.Exec(`DELETE FROM container_tags WHERE container_repo_id = ? AND tag = ?`, containerRepoID, ref)
	return err
}

func ContainerBlobIsReferenced(digest string) bool {
	if DB == nil {
		return false
	}
	var cnt int
	_ = DB.QueryRow(`SELECT COUNT(*) FROM container_manifest_refs WHERE blob_digest = ?`, digest).Scan(&cnt)
	return cnt > 0
}

func GetReferencedContainerBlobDigests() (map[string]bool, error) {
	refs := make(map[string]bool)
	if DB == nil {
		return refs, nil
	}
	rows, err := DB.Query(`SELECT DISTINCT blob_digest FROM container_manifest_refs`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	for rows.Next() {
		var d string
		if err := rows.Scan(&d); err == nil {
			refs[d] = true
		}
	}
	return refs, nil
}

func GetContainerRetentionPolicy(ownerName string) (*ContainerRetentionPolicy, error) {
	if DB == nil {
		return &ContainerRetentionPolicy{OwnerName: ownerName, KeepLastTags: 20, ExpireUntaggedDays: 7}, nil
	}
	var p ContainerRetentionPolicy
	err := DB.QueryRow(`
		SELECT id, owner_name, keep_last_tags, expire_untagged_days, updated_at
		FROM container_retention_policies
		WHERE owner_name = ? COLLATE NOCASE
	`, ownerName).Scan(&p.ID, &p.OwnerName, &p.KeepLastTags, &p.ExpireUntaggedDays, &p.UpdatedAt)
	if err == sql.ErrNoRows {
		return &ContainerRetentionPolicy{OwnerName: ownerName, KeepLastTags: 20, ExpireUntaggedDays: 7}, nil
	}
	if err != nil {
		return nil, err
	}
	return &p, nil
}

func SetContainerRetentionPolicy(ownerName string, keepLastTags, expireUntaggedDays int) (*ContainerRetentionPolicy, error) {
	if DB == nil {
		return nil, errors.New("database not initialized")
	}
	if keepLastTags < 1 {
		keepLastTags = 1
	}
	if expireUntaggedDays < 0 {
		expireUntaggedDays = 0
	}
	_, err := DB.Exec(`
		INSERT INTO container_retention_policies (owner_name, keep_last_tags, expire_untagged_days)
		VALUES (?, ?, ?)
		ON CONFLICT(owner_name) DO UPDATE SET
			keep_last_tags = excluded.keep_last_tags,
			expire_untagged_days = excluded.expire_untagged_days,
			updated_at = CURRENT_TIMESTAMP
	`, ownerName, keepLastTags, expireUntaggedDays)
	if err != nil {
		return nil, err
	}
	return GetContainerRetentionPolicy(ownerName)
}

// Package represents a native artifact package in the built-in artifactory.
type Package struct {
	ID            int64  `json:"id"`
	OwnerName     string `json:"owner_name"`
	PkgType       string `json:"pkg_type"`
	Name          string `json:"name"`
	FullName      string `json:"full_name"`
	Visibility    string `json:"visibility"`
	LinkedRepoID  int64  `json:"linked_repo_id"`
	Description   string `json:"description"`
	DownloadCount int64  `json:"download_count"`
	VersionCount  int    `json:"version_count,omitempty"`
	LatestVersion string `json:"latest_version,omitempty"`
	TotalBytes    int64  `json:"total_bytes,omitempty"`
	CreatedAt     string `json:"created_at"`
	UpdatedAt     string `json:"updated_at"`
}

// PackageVersion represents a published immutable/mutable version of an artifact package.
type PackageVersion struct {
	ID             int64         `json:"id"`
	PackageID      int64         `json:"package_id"`
	Version        string        `json:"version"`
	MetadataJSON   string        `json:"metadata_json"`
	TotalSizeBytes int64         `json:"total_size_bytes"`
	DownloadCount  int64         `json:"download_count"`
	CommitSHA      string        `json:"commit_sha,omitempty"`
	WorkflowRunID  int64         `json:"workflow_run_id,omitempty"`
	PublisherID    int64         `json:"publisher_id,omitempty"`
	FileCount      int           `json:"file_count,omitempty"`
	Files          []PackageFile `json:"files,omitempty"`
	CreatedAt      string        `json:"created_at"`
	UpdatedAt      string        `json:"updated_at"`
}

// PackageFile represents one uploaded file belonging to a PackageVersion.
type PackageFile struct {
	ID            int64  `json:"id"`
	VersionID     int64  `json:"version_id"`
	Filename      string `json:"filename"`
	BlobDigest    string `json:"blob_digest"`
	SHA1          string `json:"sha1"`
	MD5           string `json:"md5"`
	ContentType   string `json:"content_type"`
	SizeBytes     int64  `json:"size_bytes"`
	DownloadCount int64  `json:"download_count"`
	CreatedAt     string `json:"created_at"`
}

func scanPackageRow(row interface {
	Scan(dest ...any) error
}) (*Package, error) {
	p := &Package{}
	err := row.Scan(
		&p.ID, &p.OwnerName, &p.PkgType, &p.Name, &p.FullName,
		&p.Visibility, &p.LinkedRepoID, &p.Description, &p.DownloadCount,
		&p.CreatedAt, &p.UpdatedAt,
	)
	if err != nil {
		return nil, err
	}
	return p, nil
}

// PackageFullName builds the canonical package key (<owner>/<pkg_type>/<name>).
func PackageFullName(ownerName, pkgType, name string) string {
	return strings.ToLower(strings.TrimSpace(ownerName)) + "/" + strings.ToLower(strings.TrimSpace(pkgType)) + "/" + strings.TrimSpace(name)
}

// GetOrCreatePackage fetches a package by (owner, pkgType, name) or creates it.
func GetOrCreatePackage(ownerName, pkgType, name, visibility string, linkedRepoID int64, description string) (*Package, error) {
	if DB == nil {
		return nil, errors.New("database not initialized")
	}
	pkgType = strings.ToLower(strings.TrimSpace(pkgType))
	ownerName = strings.TrimSpace(ownerName)
	name = strings.TrimSpace(name)
	fullName := PackageFullName(ownerName, pkgType, name)
	if visibility == "" {
		visibility = "private"
	}
	_, err := DB.Exec(`
		INSERT INTO packages (owner_name, pkg_type, name, full_name, visibility, linked_repo_id, description)
		VALUES (?, ?, ?, ?, ?, ?, ?)
		ON CONFLICT(full_name) DO UPDATE SET
			linked_repo_id = CASE WHEN packages.linked_repo_id = 0 AND excluded.linked_repo_id > 0 THEN excluded.linked_repo_id ELSE packages.linked_repo_id END,
			description = CASE WHEN excluded.description != '' THEN excluded.description ELSE packages.description END,
			updated_at = CURRENT_TIMESTAMP
	`, ownerName, pkgType, name, fullName, visibility, linkedRepoID, description)
	if err != nil {
		return nil, err
	}
	return GetPackageByKey(ownerName, pkgType, name)
}

// GetPackageByKey loads a package by owner, type, and name.
func GetPackageByKey(ownerName, pkgType, name string) (*Package, error) {
	if DB == nil {
		return nil, errors.New("database not initialized")
	}
	fullName := PackageFullName(ownerName, pkgType, name)
	row := DB.QueryRow(`
		SELECT id, owner_name, pkg_type, name, full_name, visibility, linked_repo_id, description, download_count, created_at, updated_at
		FROM packages WHERE full_name = ?
	`, fullName)
	return scanPackageRow(row)
}

// GetPackageByID loads a package by its primary ID.
func GetPackageByID(id int64) (*Package, error) {
	if DB == nil {
		return nil, errors.New("database not initialized")
	}
	row := DB.QueryRow(`
		SELECT id, owner_name, pkg_type, name, full_name, visibility, linked_repo_id, description, download_count, created_at, updated_at
		FROM packages WHERE id = ?
	`, id)
	return scanPackageRow(row)
}

// ListPackages returns packages optionally filtered by owner, type, linked repo ID, and search query.
func ListPackages(ownerFilter, typeFilter string, linkedRepoID int64, search string, limit int) ([]Package, error) {
	if DB == nil {
		return nil, errors.New("database not initialized")
	}
	if limit <= 0 || limit > 500 {
		limit = 200
	}
	where := []string{"1=1"}
	var args []any
	if ownerFilter = strings.TrimSpace(ownerFilter); ownerFilter != "" {
		where = append(where, "p.owner_name = ?")
		args = append(args, ownerFilter)
	}
	if typeFilter = strings.TrimSpace(typeFilter); typeFilter != "" && typeFilter != "all" {
		where = append(where, "p.pkg_type = ?")
		args = append(args, strings.ToLower(typeFilter))
	}
	if linkedRepoID > 0 {
		where = append(where, "p.linked_repo_id = ?")
		args = append(args, linkedRepoID)
	}
	if search = strings.TrimSpace(search); search != "" {
		like := "%" + search + "%"
		where = append(where, "(p.name LIKE ? OR p.full_name LIKE ? OR p.description LIKE ?)")
		args = append(args, like, like, like)
	}
	args = append(args, limit)
	query := `
		SELECT p.id, p.owner_name, p.pkg_type, p.name, p.full_name, p.visibility, p.linked_repo_id, p.description, p.download_count,
			COALESCE((SELECT COUNT(*) FROM package_versions pv WHERE pv.package_id = p.id), 0) AS version_count,
			COALESCE((SELECT pv.version FROM package_versions pv WHERE pv.package_id = p.id ORDER BY pv.updated_at DESC, pv.id DESC LIMIT 1), '') AS latest_version,
			COALESCE((SELECT SUM(pv.total_size_bytes) FROM package_versions pv WHERE pv.package_id = p.id), 0) AS total_bytes,
			p.created_at, p.updated_at
		FROM packages p
		WHERE ` + strings.Join(where, " AND ") + `
		ORDER BY p.updated_at DESC, p.id DESC
		LIMIT ?`
	rows, err := DB.Query(query, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var list []Package
	for rows.Next() {
		var p Package
		if err := rows.Scan(
			&p.ID, &p.OwnerName, &p.PkgType, &p.Name, &p.FullName,
			&p.Visibility, &p.LinkedRepoID, &p.Description, &p.DownloadCount,
			&p.VersionCount, &p.LatestVersion, &p.TotalBytes,
			&p.CreatedAt, &p.UpdatedAt,
		); err != nil {
			return nil, err
		}
		list = append(list, p)
	}
	return list, rows.Err()
}

// UpdatePackageVisibility changes visibility and optional linked repository for a package.
func UpdatePackageVisibility(id int64, visibility string, linkedRepoID *int64) error {
	if DB == nil {
		return errors.New("database not initialized")
	}
	if linkedRepoID != nil {
		_, err := DB.Exec(`UPDATE packages SET visibility = ?, linked_repo_id = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`, visibility, *linkedRepoID, id)
		return err
	}
	_, err := DB.Exec(`UPDATE packages SET visibility = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`, visibility, id)
	return err
}

// DeletePackage deletes a package and cascades to its versions and files.
func DeletePackage(id int64) error {
	if DB == nil {
		return errors.New("database not initialized")
	}
	_, err := DB.Exec(`DELETE FROM packages WHERE id = ?`, id)
	return err
}

// SavePackageFile upserts a version and file record and recomputes total version size.
func SavePackageFile(pkgID int64, version, metadataJSON, commitSHA string, workflowRunID, publisherID int64, filename, blobDigest, sha1Hex, md5Hex, contentType string, sizeBytes int64) (*PackageVersion, *PackageFile, error) {
	if DB == nil {
		return nil, nil, errors.New("database not initialized")
	}
	if metadataJSON == "" {
		metadataJSON = "{}"
	}
	if contentType == "" {
		contentType = "application/octet-stream"
	}
	tx, err := DB.Begin()
	if err != nil {
		return nil, nil, err
	}
	defer tx.Rollback()

	_, err = tx.Exec(`
		INSERT INTO package_versions (package_id, version, metadata_json, commit_sha, workflow_run_id, publisher_id)
		VALUES (?, ?, ?, ?, ?, ?)
		ON CONFLICT(package_id, version) DO UPDATE SET
			metadata_json = CASE WHEN excluded.metadata_json != '{}' THEN excluded.metadata_json ELSE package_versions.metadata_json END,
			commit_sha = CASE WHEN excluded.commit_sha != '' THEN excluded.commit_sha ELSE package_versions.commit_sha END,
			workflow_run_id = CASE WHEN excluded.workflow_run_id > 0 THEN excluded.workflow_run_id ELSE package_versions.workflow_run_id END,
			publisher_id = CASE WHEN excluded.publisher_id > 0 THEN excluded.publisher_id ELSE package_versions.publisher_id END,
			updated_at = CURRENT_TIMESTAMP
	`, pkgID, version, metadataJSON, commitSHA, workflowRunID, publisherID)
	if err != nil {
		return nil, nil, err
	}

	var versionID int64
	if err := tx.QueryRow(`SELECT id FROM package_versions WHERE package_id = ? AND version = ?`, pkgID, version).Scan(&versionID); err != nil {
		return nil, nil, err
	}

	_, err = tx.Exec(`
		INSERT INTO package_files (version_id, filename, blob_digest, sha1, md5, content_type, size_bytes)
		VALUES (?, ?, ?, ?, ?, ?, ?)
		ON CONFLICT(version_id, filename) DO UPDATE SET
			blob_digest = excluded.blob_digest,
			sha1 = excluded.sha1,
			md5 = excluded.md5,
			content_type = excluded.content_type,
			size_bytes = excluded.size_bytes
	`, versionID, filename, blobDigest, sha1Hex, md5Hex, contentType, sizeBytes)
	if err != nil {
		return nil, nil, err
	}

	if _, err := tx.Exec(`
		UPDATE package_versions
		SET total_size_bytes = COALESCE((SELECT SUM(size_bytes) FROM package_files WHERE version_id = ?), 0),
			updated_at = CURRENT_TIMESTAMP
		WHERE id = ?
	`, versionID, versionID); err != nil {
		return nil, nil, err
	}
	if _, err := tx.Exec(`UPDATE packages SET updated_at = CURRENT_TIMESTAMP WHERE id = ?`, pkgID); err != nil {
		return nil, nil, err
	}

	if err := tx.Commit(); err != nil {
		return nil, nil, err
	}

	ver, err := GetPackageVersion(pkgID, version)
	if err != nil {
		return nil, nil, err
	}
	fileRec, err := GetPackageFile(versionID, filename)
	if err != nil {
		return ver, nil, err
	}
	return ver, fileRec, nil
}

// GetPackageVersion fetches a single version row for a package.
func GetPackageVersion(pkgID int64, version string) (*PackageVersion, error) {
	if DB == nil {
		return nil, errors.New("database not initialized")
	}
	v := &PackageVersion{}
	err := DB.QueryRow(`
		SELECT pv.id, pv.package_id, pv.version, pv.metadata_json, pv.total_size_bytes, pv.download_count,
			pv.commit_sha, pv.workflow_run_id, pv.publisher_id,
			COALESCE((SELECT COUNT(*) FROM package_files pf WHERE pf.version_id = pv.id), 0),
			pv.created_at, pv.updated_at
		FROM package_versions pv
		WHERE pv.package_id = ? AND pv.version = ?
	`, pkgID, version).Scan(
		&v.ID, &v.PackageID, &v.Version, &v.MetadataJSON, &v.TotalSizeBytes, &v.DownloadCount,
		&v.CommitSHA, &v.WorkflowRunID, &v.PublisherID, &v.FileCount, &v.CreatedAt, &v.UpdatedAt,
	)
	if err != nil {
		return nil, err
	}
	return v, nil
}

// GetPackageFile fetches one file record by version ID and filename.
func GetPackageFile(versionID int64, filename string) (*PackageFile, error) {
	if DB == nil {
		return nil, errors.New("database not initialized")
	}
	f := &PackageFile{}
	err := DB.QueryRow(`
		SELECT id, version_id, filename, blob_digest, sha1, md5, content_type, size_bytes, download_count, created_at
		FROM package_files WHERE version_id = ? AND filename = ?
	`, versionID, filename).Scan(
		&f.ID, &f.VersionID, &f.Filename, &f.BlobDigest, &f.SHA1, &f.MD5,
		&f.ContentType, &f.SizeBytes, &f.DownloadCount, &f.CreatedAt,
	)
	if err != nil {
		return nil, err
	}
	return f, nil
}

// ListPackageVersions lists all versions for a package (newest first), optionally including files.
func ListPackageVersions(pkgID int64, includeFiles bool) ([]PackageVersion, error) {
	if DB == nil {
		return nil, errors.New("database not initialized")
	}
	rows, err := DB.Query(`
		SELECT pv.id, pv.package_id, pv.version, pv.metadata_json, pv.total_size_bytes, pv.download_count,
			pv.commit_sha, pv.workflow_run_id, pv.publisher_id,
			COALESCE((SELECT COUNT(*) FROM package_files pf WHERE pf.version_id = pv.id), 0),
			pv.created_at, pv.updated_at
		FROM package_versions pv
		WHERE pv.package_id = ?
		ORDER BY pv.updated_at DESC, pv.id DESC
	`, pkgID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var list []PackageVersion
	for rows.Next() {
		var v PackageVersion
		if err := rows.Scan(
			&v.ID, &v.PackageID, &v.Version, &v.MetadataJSON, &v.TotalSizeBytes, &v.DownloadCount,
			&v.CommitSHA, &v.WorkflowRunID, &v.PublisherID, &v.FileCount, &v.CreatedAt, &v.UpdatedAt,
		); err != nil {
			return nil, err
		}
		list = append(list, v)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	if includeFiles {
		for i := range list {
			files, err := ListPackageFiles(list[i].ID)
			if err != nil {
				return nil, err
			}
			list[i].Files = files
		}
	}
	return list, nil
}

// ListPackageFiles returns all files attached to a package version.
func ListPackageFiles(versionID int64) ([]PackageFile, error) {
	if DB == nil {
		return nil, errors.New("database not initialized")
	}
	rows, err := DB.Query(`
		SELECT id, version_id, filename, blob_digest, sha1, md5, content_type, size_bytes, download_count, created_at
		FROM package_files WHERE version_id = ? ORDER BY filename ASC
	`, versionID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var files []PackageFile
	for rows.Next() {
		var f PackageFile
		if err := rows.Scan(
			&f.ID, &f.VersionID, &f.Filename, &f.BlobDigest, &f.SHA1, &f.MD5,
			&f.ContentType, &f.SizeBytes, &f.DownloadCount, &f.CreatedAt,
		); err != nil {
			return nil, err
		}
		files = append(files, f)
	}
	return files, rows.Err()
}

// DeletePackageVersion removes a version from a package (cascading to package_files).
func DeletePackageVersion(pkgID int64, version string) error {
	if DB == nil {
		return errors.New("database not initialized")
	}
	_, err := DB.Exec(`DELETE FROM package_versions WHERE package_id = ? AND version = ?`, pkgID, version)
	return err
}

// DeletePackageFile removes a single file from a version and refreshes total_size_bytes.
func DeletePackageFile(versionID int64, filename string) error {
	if DB == nil {
		return errors.New("database not initialized")
	}
	if _, err := DB.Exec(`DELETE FROM package_files WHERE version_id = ? AND filename = ?`, versionID, filename); err != nil {
		return err
	}
	_, err := DB.Exec(`
		UPDATE package_versions
		SET total_size_bytes = COALESCE((SELECT SUM(size_bytes) FROM package_files WHERE version_id = ?), 0),
			updated_at = CURRENT_TIMESTAMP
		WHERE id = ?
	`, versionID, versionID)
	return err
}

// IncrementPackageFileDownloads bumps download counters on file, version, and package rows.
func IncrementPackageFileDownloads(pkgID, versionID, fileID int64) {
	if DB == nil {
		return
	}
	_, _ = DB.Exec(`UPDATE package_files SET download_count = download_count + 1 WHERE id = ?`, fileID)
	_, _ = DB.Exec(`UPDATE package_versions SET download_count = download_count + 1 WHERE id = ?`, versionID)
	_, _ = DB.Exec(`UPDATE packages SET download_count = download_count + 1 WHERE id = ?`, pkgID)
}

// GetReferencedPackageBlobDigests returns every sha256:... blob digest currently referenced by package_files.
func GetReferencedPackageBlobDigests() (map[string]struct{}, error) {
	if DB == nil {
		return nil, errors.New("database not initialized")
	}
	rows, err := DB.Query(`SELECT DISTINCT blob_digest FROM package_files`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	refs := make(map[string]struct{})
	for rows.Next() {
		var d string
		if err := rows.Scan(&d); err != nil {
			return nil, err
		}
		if d != "" {
			refs[d] = struct{}{}
		}
	}
	return refs, rows.Err()
}


