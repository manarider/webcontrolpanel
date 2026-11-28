package files

import (
	"archive/zip"
	"errors"
	"fmt"
	"io"
	"os"
	"os/user"
	"path/filepath"
	"sort"
	"strconv"
	"strings"
	"time"

	"webhost-agent/internal/validate"
)

const (
	maxUnzipBytes = 2 * 1024 * 1024 * 1024 // 2 GB safety cap
	maxUnzipFiles = 50000
)

// Entry represents a file or directory inside a host root.
type Entry struct {
	Name    string `json:"name"`
	IsDir   bool   `json:"is_dir"`
	Size    int64  `json:"size"`
	ModTime string `json:"mod_time"`
}

// ValidateRoot checks that root is either "public_html" or "app".
func ValidateRoot(root string) error {
	if root != "public_html" && root != "app" {
		return errors.New("root must be 'public_html' or 'app'")
	}
	return nil
}

// ResolveSafePath resolves a relative path inside /srv/host/<host>/<root> and prevents traversal/symlink escapes.
func ResolveSafePath(baseRootDir, hostName, root, relPath string) (baseDir string, targetPath string, err error) {
	if err := validate.HostName(hostName); err != nil {
		return "", "", err
	}
	if err := ValidateRoot(root); err != nil {
		return "", "", err
	}
	if strings.ContainsRune(relPath, '\x00') {
		return "", "", errors.New("invalid path")
	}

	baseDir = filepath.Join(baseRootDir, hostName, root)
	cleaned := filepath.Clean("/" + relPath)
	targetPath = filepath.Join(baseDir, cleaned)

	if targetPath != baseDir && !strings.HasPrefix(targetPath, baseDir+string(os.PathSeparator)) {
		return "", "", errors.New("path traversal detected")
	}

	// Verify existing parent does not escape baseDir via symlink.
	if realBase, errBase := filepath.EvalSymlinks(baseDir); errBase == nil {
		checkPath := targetPath
		for {
			if realTarget, errT := filepath.EvalSymlinks(checkPath); errT == nil {
				if realTarget != realBase && !strings.HasPrefix(realTarget, realBase+string(os.PathSeparator)) {
					return "", "", errors.New("symlink escape detected")
				}
				break
			}
			parent := filepath.Dir(checkPath)
			if parent == checkPath {
				break
			}
			checkPath = parent
		}
	}

	return baseDir, targetPath, nil
}

func lookupHostIDs(hostName string) (uid, gid int, ok bool) {
	u, err := user.Lookup(hostName)
	if err != nil {
		return 0, 0, false
	}
	uid, _ = strconv.Atoi(u.Uid)
	gid, _ = strconv.Atoi(u.Gid)
	return uid, gid, true
}

// List returns directory entries sorted with directories first.
func List(baseRootDir, hostName, root, relPath string) ([]Entry, error) {
	_, target, err := ResolveSafePath(baseRootDir, hostName, root, relPath)
	if err != nil {
		return nil, err
	}
	items, err := os.ReadDir(target)
	if err != nil {
		return nil, err
	}
	entries := make([]Entry, 0, len(items))
	for _, item := range items {
		info, err := item.Info()
		if err != nil {
			continue
		}
		entries = append(entries, Entry{
			Name:    item.Name(),
			IsDir:   item.IsDir(),
			Size:    info.Size(),
			ModTime: info.ModTime().UTC().Format(time.RFC3339),
		})
	}
	sort.Slice(entries, func(i, j int) bool {
		if entries[i].IsDir != entries[j].IsDir {
			return entries[i].IsDir
		}
		return entries[i].Name < entries[j].Name
	})
	return entries, nil
}

// Mkdir creates a directory inside the host root.
func Mkdir(baseRootDir, hostName, root, relPath string) error {
	baseDir, target, err := ResolveSafePath(baseRootDir, hostName, root, relPath)
	if err != nil {
		return err
	}
	if target == baseDir {
		return errors.New("cannot recreate root directory")
	}
	if err := os.MkdirAll(target, 0755); err != nil {
		return err
	}
	if uid, gid, ok := lookupHostIDs(hostName); ok {
		_ = os.Chown(target, uid, gid)
	}
	return nil
}

// Delete removes a file or directory inside the host root.
func Delete(baseRootDir, hostName, root, relPath string) error {
	baseDir, target, err := ResolveSafePath(baseRootDir, hostName, root, relPath)
	if err != nil {
		return err
	}
	if target == baseDir {
		return errors.New("cannot delete root directory")
	}
	return os.RemoveAll(target)
}

// SaveUploadedFile moves a temporary uploaded file into the host's target directory.
func SaveUploadedFile(baseRootDir, hostName, root, dirRelPath, fileName, tempPath string) (string, error) {
	cleanName := filepath.Base(strings.TrimSpace(fileName))
	if cleanName == "" || cleanName == "." || cleanName == ".." || strings.ContainsRune(cleanName, '\x00') {
		return "", errors.New("invalid file_name")
	}
	_, targetDir, err := ResolveSafePath(baseRootDir, hostName, root, dirRelPath)
	if err != nil {
		return "", err
	}
	if err := os.MkdirAll(targetDir, 0755); err != nil {
		return "", err
	}
	destPath := filepath.Join(targetDir, cleanName)

	src, err := os.Open(tempPath)
	if err != nil {
		return "", err
	}
	defer src.Close()

	dst, err := os.OpenFile(destPath, os.O_CREATE|os.O_WRONLY|os.O_TRUNC, 0644)
	if err != nil {
		return "", err
	}
	if _, err := io.Copy(dst, src); err != nil {
		dst.Close()
		return "", err
	}
	if err := dst.Close(); err != nil {
		return "", err
	}
	_ = os.Remove(tempPath)

	if uid, gid, ok := lookupHostIDs(hostName); ok {
		_ = os.Chown(destPath, uid, gid)
	}
	return filepath.Join(dirRelPath, cleanName), nil
}

