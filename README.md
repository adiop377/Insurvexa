# Aradhya CRM — Multi-Tenant SaaS Platform

Production-ready, multi-tenant Customer Relationship Management (CRM) SaaS platform built with **Node.js, Express, EJS, Tailwind CSS, PostgreSQL, Sequelize, Socket.IO, Node-Cron / BullMQ, Nodemailer, ExcelJS, PDFKit, and Official Meta WhatsApp Business Cloud API**.

Designed for insurance agencies, sales agencies, marketing agencies, telecalling teams, real estate firms, and general B2B/B2C sales teams.

---

## Quick Start (Local Development)

### 1. Prerequisites
- **Node.js** `>= 18.x` (tested on Node `24.13.0`)
- **PostgreSQL** `>= 14.x` (recommended `16.x`)
- **Redis** *(optional — leave `REDIS_URL` empty to use the built-in `node-cron` + PostgreSQL lock fallback)*

### 2. Install & Configure
```bash
npm install
cp .env.example .env
```
Edit `.env` with your PostgreSQL credentials (`DATABASE_URL` or `DB_HOST`/`DB_USER`/`DB_PASSWORD`/`DB_NAME`), strong `SESSION_SECRET` (32+ chars), and `ENCRYPTION_KEY` (64 hex chars).

Generate strong keys:
```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

### 3. Build Tailwind CSS
```bash
npm run build:css
```

### 4. Create Database, Migrate & Seed
```sql
CREATE DATABASE aradhya_crm;
```
```bash
npm run db:migrate
npm run db:seed
```

### 5. Run the Server
```bash
npm run dev    # development with nodemon
npm start      # production
```
Visit `http://localhost:3000`.

### Default Seeded Accounts (change immediately!)
Configured via `.env` (`SEED_*` variables):
- **Super Admin**: `superadmin@aradhyacrm.com` / `ChangeMe@123!`
- **Demo Org Admin (Acme Insurance)**: `admin@acmeinsurance.com` / `ChangeMe@123!`
- **Demo Manager**: `manager@acmeinsurance.com` / `ChangeMe@123!`
- **Demo Agents**: `rohan@acmeinsurance.com` / `sneha@acmeinsurance.com` (`ChangeMe@123!`)

---

## Architecture Highlights
- **MVC + Service Layer**: `config`, `controllers`, `models`, `routes`, `middleware`, `services`, `utils`, `validators`, `views`, `public`, `database`, `migrations`, `seeders`, `jobs`, `sockets`, `tests`.
- **Multi-Tenancy**: Strict `organization_id` data isolation across every tenant table, middleware (`req.tenantId`), Socket.IO rooms (`org:{id}`), and service queries.
- **RBAC**: `super_admin`, `org_admin`, `manager`, `employee` with granular permissions stored in PostgreSQL and enforced on every backend route.
- **Security**: `bcryptjs`, PostgreSQL-backed sessions (`connect-pg-simple`), session regeneration on login, account lockout, login history, custom timing-safe CSRF protection, Helmet CSP, rate limiting, Zod validation, CSV formula injection protection, AES-256-GCM encryption for stored SMTP/WhatsApp credentials, and HMAC-SHA256 webhook verification.
- **Honest Integration Boundaries**:
  - **Call Tracking**: Manual call logging + `tel:` click-to-call work out of the box. Browser apps cannot access SIM logs or record phone calls; `POST /api/v1/webhooks/telephony` (HMAC-SHA256 signed) is ready for Android/cloud telephony sync.
  - **WhatsApp**: Click-to-chat (`wa.me`) works without paid APIs. Automated Cloud API sends require real Meta Business credentials saved in **Settings → WhatsApp API**.
  - **Email**: Requires SMTP credentials saved in **Settings → Email (SMTP)** or global `.env`.
  - **Billing**: Subscription-ready schema (`subscription_plans`, `subscriptions`, `payment_records`) with usage limits enforced; no fake payment processing.

---

## Running Tests
```bash
npm test
```

## Production Deployment
See [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) for the complete Ubuntu VPS, PostgreSQL, Node.js, Nginx, PM2, SSL (Let's Encrypt), automated backups, and monitoring guide.
