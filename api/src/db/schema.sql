-- NSM Modern Webhost Control Panel Schema (webhost_panel_db)

CREATE TABLE IF NOT EXISTS users (
    id SERIAL PRIMARY KEY,
    username VARCHAR(32) NOT NULL UNIQUE,
    email VARCHAR(120) NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    role VARCHAR(16) NOT NULL CHECK (role IN ('superadmin', 'admin', 'tenant')),
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS hosts (
    id SERIAL PRIMARY KEY,
    host_name VARCHAR(20) NOT NULL UNIQUE,
    owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    quota_gb INTEGER NOT NULL CHECK (quota_gb BETWEEN 1 AND 3000),
    quota_mb BIGINT,
    status VARCHAR(16) NOT NULL DEFAULT 'active' CHECK (status IN ('pending', 'active', 'suspended', 'deleting')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Safe migrations for existing installations
ALTER TABLE users DROP CONSTRAINT IF EXISTS users_role_check;
ALTER TABLE users ADD CONSTRAINT users_role_check CHECK (role IN ('superadmin', 'admin', 'tenant'));
ALTER TABLE hosts ADD COLUMN IF NOT EXISTS quota_mb BIGINT;
UPDATE hosts SET quota_mb = quota_gb * 1024 WHERE quota_mb IS NULL;

CREATE TABLE IF NOT EXISTS domains (
    id SERIAL PRIMARY KEY,
    host_id INTEGER NOT NULL REFERENCES hosts(id) ON DELETE CASCADE,
    domain_name VARCHAR(253) NOT NULL UNIQUE,
    runtime_type VARCHAR(16) NOT NULL CHECK (runtime_type IN ('php', 'node', 'go', 'python')),
    internal_port INTEGER UNIQUE CHECK (internal_port IS NULL OR (internal_port BETWEEN 3100 AND 3999)),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS databases (
    id SERIAL PRIMARY KEY,
    host_id INTEGER NOT NULL REFERENCES hosts(id) ON DELETE CASCADE,
    db_type VARCHAR(10) NOT NULL CHECK (db_type IN ('pg', 'mongo')),
    db_name VARCHAR(32) NOT NULL UNIQUE,
    db_user VARCHAR(32) NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS audit_logs (
    id BIGSERIAL PRIMARY KEY,
    actor_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    actor_username VARCHAR(32) NOT NULL,
    ip_address VARCHAR(64) NOT NULL,
    action VARCHAR(64) NOT NULL,
    target VARCHAR(128) NOT NULL,
    status VARCHAR(16) NOT NULL CHECK (status IN ('success', 'failed')),
    details JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_hosts_owner ON hosts(owner_id);
CREATE INDEX IF NOT EXISTS idx_domains_host ON domains(host_id);
CREATE INDEX IF NOT EXISTS idx_databases_host ON databases(host_id);
CREATE INDEX IF NOT EXISTS idx_audit_created ON audit_logs(created_at DESC);
