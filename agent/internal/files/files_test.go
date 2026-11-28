package files

import (
	"archive/zip"
	"os"
	"path/filepath"
	"testing"
)

func TestResolveSafePathPreventsTraversal(t *testing.T) {
	base := t.TempDir()
	_ = os.MkdirAll(filepath.Join(base, "demo01", "public_html", "sub"), 0755)

	if _, _, err := ResolveSafePath(base, "demo01", "public_html", "sub"); err != nil {
		t.Fatalf("expected valid path, got %v", err)
	}
	if _, _, err := ResolveSafePath(base, "demo01", "logs", ""); err == nil {
		t.Fatalf("expected error for disallowed root 'logs'")
	}
	// filepath.Clean("/../../etc") becomes "/etc", which stays inside baseDir;
	// verify it never escapes baseDir.
	baseDir, target, err := ResolveSafePath(base, "demo01", "public_html", "../../etc/passwd")
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if target != filepath.Join(baseDir, "etc", "passwd") {
		t.Fatalf("expected target confined to baseDir, got %s", target)
	}
}

func TestUnzipSingleAndSplitParts(t *testing.T) {
	base := t.TempDir()
	pubDir := filepath.Join(base, "demo01", "public_html")
	if err := os.MkdirAll(pubDir, 0755); err != nil {
		t.Fatal(err)
	}

	zipFile := filepath.Join(pubDir, "site.zip")
	f, err := os.Create(zipFile)
	if err != nil {
		t.Fatal(err)
	}
	zw := zip.NewWriter(f)
	w, _ := zw.Create("index.html")
	_, _ = w.Write([]byte("<h1>Hello</h1>"))
	zw.Close()
	f.Close()

	raw, _ := os.ReadFile(zipFile)

	// Test single zip extraction (should auto-delete site.zip)
	count, err := Unzip(base, "demo01", "public_html", "", []string{"site.zip"}, false)
	if err != nil {
		t.Fatalf("unzip failed: %v", err)
	}
	if count != 1 {
		t.Fatalf("expected 1 extracted file, got %d", count)
	}
	if _, err := os.Stat(filepath.Join(pubDir, "index.html")); err != nil {
		t.Fatalf("expected index.html to exist: %v", err)
	}
	if _, err := os.Stat(zipFile); !os.IsNotExist(err) {
		t.Fatalf("expected site.zip to be auto-deleted after unzip")
	}

	// Test split-part concatenation & extraction (should auto-delete parts)
	mid := len(raw) / 2
	_ = os.WriteFile(filepath.Join(pubDir, "site.zip.001"), raw[:mid], 0644)
	_ = os.WriteFile(filepath.Join(pubDir, "site.zip.002"), raw[mid:], 0644)
	_ = os.Remove(filepath.Join(pubDir, "index.html"))

	count, err = Unzip(base, "demo01", "public_html", "", []string{"site.zip.001", "site.zip.002"}, false)
	if err != nil {
		t.Fatalf("split unzip failed: %v", err)
	}
	if count != 1 {
		t.Fatalf("expected 1 extracted file from split parts, got %d", count)
	}
	if _, err := os.Stat(filepath.Join(pubDir, "site.zip.001")); !os.IsNotExist(err) {
		t.Fatalf("expected split part 001 to be auto-deleted after unzip")
	}
}
