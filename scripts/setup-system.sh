#!/bin/bash
# System setup script for NSM Modern Webhost Control Panel
# Run once as root: sudo bash /opt/webhost-panel/scripts/setup-system.sh
set -euo pipefail

if [[ $EUID -ne 0 ]]; then
    echo "Error: Please run as root (sudo bash $0)"
    exit 1
fi

echo "[1/5] Creating service user 'webhostpanel'..."
if ! id webhostpanel &>/dev/null; then
    useradd --system --no-create-home --shell /usr/sbin/nologin --home-dir /opt/webhost-panel webhostpanel
    echo "Created user 'webhostpanel'."
else
    echo "User 'webhostpanel' already exists."
fi

echo "[2/5] Creating PostgreSQL database 'webhost_panel_db' and user 'webhostpanel'..."
DB_PASS_FILE="/opt/webhost-panel/api/.db_pass"
if [[ ! -f "$DB_PASS_FILE" ]]; then
    openssl rand -hex 24 > "$DB_PASS_FILE"
    chmod 600 "$DB_PASS_FILE"
fi
PANEL_DB_PASS=$(cat "$DB_PASS_FILE")

sudo -u postgres psql -v ON_ERROR_STOP=1 <<SQL
DO \$\$
BEGIN
    IF NOT EXISTS (SELECT FROM pg_catalog.pg_roles WHERE rolname = 'webhostpanel') THEN
        CREATE ROLE webhostpanel WITH LOGIN PASSWORD '${PANEL_DB_PASS}';
    ELSE
        ALTER ROLE webhostpanel WITH PASSWORD '${PANEL_DB_PASS}';
    END IF;
END
\$\$;
SQL

if ! sudo -u postgres psql -tAc "SELECT 1 FROM pg_database WHERE datname='webhost_panel_db'" | grep -q 1; then
    sudo -u postgres createdb -O webhostpanel webhost_panel_db
    echo "Created database 'webhost_panel_db'."
else
    echo "Database 'webhost_panel_db' already exists."
fi

echo "[3/5] Generating /opt/webhost-panel/api/.env if missing..."
mkdir -p /opt/webhost-panel/tmp_uploads
chown webhostpanel:webhostpanel /opt/webhost-panel/tmp_uploads
chmod 750 /opt/webhost-panel/tmp_uploads
API_ENV="/opt/webhost-panel/api/.env"
if [[ ! -f "$API_ENV" ]]; then
    JWT_SECRET=$(openssl rand -hex 32)
    ENC_KEY=$(openssl rand -hex 32)
    cat > "$API_ENV" <<EOF
NODE_ENV=production
PORT=3080
HOST=127.0.0.1
DATABASE_URL=postgresql://webhostpanel:${PANEL_DB_PASS}@127.0.0.1:5432/webhost_panel_db
AGENT_SOCKET=/run/webhost-agent.sock
JWT_SECRET=${JWT_SECRET}
DB_ENCRYPTION_KEY=${ENC_KEY}
COOKIE_SECURE=true
CORS_ORIGIN=http://localhost:5173
EOF
    chown webhostpanel:webhostpanel "$API_ENV"
    chmod 600 "$API_ENV"
    echo "Created $API_ENV"
fi

echo "[4/5] Applying PostgreSQL schema if present..."
SCHEMA_FILE="/opt/webhost-panel/api/src/db/schema.sql"
if [[ -f "$SCHEMA_FILE" ]]; then
    PGPASSWORD="${PANEL_DB_PASS}" psql -h 127.0.0.1 -U webhostpanel -d webhost_panel_db -f "$SCHEMA_FILE"
    echo "Schema applied."
fi

echo "[5/5] Installing systemd services (if built)..."
if [[ -f /opt/webhost-panel/agent/webhost-agent.service ]]; then
    cp /opt/webhost-panel/agent/webhost-agent.service /etc/systemd/system/webhost-agent.service
fi
if [[ -f /opt/webhost-panel/api/webhost-panel-api.service ]]; then
    cp /opt/webhost-panel/api/webhost-panel-api.service /etc/systemd/system/webhost-panel-api.service
fi
systemctl daemon-reload
systemctl enable --now webhost-agent.service
systemctl enable --now webhost-panel-api.service

echo "Done! Control Panel is running on http://127.0.0.1:3080"
