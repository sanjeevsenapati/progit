package backup

import (
	"archive/tar"
	"compress/gzip"
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"sync"
	"syscall"
	"time"

	"progit.io/progit/internal/config"
	"progit.io/progit/internal/database"
)

// BackupOptions controls what subsystems are archived in a backup bundle.
type BackupOptions struct {
	OutputPath      string `json:"output_path,omitempty"`
	Trigger         string `json:"trigger,omitempty"` // "manual", "scheduled", "cli"
	IncludeRegistry bool   `json:"include_registry"`
	IncludePackages bool   `json:"include_packages"`
	IncludeConfig   bool   `json:"include_config"`
	Version         string `json:"version,omitempty"`
}

// BackupManifest is embedded as manifest.json at the root of each .tar.gz archive.
type BackupManifest struct {
	Version           string `json:"version"`
	CreatedAt         string `json:"created_at"`
	Trigger           string `json:"trigger"`
	DBSHA256          string `json:"db_sha256"`
	DBSizeBytes       int64  `json:"db_size_bytes"`
	RepositoriesCount int    `json:"repositories_count"`
	UsersCount        int    `json:"users_count"`
	IncludesRegistry  bool   `json:"includes_registry"`
	IncludesPackages  bool   `json:"includes_packages"`
}

// BackupEntry represents one stored .tar.gz archive on disk.
type BackupEntry struct {
	Filename  string          `json:"filename"`
	SizeBytes int64           `json:"size_bytes"`
	CreatedAt string          `json:"created_at"`
	Manifest  *BackupManifest `json:"manifest,omitempty"`
	Verified  bool            `json:"verified"`
}

// BackupSchedule defines the automatic background backup cadence and retention.
type BackupSchedule struct {
	Enabled         bool   `json:"enabled"`
	IntervalHours   int    `json:"interval_hours"`
	KeepLast        int    `json:"keep_last"`
	IncludeRegistry bool   `json:"include_registry"`
	IncludePackages bool   `json:"include_packages"`
	LastRunAt       string `json:"last_run_at,omitempty"`
	NextRunAt       string `json:"next_run_at,omitempty"`
	LastStatus      string `json:"last_status,omitempty"`
	LastArchive     string `json:"last_archive,omitempty"`
}

// StorageReport summarizes disk capacity, SQLite database metrics, and subsystem sizes.
type StorageReport struct {
	DataRoot             string         `json:"data_root"`
	BackupsDir           string         `json:"backups_dir"`
	DatabasePath         string         `json:"database_path"`
	DatabaseBytes        int64          `json:"database_bytes"`
	WALBytes             int64          `json:"wal_bytes"`
	SHMBytes             int64          `json:"shm_bytes"`
	DatabaseJournalMode  string         `json:"database_journal_mode"`
	DatabasePageSize     int64          `json:"database_page_size"`
	DatabasePageCount    int64          `json:"database_page_count"`
	DatabaseFreelist     int64          `json:"database_freelist"`
	RepositoriesPath     string         `json:"repositories_path"`
	RepositoriesBytes    int64          `json:"repositories_bytes"`
	RepositoriesFiles    int64          `json:"repositories_files"`
	RegistryBytes        int64          `json:"registry_bytes"`
	ArtifactoryBytes     int64          `json:"artifactory_bytes"`
	ActionsBytes         int64          `json:"actions_bytes"`
	BackupsBytes         int64          `json:"backups_bytes"`
	BackupsCount         int            `json:"backups_count"`
	TotalProGitBytes     int64          `json:"total_progit_bytes"`
	FilesystemTotalBytes int64          `json:"filesystem_total_bytes"`
	FilesystemFreeBytes  int64          `json:"filesystem_free_bytes"`
	Schedule             BackupSchedule `json:"schedule"`
	Backups              []BackupEntry  `json:"backups"`
}

var (
	opMu       sync.Mutex
	schedMu    sync.Mutex
	schedStop  context.CancelFunc
	schedWg    sync.WaitGroup
	appVersion = "3.8.0"
)

// SetVersion records the running binary version string for backup manifests.
func SetVersion(v string) {
	if strings.TrimSpace(v) != "" {
		appVersion = strings.TrimSpace(v)
	}
}

