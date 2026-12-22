# Aradhya CRM — Production Deployment Guide (Ubuntu VPS)

This guide covers deploying Aradhya CRM securely on **Ubuntu 22.04 / 24.04 LTS** with Node.js, PostgreSQL 16, Nginx, PM2, and Let's Encrypt SSL.

---

## 1. Server Preparation

```bash
sudo apt update && sudo apt upgrade -y
sudo apt install -y curl git nginx postgresql postgresql-contrib certbot python3-certbot-nginx ufw
```

Install Node.js 20 LTS (or 22 LTS):
```bash
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
sudo apt install -y nodejs
sudo npm install -g pm2
```

Firewall setup:
```bash
sudo ufw allow OpenSSH
sudo ufw allow 'Nginx Full'
sudo ufw enable
```

*(Optional)* Install Redis if you want BullMQ queue mode:
```bash
sudo apt install -y redis-server
sudo systemctl enable --now redis-server
```

---

## 2. PostgreSQL Setup

```bash
sudo -u postgres psql
```
```sql
CREATE USER aradhya_user WITH PASSWORD 'STRONG_RANDOM_DB_PASSWORD';
CREATE DATABASE aradhya_crm OWNER aradhya_user;
GRANT ALL PRIVILEGES ON DATABASE aradhya_crm TO aradhya_user;
\q
```

---

## 3. Deploy Application

```bash
sudo mkdir -p /var/www/aradhya-crm
sudo chown -R $USER:$USER /var/www/aradhya-crm
cd /var/www/aradhya-crm
git clone <your-repo-url> .

npm ci --omit=dev
# If compiling Tailwind CSS on server, run `npm ci && npm run build:css && npm prune --omit=dev`
npm run build:css
```

Create production `.env`:
```bash
cp .env.example .env
nano .env
```
Required production settings:
- `NODE_ENV=production`
- `APP_URL=https://crm.yourdomain.com`
- `TRUST_PROXY=1`
- `COOKIE_SECURE=true`
- `SESSION_SECRET=<64+ random chars>`
- `ENCRYPTION_KEY=<64 hex chars (32 bytes)>`
- `DB_HOST=127.0.0.1`, `DB_NAME=aradhya_crm`, `DB_USER=aradhya_user`, `DB_PASSWORD=...`
- *(Optional)* `REDIS_URL=redis://127.0.0.1:6379`
- Change or remove default `SEED_*` passwords immediately after initial seeding!

Lock down `.env` permissions:
```bash
chmod 600 .env
```

Run migrations & seeders:
```bash
NODE_ENV=production npm run db:migrate
NODE_ENV=production npm run db:seed
```

---

## 4. Process Management (PM2)

Create `ecosystem.config.js`:
```js
module.exports = {
  apps: [
    {
      name: 'aradhya-crm',
      script: 'server.js',
      instances: 1, // Increase with Redis + Socket.IO Redis adapter if scaling horizontally
      exec_mode: 'fork',
      env: { NODE_ENV: 'production' },
      max_memory_restart: '512M',
      error_file: './logs/pm2-error.log',
      out_file: './logs/pm2-out.log',
      merge_logs: true,
    },
  ],
};
```

Start and persist across reboots:
```bash
pm2 start ecosystem.config.js
pm2 save
pm2 startup
```

---

## 5. Nginx Reverse Proxy (with WebSocket support for Socket.IO)

Create `/etc/nginx/sites-available/aradhya-crm`:
```nginx
server {
    listen 80;
    server_name crm.yourdomain.com;
    client_max_body_size 12M;

    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_read_timeout 90s;
    }
}
```

Enable & verify:
```bash
sudo ln -s /etc/nginx/sites-available/aradhya-crm /etc/nginx/sites-enabled/
sudo nginx -t
sudo systemctl reload nginx
```

---

## 6. SSL Certificate (Let's Encrypt)

```bash
sudo certbot --nginx -d crm.yourdomain.com
sudo certbot renew --dry-run
```

---

## 7. Automated Daily PostgreSQL Backups

```bash
chmod +x /var/www/aradhya-crm/database/backup.sh
sudo mkdir -p /var/backups/aradhya-crm
```

Add to crontab (`crontab -e`):
```cron
0 2 * * * DB_USER=aradhya_user DB_NAME=aradhya_crm PGPASSWORD='STRONG_RANDOM_DB_PASSWORD' /var/www/aradhya-crm/database/backup.sh >> /var/log/crm-backup.log 2>&1
```

Restore example:
```bash
gunzip -c /var/backups/aradhya-crm/aradhya_crm_YYYYMMDD_HHMMSS.sql.gz | psql -U aradhya_user -d aradhya_crm
```

---

## 8. Monitoring & Health Checks
- Health endpoint: `GET https://crm.yourdomain.com/api/v1/health`
- Logs: `pm2 logs aradhya-crm`, `/var/www/aradhya-crm/logs/error.log`, `/var/www/aradhya-crm/logs/combined.log`
- Metrics & uptime: attach PM2 monitoring, Uptime Kuma, or Prometheus/Grafana pointing at `/api/v1/health`.
- Rotation: Winston automatically rotates files at 5–10 MB (`maxFiles: 5–7`).
