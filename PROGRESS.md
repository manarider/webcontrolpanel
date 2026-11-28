# INFRASTRUCTURE & PROGRESS STATUS
**Target Server:** Dell PowerEdge T410 (Xeon E-2236 3.4GHz, 16GB RAM, RAID 10 7.2TB)
**OS:** Ubuntu 26.04.1 LTS (`hostsnsmgoth`)
**Network Topology:** Cloudflare Edge SSL (Flexible) -> Perimeter Firewall (DNAT Port 80) -> DMZ Private IP (No Public IP on host)

## 1. Storage & Partition Layout (Completed)
- `/` (`/dev/sda2`, ext4, ~185GB): OS & Runtimes
- `/var/log` (`/dev/sda4`, xfs, 100GB): System & Service Logs
- `/var/lib/databases` (`/dev/sda5`, xfs, 1TB): PostgreSQL & MongoDB Data Directory
- `/srv/host` (`/dev/sda6`, xfs, 2.9TB, `chmod 711`): Tenant Web Root with `uquota,pquota` (XFS Project Quota Accounting & Enforcement: **ON**)
- `/srv/backups` (on `/`): Restic repository (`/srv/backups/repo`) & staging (`/srv/backups/staging`)
- `/opt/webhost-panel`: Control Panel & Go Agent application root

## 2. Installed Services & Runtimes (All Active)
- **Nginx:** Port 80, includes `/etc/nginx/hosts-enabled/*.conf` and `/etc/nginx/conf.d/cloudflare-realip.conf` (restores `CF-Connecting-IP` from Cloudflare & DMZ private subnets).
- **PHP 8.5 FPM:** Per-tenant isolated pools in `/etc/php/8.5/fpm/pool.d/{host}.conf` via Unix sockets `/run/php/php8.5-{host}.sock` (`00-dummy.conf` kept active as baseline).
- **Node.js:** v26.13.1 LTS (`/usr/bin/node`)
- **Go & Python 3:** Installed globally (`golang-go`, `python3`, `python3-venv`).
- **PostgreSQL:** Data directory relocated to `/var/lib/databases/postgresql/<ver>/main`, listening on `127.0.0.1:5432`.
- **MongoDB 8.0:** Data directory relocated to `/var/lib/databases/mongodb`, `authorization: enabled`, listening on `127.0.0.1:27017` (Admin user: `rootadmin` stored in `/etc/webhost-db.env`).
- **SSH / SFTP:** Group `webhosts` enforced with `ChrootDirectory /srv/host/%u` and `ForceCommand internal-sftp` in `/etc/ssh/sshd_config.d/99-webhost-sftp.conf`.
- **Systemd App Template:** `/etc/systemd/system/webapp@.service` runs `/srv/host/%i/app/.start_cmd` as user `%i` with `MemoryMax=1G`, `CPUQuota=100%`, `ProtectSystem=strict`.

## 3. Existing CLI Provisioning Scripts (Completed & Tested)
- `/usr/local/bin/webhost-ctl`:
  - `create <host_name> <quota_gb> <password>` (Creates user, `/srv/host/{host}/{public_html,app,logs}`, XFS project quota, PHP-FPM pool)
  - `domain-php <host_name> <domain_name>` (Creates Nginx vhost for PHP-FPM socket)
  - `domain-proxy <host_name> <domain_name> <local_port>` (Creates Nginx reverse proxy vhost to `127.0.0.1:{port}`)
  - `delete <host_name>` (Stops services, removes Nginx configs, PHP pool, XFS quota, system user & files)
- `/usr/local/bin/webhost-db`:
  - `create-pg <db_name> <db_user> <db_pass>` / `delete-pg <db_name> <db_user>`
  - `create-mongo <db_name> <db_user> <db_pass>` / `delete-mongo <db_name> <db_user>`
- `/usr/local/bin/webhost-backup.sh`: Automated Restic backup (daily 02:00 cron) dumping Postgres, MongoDB, `/srv/host`, Nginx & PHP-FPM configs into `/srv/backups/repo` (password file: `/etc/restic-password`).

## 4. Next Phase (To Be Developed in Antigravity IDE)
- Build **Privileged System Agent (Go)** listening on Unix Domain Socket (`/run/webhost-agent.sock`).
- Build **Control Panel Backend API (Node.js v26 + Express + PostgreSQL)** & **Frontend Web UI (Next.js / React Vite)**.