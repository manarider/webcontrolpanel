# PROJECT SPECIFICATION: NSM MODERN WEBHOST CONTROL PANEL

## Role & Context
You are building a modern, secure, multi-runtime Web Hosting Control Panel deployed on an Ubuntu 26.04.1 LTS DMZ server (`hostsnsmgoth`). Read `PROGRESS.md` and `FLOW.md` first—all OS partitioning, XFS quotas, Nginx Cloudflare real-IP configs, PHP 8.5 FPM pools, Node.js 26, Go, Python, PostgreSQL, MongoDB 8.0, Restic backup scripts, and CLI wrappers (`webhost-ctl`, `webhost-db`) are **already installed and operational**.

## Technical Stack & Requirements
1. **Privileged System Agent (`/opt/webhost-panel/agent`):**
   - Language: **Go** (compiled static binary).
   - Transport: HTTP/JSON over Unix Domain Socket (`/run/webhost-agent.sock`), owned by `root:webhostpanel` with mode `0660`.
   - Strict Security: Zero arbitrary shell execution (`sh -c` forbidden). Use `exec.Command` with strict regex argument validation calling `/usr/local/bin/webhost-ctl`, `/usr/local/bin/webhost-db`, `xfs_quota`, `systemctl`, `journalctl`, and `restic`.
2. **Backend API (`/opt/webhost-panel/api`):**
   - Runtime: **Node.js v26.13.1 LTS** + Express + PostgreSQL (dedicated panel database `webhost_panel_db`).
   - Security Standards:
     - Authentication via **HttpOnly, Secure, SameSite=Strict JWT Cookies** + CSRF protection.
     - **RBAC** (`superadmin` vs `tenant` user roles—tenants can only manage their assigned hosts, domains, apps, and databases).
     - Strict input sanitization, Helmet headers, Express rate limiting on auth & mutation endpoints.
     - **Audit Logging:** Record every action (actor, IP from `CF-Connecting-IP`, action, target, timestamp, status) in PostgreSQL.
3. **Frontend Web UI (`/opt/webhost-panel/web`):**
   - Framework: **React (Vite) + Tailwind CSS** (or Next.js).
   - UI/UX & Localization:
     - Clean modern dashboard with **Orange-Red-Gold** or **Blue-White** gradient theme, responsive layout.
     - Support **Thai language** labels with dual date display: **Thai Buddhist Era (`dd/mm/yyyy` พ.ศ.)** and **Gregorian (`yyyy-mm-dd`)**.
     - Footer signature: `งานจัดทำและพัฒนาระบบข้อมูลสารสนเทศ กลุ่มงานสถิติข้อมูลและสารสนเทศ เทศบาลนครนครสวรรค์ by manarider`
   - Core Features:
     - **Dashboard:** Server CPU/RAM/Disk (`/srv/host` & `/var/lib/databases`) telemetry + active service health (`nginx`, `php8.5-fpm`, `postgresql`, `mongod`).
     - **Host Manager:** Create/Delete host, set XFS storage quota (GB), reset SFTP password, view real-time XFS quota bar.
     - **App & Domain Manager:** Bind domains to PHP-FPM or reverse-proxy to Node.js/Go/Python apps, edit `.env` and `.start_cmd`, start/stop/restart `webapp@<host>`, stream live `journalctl` logs.
     - **Database Manager:** One-click create/delete isolated PostgreSQL and MongoDB databases with copyable `127.0.0.1` connection strings.
     - **Backup Manager:** View Restic snapshots, trigger manual backup, and restore host files or databases.

## Implementation Order
Start by scaffolding the directory structure under `/opt/webhost-panel` (`agent/`, `api/`, `web/`), designing the PostgreSQL schema for `webhost_panel_db`, and implementing the **Go Privileged Agent** first with unit tests for input validation.