// Unzip safely extracts a single .zip or concatenated split-part files into targetDir.
func Unzip(baseRootDir, hostName, root, dirRelPath string, fileRelPaths []string, cleanTarget bool) (int, error) {
	if len(fileRelPaths) == 0 {
		return 0, errors.New("no archive files specified")
	}
	baseDir, targetDir, err := ResolveSafePath(baseRootDir, hostName, root, dirRelPath)
	if err != nil {
		return 0, err
	}

	var resolvedArchives []string
	for _, f := range fileRelPaths {
		_, absArchive, err := ResolveSafePath(baseRootDir, hostName, root, f)
		if err != nil {
			return 0, err
		}
		resolvedArchives = append(resolvedArchives, absArchive)
	}

	zipPath := resolvedArchives[0]
	var tmpCombined string
	if len(resolvedArchives) > 1 {
		tmpFile, err := os.CreateTemp("", "whp-combined-*.zip")
		if err != nil {
			return 0, err
		}
		tmpCombined = tmpFile.Name()
		defer os.Remove(tmpCombined)

		for _, part := range resolvedArchives {
			in, err := os.Open(part)
			if err != nil {
				tmpFile.Close()
				return 0, err
			}
			_, copyErr := io.Copy(tmpFile, in)
			in.Close()
			if copyErr != nil {
				tmpFile.Close()
				return 0, copyErr
			}
		}
		if err := tmpFile.Close(); err != nil {
			return 0, err
		}
		zipPath = tmpCombined
	}

	if cleanTarget {
		items, err := os.ReadDir(targetDir)
		if err == nil {
			for _, it := range items {
				// Keep the archive files themselves if they are inside targetDir until extraction finishes?
				// Better: only clean if targetDir != baseDir or remove everything except the archive(s) being extracted.
				itemPath := filepath.Join(targetDir, it.Name())
				skip := false
				for _, a := range resolvedArchives {
					if a == itemPath {
						skip = true
						break
					}
				}
				if !skip {
					_ = os.RemoveAll(itemPath)
				}
			}
		}
	}
	_ = baseDir

	reader, err := zip.OpenReader(zipPath)
	if err != nil {
		return 0, fmt.Errorf("invalid zip archive: %w", err)
	}
	defer reader.Close()

	if len(reader.File) > maxUnzipFiles {
		return 0, fmt.Errorf("archive contains too many files (max %d)", maxUnzipFiles)
	}

	uid, gid, hasIDs := lookupHostIDs(hostName)
	var totalWritten int64
	extractedCount := 0

	for _, zf := range reader.File {
		if zf.Mode()&os.ModeSymlink != 0 {
			return extractedCount, fmt.Errorf("symlinks are not allowed in zip: %s", zf.Name)
		}
		cleanEntry := filepath.Clean(zf.Name)
		if filepath.IsAbs(cleanEntry) || strings.HasPrefix(cleanEntry, "..") {
			return extractedCount, fmt.Errorf("illegal path in zip: %s", zf.Name)
		}
		outPath := filepath.Join(targetDir, cleanEntry)
		if outPath != targetDir && !strings.HasPrefix(outPath, targetDir+string(os.PathSeparator)) {
			return extractedCount, fmt.Errorf("zip slip detected: %s", zf.Name)
		}

		if zf.FileInfo().IsDir() {
			if err := os.MkdirAll(outPath, 0755); err != nil {
				return extractedCount, err
			}
			if hasIDs {
				_ = os.Chown(outPath, uid, gid)
			}
			continue
		}

		if err := os.MkdirAll(filepath.Dir(outPath), 0755); err != nil {
			return extractedCount, err
		}
		if hasIDs {
			_ = os.Chown(filepath.Dir(outPath), uid, gid)
		}

		rc, err := zf.Open()
		if err != nil {
			return extractedCount, err
		}
		mode := os.FileMode(0644)
		if zf.Mode()&0111 != 0 {
			mode = 0755
		}
		outFile, err := os.OpenFile(outPath, os.O_CREATE|os.O_WRONLY|os.O_TRUNC, mode)
		if err != nil {
			rc.Close()
			return extractedCount, err
		}

		remaining := maxUnzipBytes - totalWritten
		n, copyErr := io.Copy(outFile, io.LimitReader(rc, remaining+1))
		rc.Close()
		closeErr := outFile.Close()
		if copyErr != nil {
			return extractedCount, copyErr
		}
		if closeErr != nil {
			return extractedCount, closeErr
		}
		totalWritten += n
		if totalWritten > maxUnzipBytes {
			return extractedCount, errors.New("extracted size exceeds 2GB safety limit")
		}
		if hasIDs {
			_ = os.Chown(outPath, uid, gid)
		}
		extractedCount++
	}

	for _, archivePath := range resolvedArchives {
		_ = os.Remove(archivePath)
	}

	return extractedCount, nil
}
