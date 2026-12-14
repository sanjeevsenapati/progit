# ProGit Upgrade, Backup & Disaster Recovery Guide

## 1. Backup Strategy

To maintain transactional consistency across the SQLite database and Git bare repositories:
1. SQLite WAL checkpointing ensures pending writes are committed to the main database file.
2. The SQLite database is safely copied (using SQLite `.backup` API or online copy).
3. The repository directory is archived.

### Built-in Web UI & API Hot Backups & Scheduled Retention (`v3.8.0+`)
In ProGit `v3.8.0+`, Super Admins can manage backups directly from **Admin &rarr; Storage, DB & Backups** without SSHing into the host:
1. **Live Telemetry**: View byte-level usage across Git repositories, SQLite DB + WAL, Container Registry, Artifactory, Actions Cache/Logs, and stored Backup Archives (`GET /api/v1/admin/storage`).
2. **Atomic Hot Archives**: Click **Create Backup Archive Now** (`POST /api/v1/admin/backups`) to execute a non-blocking SQLite `VACUUM INTO` snapshot combined with repositories and optional Container Registry & Artifactory stores into a `.tar.gz` archive containing a SHA-256 verified `manifest.json`.
3. **Scheduled Automatic Backups**: Configure periodic intervals, subsystem inclusion toggles, and automatic `keep_last` rotation pruning via **Scheduled Backups** (`PUT /api/v1/admin/backups/schedule`).

### Automated CLI Backup Script (Container Hosts)
Run:
```bash
./podman/backup.sh
```
This generates a timestamped tarball in `./backups/progit-backup-YYYYMMDD-HHMMSS.tar.gz`.

---

## 2. Disaster Recovery & Restore

### Web UI / API Live Restore (`v3.8.0+`)
Upload an external `.tar.gz` archive (`POST /api/v1/admin/backups/upload`) or select an existing archive in the **Backup Archives & Point-in-Time Restore** table and click **Restore**. ProGit verifies `manifest.json` SHA-256 digests before atomically replacing SQLite database, Git repositories, and archived registry/artifactory state.

### CLI Script Restore
To restore offline from a backup:
```bash
./podman/restore.sh ./backups/progit-backup-YYYYMMDD-HHMMSS.tar.gz
```
The script will:
1. Stop the active ProGit container.
2. Restore the database file and repositories into the persistent volumes.
3. Restart the container and execute health checks.

---

## 3. Upgrades

Upgrades are non-destructive and preserve persistent volume state:
```bash
# 1. Take a preventative backup
./podman/backup.sh

# 2. Build the updated image
./podman/build.sh

# 3. Update the container
./podman/update.sh
```

ProGit automatically executes database migrations upon startup. If migrations are pending, they will apply transactionally without losing any user accounts, repository objects, or settings.

