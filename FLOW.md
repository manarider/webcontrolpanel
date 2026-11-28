# SYSTEM ARCHITECTURE & EXECUTION FLOW

## 1. Privilege Separation Model
The Web Control Panel MUST NOT run as `root`. System-level mutations are strictly isolated behind a local Go Daemon.

[ Admin / Tenant Browser ]
│ (HTTPS via Cloudflare -> DMZ Nginx -> Panel Port)
▼
[ Web Control Panel (Next.js / React) ]
│ (REST API + HttpOnly JWT Cookie)
▼
[ Backend API Server (Node.js 26 + Express) ] ──► [ Control Panel PostgreSQL DB ]
│                                           (Users, Hosts, Domains, DB Records, Audit Logs)
│ (JSON-RPC / HTTP over Unix Socket: /run/webhost-agent.sock, chmod 660)
▼
[ Privileged Go Agent (systemd: webhost-agent.service, User: root) ]
├──► Executes whitelisted wrappers (/usr/local/bin/webhost-ctl, webhost-db)
├──► Manages systemd units (systemctl start/stop/restart/status webapp@)
├──► Reads XFS quota usage (xfs_quota -x -c 'report -p -N' /srv/host)
├──► Reads systemd journald logs (journalctl -u webapp@<host> -n 100)
└──► Triggers & lists Restic snapshots (restic -r /srv/backups/repo snapshots --json)

## 2. Core Workflows
1. **Create Host Flow:**
   - Validate `host_name` (`^[a-z0-9]{3,20}$`), `quota_gb` (int), and strong `password`.
   - Backend records pending host in PostgreSQL -> Calls Go Agent `POST /hosts/create`.
   - Go Agent executes `/usr/local/bin/webhost-ctl create` -> Returns status -> Backend updates DB & writes Audit Log.
2. **Domain Routing Flow:**
   - User selects Host, enters FQDN (`domain_name`), and chooses Runtime Type:
     - `php`: Agent runs `webhost-ctl domain-php <host> <domain>`.
     - `node` | `go` | `python`: Backend allocates an unused internal port (`3100–3999`), writes `.start_cmd` & `.env` into `/srv/host/<host>/app/`, enables `webapp@<host>`, and Agent runs `webhost-ctl domain-proxy <host> <domain> <port>`.
3. **Database Provisioning Flow:**
   - User requests PostgreSQL or MongoDB instance for a Host.
   - Backend generates random credentials -> Calls Go Agent `POST /databases/create` -> Agent runs `webhost-db` -> Backend stores metadata (without plaintext password or encrypted at rest) and returns one-time Connection URI to user.
4. **Backup & Restore Flow:**
   - Scheduled cron runs `/usr/local/bin/webhost-backup.sh` daily at 02:00.
   - Panel queries Go Agent `GET /backups/snapshots` (parses Restic `--json` output) and allows manual trigger (`POST /backups/run`) or selective restore.