func dataBaseDir(cfg *config.Config) string {
	if cfg != nil {
		if cfg.Database.Path != "" {
			return filepath.Dir(cfg.Database.Path)
		}
		if cfg.Repository.Root != "" {
			return filepath.Dir(cfg.Repository.Root)
		}
	}
	return "data"
}

// BackupsDir returns the canonical directory storing ProGit backup archives.
func BackupsDir(cfg *config.Config) string {
	return filepath.Join(dataBaseDir(cfg), "backups")
}

func scheduleFilePath(cfg *config.Config) string {
	return filepath.Join(BackupsDir(cfg), "schedule.json")
}

// IsValidBackupFilename validates a backup archive filename against path traversal.
func IsValidBackupFilename(name string) bool {
	if name == "" || len(name) > 200 || !strings.HasSuffix(strings.ToLower(name), ".tar.gz") {
		return false
	}
	if strings.ContainsAny(name, `/\`) || strings.Contains(name, "..") {
		return false
	}
	return true
}

func fileSize(path string) int64 {
	fi, err := os.Stat(path)
	if err != nil {
		return 0
	}
	return fi.Size()
}

func dirStats(root string) (totalBytes int64, fileCount int64) {
	_ = filepath.Walk(root, func(_ string, info os.FileInfo, err error) error {
		if err != nil || info == nil || info.IsDir() {
			return nil
		}
		totalBytes += info.Size()
		fileCount++
		return nil
	})
	return totalBytes, fileCount
}

func fsSpace(path string) (totalBytes, freeBytes int64) {
	target := path
	for {
		if _, err := os.Stat(target); err == nil {
			break
		}
		parent := filepath.Dir(target)
		if parent == target {
			break
		}
		target = parent
	}
	var st syscall.Statfs_t
	if err := syscall.Statfs(target, &st); err != nil {
		return 0, 0
	}
	return int64(st.Blocks) * int64(st.Bsize), int64(st.Bavail) * int64(st.Bsize)
}

// LoadSchedule returns the current scheduled backup policy (safe defaults if absent).
func LoadSchedule(cfg *config.Config) BackupSchedule {
	schedMu.Lock()
	defer schedMu.Unlock()

	def := BackupSchedule{
		Enabled:         false,
		IntervalHours:   24,
		KeepLast:        7,
		IncludeRegistry: true,
		IncludePackages: true,
	}
	raw, err := os.ReadFile(scheduleFilePath(cfg))
	if err != nil {
		return def
	}
	if err := json.Unmarshal(raw, &def); err != nil {
		return def
	}
	if def.IntervalHours < 1 {
		def.IntervalHours = 24
	}
	if def.KeepLast < 1 {
		def.KeepLast = 7
	}
	return def
}

// SaveSchedule persists the scheduled backup policy and computes the next run timestamp.
func SaveSchedule(cfg *config.Config, s BackupSchedule) (BackupSchedule, error) {
	if s.IntervalHours < 1 {
		s.IntervalHours = 1
	}
	if s.IntervalHours > 8760 {
		s.IntervalHours = 8760
	}
	if s.KeepLast < 1 {
		s.KeepLast = 1
	}
	if s.KeepLast > 365 {
		s.KeepLast = 365
	}
	if s.Enabled && s.NextRunAt == "" {
		s.NextRunAt = time.Now().UTC().Add(time.Duration(s.IntervalHours) * time.Hour).Format(time.RFC3339)
	}
	if !s.Enabled {
		s.NextRunAt = ""
	}
	return writeScheduleLocked(cfg, s)
}

func writeScheduleLocked(cfg *config.Config, s BackupSchedule) (BackupSchedule, error) {
	schedMu.Lock()
	defer schedMu.Unlock()

	if err := os.MkdirAll(BackupsDir(cfg), 0o755); err != nil {
		return s, err
	}
	data, err := json.MarshalIndent(s, "", "  ")
	if err != nil {
		return s, err
	}
	if err := os.WriteFile(scheduleFilePath(cfg), data, 0o644); err != nil {
		return s, err
	}
	return s, nil
}

// InspectStorage collects disk, database, subsystem sizes, backups, and schedule info.
func InspectStorage(cfg *config.Config) (*StorageReport, error) {
	base := dataBaseDir(cfg)
	repoRoot := "./data/repositories"
	dbPath := "./data/progit.db"
	if cfg != nil {
		if cfg.Repository.Root != "" {
			repoRoot = cfg.Repository.Root
		}
		if cfg.Database.Path != "" {
			dbPath = cfg.Database.Path
		}
	}

	rep := &StorageReport{
		DataRoot:         base,
		BackupsDir:       BackupsDir(cfg),
		DatabasePath:     dbPath,
		DatabaseBytes:    fileSize(dbPath),
		WALBytes:         fileSize(dbPath + "-wal"),
		SHMBytes:         fileSize(dbPath + "-shm"),
		RepositoriesPath: repoRoot,
		Schedule:         LoadSchedule(cfg),
	}

	if database.DB != nil {
		var jm sql.NullString
		_ = database.DB.QueryRow(`PRAGMA journal_mode`).Scan(&jm)
		rep.DatabaseJournalMode = strings.ToUpper(jm.String)
		_ = database.DB.QueryRow(`PRAGMA page_size`).Scan(&rep.DatabasePageSize)
		_ = database.DB.QueryRow(`PRAGMA page_count`).Scan(&rep.DatabasePageCount)
		_ = database.DB.QueryRow(`PRAGMA freelist_count`).Scan(&rep.DatabaseFreelist)
	}

	rep.RepositoriesBytes, rep.RepositoriesFiles = dirStats(repoRoot)
	rep.RegistryBytes, _ = dirStats(filepath.Join(base, "registry"))
	rep.ArtifactoryBytes, _ = dirStats(filepath.Join(base, "packages"))
	rep.ActionsBytes, _ = dirStats(filepath.Join(base, "actions"))
	rep.BackupsBytes, _ = dirStats(rep.BackupsDir)

	rep.TotalProGitBytes = rep.DatabaseBytes + rep.WALBytes + rep.SHMBytes +
		rep.RepositoriesBytes + rep.RegistryBytes + rep.ArtifactoryBytes +
		rep.ActionsBytes + rep.BackupsBytes

	rep.FilesystemTotalBytes, rep.FilesystemFreeBytes = fsSpace(base)
	backups, err := ListBackups(cfg)
	if err == nil {
		rep.Backups = backups
		rep.BackupsCount = len(backups)
	}
	return rep, nil
}

// CreateBackup builds an atomic hot tar.gz archive of ProGit DB, repos, and selected artifact blobs.
func CreateBackup(cfg *config.Config, opts BackupOptions) (*BackupEntry, error) {
	opMu.Lock()
	defer opMu.Unlock()

	if opts.Trigger == "" {
		opts.Trigger = "manual"
	}
	ver := opts.Version
	if ver == "" {
		ver = appVersion
	}

	tempDir, err := os.MkdirTemp("", "progit-backup-*")
	if err != nil {
		return nil, fmt.Errorf("create temp backup dir: %w", err)
	}
	defer os.RemoveAll(tempDir)

	tempDB := filepath.Join(tempDir, "database.db")
	if err := database.CreateHotBackup(tempDB); err != nil {
		_ = database.CheckpointWAL()
		if err := copyFile(cfg.Database.Path, tempDB); err != nil {
			return nil, fmt.Errorf("snapshot database: %w", err)
		}
	}

	dbSHA, dbSize, err := sha256File(tempDB)
	if err != nil {
		return nil, fmt.Errorf("hash snapshot database: %w", err)
	}

	repoCount, _ := database.CountRepositories()
	userCount, _ := database.CountUsers()

	base := dataBaseDir(cfg)
	regDir := filepath.Join(base, "registry")
	pkgDir := filepath.Join(base, "packages")
	hasReg := opts.IncludeRegistry && dirExists(regDir)
	hasPkg := opts.IncludePackages && dirExists(pkgDir)

	manifest := &BackupManifest{
		Version:           ver,
		CreatedAt:         time.Now().UTC().Format(time.RFC3339),
		Trigger:           opts.Trigger,
		DBSHA256:          dbSHA,
		DBSizeBytes:       dbSize,
		RepositoriesCount: repoCount,
		UsersCount:        userCount,
		IncludesRegistry:  hasReg,
		IncludesPackages:  hasPkg,
	}
	manifestBytes, err := json.MarshalIndent(manifest, "", "  ")
	if err != nil {
		return nil, err
	}

	outPath := strings.TrimSpace(opts.OutputPath)
	if outPath == "" {
		if err := os.MkdirAll(BackupsDir(cfg), 0o755); err != nil {
			return nil, err
		}
		outPath = filepath.Join(BackupsDir(cfg), fmt.Sprintf("progit-backup-%s.tar.gz", time.Now().UTC().Format("20060102-150405")))
	} else {
		if err := os.MkdirAll(filepath.Dir(outPath), 0o755); err != nil {
			return nil, err
		}
	}

	tmpOut := outPath + ".tmp"
	if err := writeBackupArchive(tmpOut, manifestBytes, tempDB, cfg.Repository.Root, regDir, pkgDir, hasReg, hasPkg, opts.IncludeConfig); err != nil {
		_ = os.Remove(tmpOut)
		return nil, err
	}
	if err := os.Rename(tmpOut, outPath); err != nil {
		_ = os.Remove(tmpOut)
		return nil, err
	}

	fi, _ := os.Stat(outPath)
	var size int64
	if fi != nil {
		size = fi.Size()
	}
	return &BackupEntry{
		Filename:  filepath.Base(outPath),
		SizeBytes: size,
		CreatedAt: manifest.CreatedAt,
		Manifest:  manifest,
		Verified:  true,
	}, nil
}

func writeBackupArchive(outPath string, manifestBytes []byte, dbFile, repoRoot, regDir, pkgDir string, hasReg, hasPkg, includeConfig bool) error {
	f, err := os.Create(outPath)
	if err != nil {
		return err
	}
	defer f.Close()

	gw := gzip.NewWriter(f)
	tw := tar.NewWriter(gw)

	if err := addBytesToTar(tw, manifestBytes, "manifest.json"); err != nil {
		_ = tw.Close()
		_ = gw.Close()
		return err
	}
	if err := addFileToTar(tw, dbFile, "database.db"); err != nil {
		_ = tw.Close()
		_ = gw.Close()
		return err
	}
	if dirExists(repoRoot) {
		if err := addDirToTar(tw, repoRoot, "repositories"); err != nil {
			_ = tw.Close()
			_ = gw.Close()
			return err
		}
	}
	if hasReg {
		if err := addDirToTar(tw, regDir, "registry"); err != nil {
			_ = tw.Close()
			_ = gw.Close()
			return err
		}
	}
	if hasPkg {
		if err := addDirToTar(tw, pkgDir, "packages"); err != nil {
			_ = tw.Close()
			_ = gw.Close()
			return err
		}
	}
	if includeConfig {
		for _, p := range []string{"conf/app.ini", "data/config/app.ini", "/data/config/app.ini"} {
			if _, statErr := os.Stat(p); statErr == nil {
				_ = addFileToTar(tw, p, "conf/app.ini")
				break
			}
		}
	}

	if err := tw.Close(); err != nil {
		_ = gw.Close()
		return err
	}
	return gw.Close()
}

// ListBackups scans BackupsDir for stored archives and inspects each manifest.
func ListBackups(cfg *config.Config) ([]BackupEntry, error) {
	dir := BackupsDir(cfg)
	entries, err := os.ReadDir(dir)
	if err != nil {
		if os.IsNotExist(err) {
			return []BackupEntry{}, nil
		}
		return nil, err
	}
	list := make([]BackupEntry, 0, len(entries))
	for _, e := range entries {
		if e.IsDir() || !IsValidBackupFilename(e.Name()) {
			continue
		}
		fullPath := filepath.Join(dir, e.Name())
		fi, err := e.Info()
		if err != nil {
			continue
		}
		manifest, _ := InspectArchiveManifest(fullPath)
		createdAt := fi.ModTime().UTC().Format(time.RFC3339)
		if manifest != nil && manifest.CreatedAt != "" {
			createdAt = manifest.CreatedAt
		}
		list = append(list, BackupEntry{
			Filename:  e.Name(),
			SizeBytes: fi.Size(),
			CreatedAt: createdAt,
			Manifest:  manifest,
			Verified:  manifest != nil && manifest.DBSHA256 != "",
		})
	}
	sort.Slice(list, func(i, j int) bool {
		return list[i].CreatedAt > list[j].CreatedAt
	})
	return list, nil
}

// InspectArchiveManifest reads manifest.json from a backup .tar.gz without full extraction.
func InspectArchiveManifest(archivePath string) (*BackupManifest, error) {
	f, err := os.Open(archivePath)
	if err != nil {
		return nil, err
	}
	defer f.Close()

	gr, err := gzip.NewReader(f)
	if err != nil {
		return nil, err
	}
	defer gr.Close()

	tr := tar.NewReader(gr)
	for {
		hdr, err := tr.Next()
		if err == io.EOF {
			break
		}
		if err != nil {
			return nil, err
		}
		if hdr.Name == "manifest.json" {
			var m BackupManifest
			if err := json.NewDecoder(io.LimitReader(tr, 1024*1024)).Decode(&m); err != nil {
				return nil, err
			}
			return &m, nil
		}
	}
	return nil, errors.New("manifest.json missing from archive")
}

// DeleteBackup removes a stored backup archive safely.
func DeleteBackup(cfg *config.Config, filename string) error {
	if !IsValidBackupFilename(filename) {
		return errors.New("invalid backup filename")
	}
	return os.Remove(filepath.Join(BackupsDir(cfg), filename))
}

// PruneOldBackups deletes archives beyond keepLast newest entries.
func PruneOldBackups(cfg *config.Config, keepLast int) int {
	if keepLast < 1 {
		return 0
	}
	list, err := ListBackups(cfg)
	if err != nil || len(list) <= keepLast {
		return 0
	}
	deleted := 0
	for _, entry := range list[keepLast:] {
		if err := DeleteBackup(cfg, entry.Filename); err == nil {
			deleted++
		}
	}
	return deleted
}

// RestoreFromArchive verifies SHA-256 checksums, extracts into staging, swaps DB/files safely, and re-opens SQLite.
func RestoreFromArchive(cfg *config.Config, archivePath string) (*BackupManifest, error) {
	opMu.Lock()
	defer opMu.Unlock()

	stageDir, err := os.MkdirTemp("", "progit-restore-*")
	if err != nil {
		return nil, err
	}
	defer os.RemoveAll(stageDir)

	manifest, err := extractAndVerifyArchive(archivePath, stageDir)
	if err != nil {
		return nil, err
	}

	stagedDB := filepath.Join(stageDir, "database.db")
	if _, err := os.Stat(stagedDB); err != nil {
		return nil, errors.New("archive missing database.db")
	}
	actualSHA, _, err := sha256File(stagedDB)
	if err != nil {
		return nil, err
	}
	if manifest != nil && manifest.DBSHA256 != "" && !strings.EqualFold(manifest.DBSHA256, actualSHA) {
		return nil, fmt.Errorf("database checksum mismatch: expected %s got %s", manifest.DBSHA256, actualSHA)
	}

	// 1. Replace live SQLite database cleanly
	if database.DB != nil {
		_ = database.CheckpointWAL()
		_ = database.DB.Close()
		database.DB = nil
	}
	_ = os.Remove(cfg.Database.Path + "-wal")
	_ = os.Remove(cfg.Database.Path + "-shm")
	if err := os.MkdirAll(filepath.Dir(cfg.Database.Path), 0o755); err != nil {
		return nil, err
	}
	if err := copyFile(stagedDB, cfg.Database.Path); err != nil {
		_ = database.Init(cfg)
		return nil, fmt.Errorf("replace database: %w", err)
	}

	// 2. Replace repositories and optional registry/packages trees if present in archive
	base := dataBaseDir(cfg)
	swaps := []struct {
		staged string
		target string
	}{
		{filepath.Join(stageDir, "repositories"), cfg.Repository.Root},
		{filepath.Join(stageDir, "registry"), filepath.Join(base, "registry")},
		{filepath.Join(stageDir, "packages"), filepath.Join(base, "packages")},
	}
	for _, s := range swaps {
		if !dirExists(s.staged) {
			continue
		}
		if err := swapDirectory(s.staged, s.target); err != nil {
			_ = database.Init(cfg)
			return nil, fmt.Errorf("restore %s: %w", filepath.Base(s.target), err)
		}
	}

	if err := database.Init(cfg); err != nil {
		return nil, fmt.Errorf("re-initialize database after restore: %w", err)
	}
	return manifest, nil
}

func extractAndVerifyArchive(archivePath, destRoot string) (*BackupManifest, error) {
	f, err := os.Open(archivePath)
	if err != nil {
		return nil, err
	}
	defer f.Close()

	gr, err := gzip.NewReader(f)
	if err != nil {
		return nil, fmt.Errorf("invalid gzip archive: %w", err)
	}
	defer gr.Close()

	var manifest *BackupManifest
	tr := tar.NewReader(gr)
	for {
		hdr, err := tr.Next()
		if err == io.EOF {
			break
		}
		if err != nil {
			return nil, fmt.Errorf("corrupt tar stream: %w", err)
		}

		cleanName := filepath.Clean(strings.TrimPrefix(hdr.Name, "./"))
		if cleanName == "." || cleanName == "" {
			continue
		}
		if strings.HasPrefix(cleanName, "/") || strings.HasPrefix(cleanName, "..") || strings.Contains(cleanName, ".."+string(os.PathSeparator)) {
			return nil, fmt.Errorf("unsafe path in archive: %q", hdr.Name)
		}

		target := filepath.Join(destRoot, cleanName)
		if hdr.Typeflag == tar.TypeDir {
			if err := os.MkdirAll(target, 0o755); err != nil {
				return nil, err
			}
			continue
		}
		if hdr.Typeflag != tar.TypeReg {
			continue
		}
		if err := os.MkdirAll(filepath.Dir(target), 0o755); err != nil {
			return nil, err
		}
		out, err := os.OpenFile(target, os.O_CREATE|os.O_WRONLY|os.O_TRUNC, 0o644)
		if err != nil {
			return nil, err
		}
		if _, err := io.Copy(out, tr); err != nil {
			_ = out.Close()
			return nil, err
		}
		_ = out.Close()

		if cleanName == "manifest.json" {
			if raw, readErr := os.ReadFile(target); readErr == nil {
				var m BackupManifest
				if json.Unmarshal(raw, &m) == nil {
					manifest = &m
				}
			}
		}
	}
	return manifest, nil
}

func swapDirectory(staged, target string) error {
	oldBackup := target + ".pre-restore-" + fmt.Sprintf("%d", time.Now().UnixNano())
	if err := os.MkdirAll(filepath.Dir(target), 0o755); err != nil {
		return err
	}
	hasExisting := dirExists(target)
	if hasExisting {
		if err := os.Rename(target, oldBackup); err != nil {
			return err
		}
	}
	if err := os.Rename(staged, target); err != nil {
		// Copy across filesystems if os.Rename crosses mount points (/tmp vs workspace)
		if cpErr := copyDir(staged, target); cpErr != nil {
			if hasExisting {
				_ = os.Rename(oldBackup, target)
			}
			return cpErr
		}
	}
	if hasExisting {
		_ = os.RemoveAll(oldBackup)
	}
	return nil
}

// StartScheduler launches the autonomous scheduled backup loop cleanly.
func StartScheduler(cfg *config.Config) {
	StopScheduler()
	ctx, cancel := context.WithCancel(context.Background())
	schedStop = cancel

	schedWg.Add(1)
	go func() {
		defer schedWg.Done()
		ticker := time.NewTicker(1 * time.Minute)
		defer ticker.Stop()
		for {
			select {
			case <-ctx.Done():
				return
			case <-ticker.C:
				runScheduledTick(cfg)
			}
		}
	}()
}

// StopScheduler gracefully halts the background scheduled backup worker.
func StopScheduler() {
	if schedStop != nil {
		schedStop()
		schedWg.Wait()
		schedStop = nil
	}
}

func runScheduledTick(cfg *config.Config) {
	s := LoadSchedule(cfg)
	if !s.Enabled {
		return
	}
	now := time.Now().UTC()
	due := s.NextRunAt == ""
	if !due {
		if nextAt, err := time.Parse(time.RFC3339, s.NextRunAt); err == nil {
			due = !now.Before(nextAt)
		} else {
			due = true
		}
	}
	if !due {
		return
	}

	entry, err := CreateBackup(cfg, BackupOptions{
		Trigger:         "scheduled",
		IncludeRegistry: s.IncludeRegistry,
		IncludePackages: s.IncludePackages,
		IncludeConfig:   true,
	})
	s.LastRunAt = now.Format(time.RFC3339)
	s.NextRunAt = now.Add(time.Duration(s.IntervalHours) * time.Hour).Format(time.RFC3339)
	if err != nil {
		s.LastStatus = "error: " + err.Error()
		log.Printf("[BackupScheduler] Scheduled backup failed: %v", err)
	} else {
		s.LastStatus = "ok"
		s.LastArchive = entry.Filename
		pruned := PruneOldBackups(cfg, s.KeepLast)
		log.Printf("[BackupScheduler] Scheduled backup %s created (%d bytes, pruned=%d)", entry.Filename, entry.SizeBytes, pruned)
	}
	_, _ = writeScheduleLocked(cfg, s)
}

func sha256File(path string) (string, int64, error) {
	f, err := os.Open(path)
	if err != nil {
		return "", 0, err
	}
	defer f.Close()
	h := sha256.New()
	n, err := io.Copy(h, f)
	if err != nil {
		return "", 0, err
	}
	return hex.EncodeToString(h.Sum(nil)), n, nil
}

func copyFile(src, dst string) error {
	in, err := os.Open(src)
	if err != nil {
		return err
	}
	defer in.Close()
	out, err := os.OpenFile(dst, os.O_CREATE|os.O_WRONLY|os.O_TRUNC, 0o644)
	if err != nil {
		return err
	}
	defer out.Close()
	if _, err := io.Copy(out, in); err != nil {
		return err
	}
	return out.Close()
}

func copyDir(src, dst string) error {
	return filepath.Walk(src, func(path string, info os.FileInfo, err error) error {
		if err != nil {
			return err
		}
		rel, err := filepath.Rel(src, path)
		if err != nil {
			return err
		}
		target := filepath.Join(dst, rel)
		if info.IsDir() {
			return os.MkdirAll(target, 0o755)
		}
		if err := os.MkdirAll(filepath.Dir(target), 0o755); err != nil {
			return err
		}
		return copyFile(path, target)
	})
}

func dirExists(path string) bool {
	fi, err := os.Stat(path)
	return err == nil && fi.IsDir()
}

func addBytesToTar(tw *tar.Writer, data []byte, tarName string) error {
	hdr := &tar.Header{
		Name:    tarName,
		Size:    int64(len(data)),
		Mode:    0o644,
		ModTime: time.Now().UTC(),
	}
	if err := tw.WriteHeader(hdr); err != nil {
		return err
	}
	_, err := tw.Write(data)
	return err
}

func addFileToTar(tw *tar.Writer, filePath, tarName string) error {
	info, err := os.Stat(filePath)
	if err != nil {
		return err
	}
	hdr, err := tar.FileInfoHeader(info, "")
	if err != nil {
		return err
	}
	hdr.Name = filepath.ToSlash(tarName)
	if err := tw.WriteHeader(hdr); err != nil {
		return err
	}
	f, err := os.Open(filePath)
	if err != nil {
		return err
	}
	defer f.Close()
	_, err = io.Copy(tw, f)
	return err
}

func addDirToTar(tw *tar.Writer, dirPath, tarPrefix string) error {
	return filepath.Walk(dirPath, func(path string, info os.FileInfo, err error) error {
		if err != nil {
			return nil
		}
		relPath, err := filepath.Rel(dirPath, path)
		if err != nil || relPath == "." {
			return nil
		}
		tarName := filepath.ToSlash(filepath.Join(tarPrefix, relPath))
		hdr, err := tar.FileInfoHeader(info, "")
		if err != nil {
			return nil
		}
		hdr.Name = tarName
		if info.IsDir() {
			hdr.Name += "/"
			return tw.WriteHeader(hdr)
		}
		if !info.Mode().IsRegular() {
			return nil
		}
		if err := tw.WriteHeader(hdr); err != nil {
			return err
		}
		f, err := os.Open(path)
		if err != nil {
			return nil
		}
		defer f.Close()
		_, err = io.Copy(tw, f)
		return err
	})
}
