package validate

import (
	"errors"
	"fmt"
	"regexp"
	"strings"
)

var (
	hostRegex     = regexp.MustCompile(`^[a-z0-9]{3,20}$`)
	domainRegex   = regexp.MustCompile(`^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$`)
	dbIdentRegex  = regexp.MustCompile(`^[a-z0-9_]{3,32}$`)
	passwordRegex = regexp.MustCompile(`^[A-Za-z0-9!@#%^&*()_+\-=\[\]{}:,.?]{12,128}$`)
	snapshotRegex = regexp.MustCompile(`^([a-f0-9]{8,64}|latest)$`)
	envKeyRegex   = regexp.MustCompile(`^[A-Z_][A-Z0-9_]*$`)
	shellMeta     = regexp.MustCompile(`[;&|` + "`" + `$<>\\]`)
)

var reservedDBNames = map[string]bool{
	"postgres":         true,
	"template0":        true,
	"template1":        true,
	"admin":            true,
	"local":            true,
	"config":           true,
	"webhost_panel_db": true,
	"webhostpanel":     true,
	"rootadmin":        true,
	"root":             true,
}

var allowedServices = map[string]bool{
	"nginx":      true,
	"php8.5-fpm": true,
	"postgresql": true,
	"mongod":     true,
	"ssh":        true,
}

var allowedAppActions = map[string]bool{
	"start":   true,
	"stop":    true,
	"restart": true,
	"enable":  true,
	"disable": true,
	"status":  true,
}

// HostName validates a tenant host identifier (3-20 lowercase alphanumeric).
func HostName(name string) error {
	if !hostRegex.MatchString(name) {
		return errors.New("host_name must be 3-20 lowercase alphanumeric characters")
	}
	return nil
}

// DomainName validates a lowercase FQDN up to 253 characters.
func DomainName(domain string) error {
	if len(domain) == 0 || len(domain) > 253 || !domainRegex.MatchString(domain) {
		return errors.New("invalid domain_name: must be a valid lowercase FQDN")
	}
	return nil
}

// Port validates an internal reverse-proxy port (3100-3999).
func Port(port int) error {
	if port < 3100 || port > 3999 {
		return errors.New("port must be between 3100 and 3999")
	}
	return nil
}

// QuotaGB validates an XFS storage quota in GB (1-2000).
func QuotaGB(gb int) error {
	if gb < 1 || gb > 2000 {
		return errors.New("quota_gb must be between 1 and 2000")
	}
	return nil
}

// QuotaMB validates an XFS storage quota in MB (10 MB - 3,000,000 MB).
func QuotaMB(mb int) error {
	if mb < 10 || mb > 3000000 {
		return errors.New("quota_mb must be between 10 and 3000000")
	}
	return nil
}

// Password validates a strong password free of shell/SQL quote characters.
func Password(pw string) error {
	if !passwordRegex.MatchString(pw) {
		return errors.New("password must be 12-128 chars using safe ASCII characters (no spaces, quotes, or $)")
	}
	return nil
}

// DBIdentifier validates a PostgreSQL or MongoDB database/user identifier.
func DBIdentifier(ident string) error {
	if !dbIdentRegex.MatchString(ident) {
		return errors.New("database/user identifier must be 3-32 lowercase alphanumeric or underscore characters")
	}
	if reservedDBNames[ident] {
		return fmt.Errorf("identifier %q is reserved", ident)
	}
	return nil
}

// SnapshotID validates a Restic snapshot ID or "latest".
func SnapshotID(id string) error {
	if !snapshotRegex.MatchString(id) {
		return errors.New("invalid snapshot_id")
	}
	return nil
}

// ServiceName validates a whitelisted core system service name.
func ServiceName(name string) error {
	if !allowedServices[name] {
		return fmt.Errorf("service %q is not in allowlist", name)
	}
	return nil
}

// AppAction validates a systemd action for webapp@<host>.
func AppAction(action string) error {
	if !allowedAppActions[action] {
		return fmt.Errorf("action %q is not allowed", action)
	}
	return nil
}

// StartCommand validates a single-line startup command without shell metacharacters.
func StartCommand(cmd string) error {
	trimmed := strings.TrimSpace(cmd)
	if trimmed == "" || len(trimmed) > 512 {
		return errors.New("start_cmd must be 1-512 characters")
	}
	if strings.ContainsAny(trimmed, "\r\n\x00") {
		return errors.New("start_cmd must be a single line")
	}
	if shellMeta.MatchString(trimmed) {
		return errors.New("start_cmd contains disallowed shell metacharacters")
	}
	return nil
}

// EnvContent validates KEY=VALUE lines for .env files.
func EnvContent(content string) error {
	if len(content) > 65536 {
		return errors.New("env_content exceeds 64KB limit")
	}
	if strings.ContainsRune(content, '\x00') {
		return errors.New("env_content contains null byte")
	}
	lines := strings.Split(content, "\n")
	for i, line := range lines {
		trimmed := strings.TrimSpace(line)
		if trimmed == "" || strings.HasPrefix(trimmed, "#") {
			continue
		}
		eq := strings.IndexByte(trimmed, '=')
		if eq <= 0 {
			return fmt.Errorf("invalid env line %d: missing '='", i+1)
		}
		key := trimmed[:eq]
		if !envKeyRegex.MatchString(key) {
			return fmt.Errorf("invalid env key %q on line %d", key, i+1)
		}
	}
	return nil
}

// RestoreIncludePath validates an include path for Restic restore.
func RestoreIncludePath(p string) error {
	if p == "" || strings.Contains(p, "..") || strings.ContainsAny(p, "\x00\r\n") {
		return errors.New("invalid restore include_path")
	}
	allowedPrefixes := []string{"/srv/host/", "/srv/backups/staging/"}
	for _, prefix := range allowedPrefixes {
		if strings.HasPrefix(p, prefix) {
			return nil
		}
	}
	return errors.New("restore include_path must be under /srv/host/ or /srv/backups/staging/")
}
