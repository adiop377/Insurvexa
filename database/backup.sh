#!/usr/bin/env bash
# Automated PostgreSQL Backup Script for Aradhya CRM
# Usage: ./database/backup.sh
# Cron example (daily 2:00 AM): 0 2 * * * /var/www/aradhya-crm/database/backup.sh >> /var/log/crm-backup.log 2>&1

set -euo pipefail

BACKUP_DIR="${BACKUP_DIR:-/var/backups/aradhya-crm}"
RETENTION_DAYS="${RETENTION_DAYS:-14}"
DB_NAME="${DB_NAME:-aradhya_crm}"
DB_USER="${DB_USER:-postgres}"
DB_HOST="${DB_HOST:-127.0.0.1}"
DB_PORT="${DB_PORT:-5432}"
TIMESTAMP="$(date +%Y%m%d_%H%M%S)"
FILE="${BACKUP_DIR}/${DB_NAME}_${TIMESTAMP}.sql.gz"

mkdir -p "$BACKUP_DIR"

echo "[$(date -Is)] Starting backup of ${DB_NAME}..."
pg_dump -h "$DB_HOST" -p "$DB_PORT" -U "$DB_USER" -F p "$DB_NAME" | gzip > "$FILE"
chmod 600 "$FILE"

echo "[$(date -Is)] Backup created: ${FILE}"

# Prune old backups
find "$BACKUP_DIR" -name "${DB_NAME}_*.sql.gz" -type f -mtime +"$RETENTION_DAYS" -delete
echo "[$(date -Is)] Pruned backups older than ${RETENTION_DAYS} days."
