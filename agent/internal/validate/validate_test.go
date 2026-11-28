package validate

import "testing"

func TestHostName(t *testing.T) {
	valid := []string{"abc", "demo01", "host1234567890123456"}
	for _, v := range valid {
		if err := HostName(v); err != nil {
			t.Errorf("expected valid host %q, got error: %v", v, err)
		}
	}
	invalid := []string{"", "ab", "Host01", "host_01", "host-01", "host;rm -rf", "a12345678901234567890"}
	for _, v := range invalid {
		if err := HostName(v); err == nil {
			t.Errorf("expected error for invalid host %q", v)
		}
	}
}

func TestDomainName(t *testing.T) {
	valid := []string{"example.com", "sub.nsm.go.th", "my-app.example.co.th"}
	for _, v := range valid {
		if err := DomainName(v); err != nil {
			t.Errorf("expected valid domain %q, got error: %v", v, err)
		}
	}
	invalid := []string{"", "localhost", "Example.com", "-bad.com", "bad..com", "a.com;whoami", "/etc/passwd"}
	for _, v := range invalid {
		if err := DomainName(v); err == nil {
			t.Errorf("expected error for invalid domain %q", v)
		}
	}
}

func TestPortAndQuota(t *testing.T) {
	if err := Port(3100); err != nil {
		t.Errorf("unexpected error for port 3100: %v", err)
	}
	if err := Port(3099); err == nil {
		t.Errorf("expected error for port 3099")
	}
	if err := Port(4000); err == nil {
		t.Errorf("expected error for port 4000")
	}
	if err := QuotaGB(10); err != nil {
		t.Errorf("unexpected error for quota 10: %v", err)
	}
	if err := QuotaGB(0); err == nil {
		t.Errorf("expected error for quota 0")
	}
	if err := QuotaGB(2001); err == nil {
		t.Errorf("expected error for quota 2001")
	}
	if err := QuotaMB(512); err != nil {
		t.Errorf("unexpected error for quota_mb 512: %v", err)
	}
	if err := QuotaMB(5); err == nil {
		t.Errorf("expected error for quota_mb 5")
	}
}

func TestPassword(t *testing.T) {
	if err := Password("Abcd1234!@#567"); err != nil {
		t.Errorf("unexpected error for strong password: %v", err)
	}
	bad := []string{"short123", "has space 1234", "has'quote12345", `has"quote12345`, "has$dollar1234"}
	for _, pw := range bad {
		if err := Password(pw); err == nil {
			t.Errorf("expected error for unsafe password %q", pw)
		}
	}
}

func TestDBIdentifier(t *testing.T) {
	if err := DBIdentifier("app_db_01"); err != nil {
		t.Errorf("unexpected error: %v", err)
	}
	for _, bad := range []string{"ab", "AppDB", "postgres", "webhost_panel_db", "db;drop"} {
		if err := DBIdentifier(bad); err == nil {
			t.Errorf("expected error for %q", bad)
		}
	}
}

func TestStartCommandAndEnv(t *testing.T) {
	if err := StartCommand("node dist/server.js --port 3100"); err != nil {
		t.Errorf("unexpected error: %v", err)
	}
	for _, bad := range []string{"", "node app.js; id", "node app.js && whoami", "python3 app.py\nid"} {
		if err := StartCommand(bad); err == nil {
			t.Errorf("expected error for %q", bad)
		}
	}
	if err := EnvContent("# comment\nPORT=3100\nNODE_ENV=production\n"); err != nil {
		t.Errorf("unexpected error for valid env: %v", err)
	}
	if err := EnvContent("bad-key=123"); err == nil {
		t.Errorf("expected error for invalid env key")
	}
}

func TestRestoreIncludePath(t *testing.T) {
	if err := RestoreIncludePath("/srv/host/demo01/public_html"); err != nil {
		t.Errorf("unexpected error: %v", err)
	}
	for _, bad := range []string{"/etc/passwd", "/srv/host/../etc/shadow", ""} {
		if err := RestoreIncludePath(bad); err == nil {
			t.Errorf("expected error for %q", bad)
		}
	}
}
