package backup

import (
	"archive/tar"
	"compress/gzip"
	"os"
	"path/filepath"
	"testing"
	"time"

	"progit.io/progit/internal/config"
	"progit.io/progit/internal/database"
)

func TestCreateInspectRestoreBackupAndSchedule(t *testing.T) {
	tmp := t.TempDir()
	cfg := config.DefaultConfig()
	cfg.Database.Path = filepath.Join(tmp, "progit.db")
	cfg.Repository.Root = filepath.Join(tmp, "repositories")
	config.App = cfg

	if err := database.Init(cfg); err != nil {
		t.Fatalf("database.Init: %v", err)
	}
	defer func() {
		if database.DB != nil {
			_ = database.DB.Close()
		}
	}()

	u, err := database.CreateUser("bk_admin", "bk@example.com", "hash", "Backup Admin", true)
	if err != nil {
		t.Fatalf("CreateUser: %v", err)
	}
	_, _ = database.CreateRepository(u.ID, "core-repo", "Test repo", false)
	_ = os.MkdirAll(filepath.Join(cfg.Repository.Root, "bk_admin", "core-repo.git"), 0o755)
	_ = os.WriteFile(filepath.Join(cfg.Repository.Root, "bk_admin", "core-repo.git", "HEAD"), []byte("ref: refs/heads/main\n"), 0o644)
	_ = os.MkdirAll(filepath.Join(tmp, "packages", "blobs", "sha256", "aa"), 0o755)
	_ = os.WriteFile(filepath.Join(tmp, "packages", "blobs", "sha256", "aa", "aablob"), []byte("ARTIFACT_BYTES"), 0o644)

	entry, err := CreateBackup(cfg, BackupOptions{
		Trigger:         "manual",
		IncludeRegistry: true,
		IncludePackages: true,
	})
	if err != nil {
		t.Fatalf("CreateBackup: %v", err)
	}
	if !entry.Verified || entry.Manifest == nil || entry.Manifest.UsersCount != 1 {
		t.Fatalf("unexpected backup entry: %+v", entry)
	}

	storage, err := InspectStorage(cfg)
	if err != nil {
		t.Fatalf("InspectStorage: %v", err)
	}
	if storage.BackupsCount != 1 || storage.ArtifactoryBytes <= 0 || storage.RepositoriesBytes <= 0 {
		t.Fatalf("unexpected storage breakdown: %+v", storage)
	}

	// Mutate state after backup, then restore and verify reversion
	_, _ = database.CreateUser("after_backup", "after@example.com", "hash", "After", false)
	_ = os.RemoveAll(filepath.Join(tmp, "packages"))

	archivePath := filepath.Join(BackupsDir(cfg), entry.Filename)
	manifest, err := RestoreFromArchive(cfg, archivePath)
	if err != nil {
		t.Fatalf("RestoreFromArchive: %v", err)
	}
	if manifest == nil || manifest.UsersCount != 1 {
		t.Fatalf("unexpected restore manifest: %+v", manifest)
	}
	cnt, _ := database.CountUsers()
	if cnt != 1 {
		t.Fatalf("expected restored DB to have 1 user, got %d", cnt)
	}
	if got, err := os.ReadFile(filepath.Join(tmp, "packages", "blobs", "sha256", "aa", "aablob")); err != nil || string(got) != "ARTIFACT_BYTES" {
		t.Fatalf("expected restored package blob, got %q err=%v", string(got), err)
	}

	// Path traversal rejection in archive extractor
	badArchive := filepath.Join(BackupsDir(cfg), "bad-traversal.tar.gz")
	f, _ := os.Create(badArchive)
	gw := gzip.NewWriter(f)
	tw := tar.NewWriter(gw)
	_ = addBytesToTar(tw, []byte("evil"), "../escape.txt")
	_ = tw.Close()
	_ = gw.Close()
	_ = f.Close()
	if _, err := RestoreFromArchive(cfg, badArchive); err == nil {
		t.Fatalf("expected path traversal archive to fail restore")
	}
	_ = DeleteBackup(cfg, "bad-traversal.tar.gz")

	// Scheduled backup due tick + retention pruning
	sched, err := SaveSchedule(cfg, BackupSchedule{
		Enabled:         true,
		IntervalHours:   6,
		KeepLast:        1,
		IncludeRegistry: true,
		IncludePackages: true,
		NextRunAt:       time.Now().UTC().Add(-1 * time.Minute).Format(time.RFC3339),
	})
	if err != nil || !sched.Enabled {
		t.Fatalf("SaveSchedule failed: %+v err=%v", sched, err)
	}
	runScheduledTick(cfg)
	afterSched := LoadSchedule(cfg)
	if afterSched.LastStatus != "ok" || afterSched.LastArchive == "" {
		t.Fatalf("expected scheduled tick to succeed, got %+v", afterSched)
	}
	if list, _ := ListBackups(cfg); len(list) != 1 {
		t.Fatalf("expected KeepLast=1 retention prune to leave 1 archive, got %d", len(list))
	}
}
