package server

import (
	"bufio"
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"os"
	"os/user"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"syscall"
	"time"

	"webhost-agent/internal/executor"
	"webhost-agent/internal/files"
	"webhost-agent/internal/validate"
)

const (
	webhostCtlBin    = "/usr/local/bin/webhost-ctl"
	webhostDBBin     = "/usr/local/bin/webhost-db"
	webhostBackupBin = "/usr/local/bin/webhost-backup.sh"
	resticRepo       = "/srv/backups/repo"
	resticPassFile   = "/etc/restic-password"
	nginxHostsDir    = "/etc/nginx/hosts-enabled"
	hostBaseDir      = "/srv/host"
	uploadTmpPrefix  = "/opt/webhost-panel/tmp_uploads/"
)

// Server handles HTTP-over-Unix-Socket requests from the Control Panel Backend API.
type Server struct {
	mux      *http.ServeMux
	backupMu sync.Mutex
}

// New creates and configures a new Agent Server.
func New() *Server {
	s := &Server{mux: http.NewServeMux()}
	s.routes()
	return s
}

// Handler returns the HTTP handler for the server.
func (s *Server) Handler() http.Handler {
	return s.mux
}

func (s *Server) routes() {
	s.mux.HandleFunc("GET /health", s.handleHealth)
	s.mux.HandleFunc("GET /telemetry", s.handleTelemetry)

	s.mux.HandleFunc("GET /hosts/quotas", s.handleHostQuotas)
	s.mux.HandleFunc("POST /hosts/create", s.handleHostCreate)
	s.mux.HandleFunc("POST /hosts/delete", s.handleHostDelete)
	s.mux.HandleFunc("POST /hosts/quota", s.handleHostSetQuota)
	s.mux.HandleFunc("POST /hosts/password", s.handleHostPassword)

	s.mux.HandleFunc("POST /domains/php", s.handleDomainPHP)
	s.mux.HandleFunc("POST /domains/proxy", s.handleDomainProxy)
	s.mux.HandleFunc("POST /domains/delete", s.handleDomainDelete)

	s.mux.HandleFunc("GET /apps/config", s.handleAppConfigGet)
	s.mux.HandleFunc("POST /apps/config", s.handleAppConfig)
	s.mux.HandleFunc("POST /apps/init-starter", s.handleAppInitStarter)
	s.mux.HandleFunc("POST /apps/service", s.handleAppService)
	s.mux.HandleFunc("GET /apps/logs", s.handleAppLogs)

	s.mux.HandleFunc("POST /databases/sizes", s.handleDBSizes)
	s.mux.HandleFunc("POST /databases/create", s.handleDBCreate)
	s.mux.HandleFunc("POST /databases/delete", s.handleDBDelete)

	s.mux.HandleFunc("GET /backups/snapshots", s.handleBackupSnapshots)
	s.mux.HandleFunc("POST /backups/run", s.handleBackupRun)
	s.mux.HandleFunc("POST /backups/restore", s.handleBackupRestore)

	s.mux.HandleFunc("GET /files/list", s.handleFilesList)
	s.mux.HandleFunc("POST /files/mkdir", s.handleFilesMkdir)
	s.mux.HandleFunc("POST /files/delete", s.handleFilesDelete)
	s.mux.HandleFunc("POST /files/upload-save", s.handleFilesUploadSave)
	s.mux.HandleFunc("POST /files/unzip", s.handleFilesUnzip)
}

func writeJSON(w http.ResponseWriter, status int, payload any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(payload)
}

func writeError(w http.ResponseWriter, status int, msg string) {
	writeJSON(w, status, map[string]any{"ok": false, "error": msg})
}

func decodeJSON(r *http.Request, dst any) error {
	dec := json.NewDecoder(http.MaxBytesReader(nil, r.Body, 1<<20))
	dec.DisallowUnknownFields()
	return dec.Decode(dst)
}

func (s *Server) handleHealth(w http.ResponseWriter, _ *http.Request) {
	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "service": "webhost-agent"})
}

type diskUsage struct {
	Path       string  `json:"path"`
	TotalBytes uint64  `json:"total_bytes"`
	UsedBytes  uint64  `json:"used_bytes"`
	FreeBytes  uint64  `json:"free_bytes"`
	UsedPct    float64 `json:"used_pct"`
}

func readDiskUsage(path string) diskUsage {
	var st syscall.Statfs_t
	if err := syscall.Statfs(path, &st); err != nil {
		return diskUsage{Path: path}
	}
	total := st.Blocks * uint64(st.Bsize)
	free := st.Bavail * uint64(st.Bsize)
	used := total - (st.Bfree * uint64(st.Bsize))
	var pct float64
	if total > 0 {
		pct = float64(used) / float64(total) * 100
	}
	return diskUsage{
		Path:       path,
		TotalBytes: total,
		UsedBytes:  used,
		FreeBytes:  free,
		UsedPct:    pct,
	}
}

func readMemInfo() (totalMB, usedMB uint64) {
	f, err := os.Open("/proc/meminfo")
	if err != nil {
		return 0, 0
	}
	defer f.Close()

	var memTotalKB, memAvailKB uint64
	sc := bufio.NewScanner(f)
	for sc.Scan() {
		fields := strings.Fields(sc.Text())
		if len(fields) < 2 {
			continue
		}
		val, _ := strconv.ParseUint(fields[1], 10, 64)
		switch fields[0] {
		case "MemTotal:":
			memTotalKB = val
		case "MemAvailable:":
			memAvailKB = val
		}
	}
	totalMB = memTotalKB / 1024
	if memTotalKB >= memAvailKB {
		usedMB = (memTotalKB - memAvailKB) / 1024
	}
	return totalMB, usedMB
}

func readLoadAvg() string {
	b, err := os.ReadFile("/proc/loadavg")
	if err != nil {
		return ""
	}
	fields := strings.Fields(string(b))
	if len(fields) >= 3 {
		return strings.Join(fields[:3], " ")
	}
	return strings.TrimSpace(string(b))
}

func (s *Server) handleTelemetry(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	services := []string{"nginx", "php8.5-fpm", "postgresql", "mongod"}
	svcStatus := make(map[string]string, len(services))
	for _, svc := range services {
		res, err := executor.Run(ctx, 3*time.Second, "systemctl", "is-active", svc)
		if err != nil && res.Stdout == "" {
			svcStatus[svc] = "inactive"
		} else {
			svcStatus[svc] = res.Stdout
		}
	}
	totalMem, usedMem := readMemInfo()
	writeJSON(w, http.StatusOK, map[string]any{
		"ok":             true,
		"load_avg":       readLoadAvg(),
		"memory_total_mb": totalMem,
		"memory_used_mb":  usedMem,
		"disks": []diskUsage{
			readDiskUsage("/"),
			readDiskUsage("/srv/host"),
			readDiskUsage("/var/lib/databases"),
		},
		"services": svcStatus,
	})
}

type quotaEntry struct {
	Project   string `json:"project"`
	UsedKB    uint64 `json:"used_kb"`
	SoftKB    uint64 `json:"soft_kb"`
	HardKB    uint64 `json:"hard_kb"`
}

func (s *Server) handleHostQuotas(w http.ResponseWriter, r *http.Request) {
	res, err := executor.Run(r.Context(), 10*time.Second, "xfs_quota", "-x", "-c", "report -p -N", "/srv/host")
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	var entries []quotaEntry
	for _, line := range strings.Split(res.Stdout, "\n") {
		fields := strings.Fields(line)
		if len(fields) < 4 {
			continue
		}
		used, err1 := strconv.ParseUint(fields[1], 10, 64)
		soft, err2 := strconv.ParseUint(fields[2], 10, 64)
		hard, err3 := strconv.ParseUint(fields[3], 10, 64)
		if err1 != nil || err2 != nil || err3 != nil {
			continue
		}
		entries = append(entries, quotaEntry{
			Project: fields[0],
			UsedKB:  used,
			SoftKB:  soft,
			HardKB:  hard,
		})
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "quotas": entries})
}

func (s *Server) handleHostCreate(w http.ResponseWriter, r *http.Request) {
	var req struct {
		HostName string `json:"host_name"`
		QuotaGB  int    `json:"quota_gb"`
		QuotaMB  int    `json:"quota_mb"`
		Password string `json:"password"`
	}
	if err := decodeJSON(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid JSON payload")
		return
	}
	if err := validate.HostName(req.HostName); err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	quotaMB := req.QuotaMB
	if quotaMB == 0 && req.QuotaGB > 0 {
		quotaMB = req.QuotaGB * 1024
	}
	if err := validate.QuotaMB(quotaMB); err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	if err := validate.Password(req.Password); err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}

	initGB := max(1, quotaMB/1024)
	res, err := executor.Run(r.Context(), 30*time.Second, webhostCtlBin,
		"create", req.HostName, strconv.Itoa(initGB), req.Password)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	limitArg := fmt.Sprintf("limit -p bhard=%dm %s", quotaMB, req.HostName)
	if _, err := executor.Run(r.Context(), 10*time.Second, "xfs_quota", "-x", "-c", limitArg, "/srv/host"); err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "output": res.Stdout})
}

func (s *Server) handleHostDelete(w http.ResponseWriter, r *http.Request) {
	var req struct {
		HostName string `json:"host_name"`
	}
	if err := decodeJSON(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid JSON payload")
		return
	}
	if err := validate.HostName(req.HostName); err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}

	res, err := executor.Run(r.Context(), 30*time.Second, webhostCtlBin, "delete", req.HostName)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "output": res.Stdout})
}

func (s *Server) handleHostSetQuota(w http.ResponseWriter, r *http.Request) {
	var req struct {
		HostName string `json:"host_name"`
		QuotaGB  int    `json:"quota_gb"`
		QuotaMB  int    `json:"quota_mb"`
	}
	if err := decodeJSON(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid JSON payload")
		return
	}
	if err := validate.HostName(req.HostName); err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	quotaMB := req.QuotaMB
	if quotaMB == 0 && req.QuotaGB > 0 {
		quotaMB = req.QuotaGB * 1024
	}
	if err := validate.QuotaMB(quotaMB); err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}

	limitArg := fmt.Sprintf("limit -p bhard=%dm %s", quotaMB, req.HostName)
	res, err := executor.Run(r.Context(), 10*time.Second, "xfs_quota", "-x", "-c", limitArg, "/srv/host")
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "output": res.Stdout})
}

func (s *Server) handleHostPassword(w http.ResponseWriter, r *http.Request) {
	var req struct {
		HostName string `json:"host_name"`
		Password string `json:"password"`
	}
	if err := decodeJSON(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid JSON payload")
		return
	}
	if err := validate.HostName(req.HostName); err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	if err := validate.Password(req.Password); err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}

	if _, err := user.Lookup(req.HostName); err != nil {
		writeError(w, http.StatusNotFound, "host system user not found")
		return
	}
	if _, err := executor.RunWithStdin(r.Context(), 10*time.Second, req.HostName+":"+req.Password+"\n", "chpasswd"); err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}


func (s *Server) handleDomainPHP(w http.ResponseWriter, r *http.Request) {
	var req struct {
		HostName   string `json:"host_name"`
		DomainName string `json:"domain_name"`
	}
	if err := decodeJSON(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid JSON payload")
		return
	}
	if err := validate.HostName(req.HostName); err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	if err := validate.DomainName(req.DomainName); err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}

	res, err := executor.Run(r.Context(), 15*time.Second, webhostCtlBin, "domain-php", req.HostName, req.DomainName)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "output": res.Stdout})
}

func (s *Server) handleDomainProxy(w http.ResponseWriter, r *http.Request) {
	var req struct {
		HostName   string `json:"host_name"`
		DomainName string `json:"domain_name"`
		Port       int    `json:"port"`
	}
	if err := decodeJSON(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid JSON payload")
		return
	}
	if err := validate.HostName(req.HostName); err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	if err := validate.DomainName(req.DomainName); err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	if err := validate.Port(req.Port); err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}

	res, err := executor.Run(r.Context(), 15*time.Second, webhostCtlBin,
		"domain-proxy", req.HostName, req.DomainName, strconv.Itoa(req.Port))
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "output": res.Stdout})
}

func (s *Server) handleDomainDelete(w http.ResponseWriter, r *http.Request) {
	var req struct {
		DomainName string `json:"domain_name"`
	}
	if err := decodeJSON(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid JSON payload")
		return
	}
	if err := validate.DomainName(req.DomainName); err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}

	confPath := filepath.Join(nginxHostsDir, req.DomainName+".conf")
	if _, err := os.Stat(confPath); os.IsNotExist(err) {
		writeError(w, http.StatusNotFound, "domain configuration not found")
		return
	}
	if err := os.Remove(confPath); err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	if _, err := executor.Run(r.Context(), 10*time.Second, "nginx", "-t"); err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	if _, err := executor.Run(r.Context(), 10*time.Second, "systemctl", "reload", "nginx"); err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}


func (s *Server) handleAppConfigGet(w http.ResponseWriter, r *http.Request) {
	hostName := r.URL.Query().Get("host")
	if err := validate.HostName(hostName); err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	appDir := filepath.Join(hostBaseDir, hostName, "app")
	startBytes, _ := os.ReadFile(filepath.Join(appDir, ".start_cmd"))
	envBytes, _ := os.ReadFile(filepath.Join(appDir, ".env"))
	writeJSON(w, http.StatusOK, map[string]any{
		"ok":          true,
		"start_cmd":   strings.TrimSpace(string(startBytes)),
		"env_content": string(envBytes),
	})
}

func (s *Server) handleAppConfig(w http.ResponseWriter, r *http.Request) {
	var req struct {
		HostName   string `json:"host_name"`
		StartCmd   string `json:"start_cmd"`
		EnvContent string `json:"env_content"`
	}
	if err := decodeJSON(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid JSON payload")
		return
	}
	if err := validate.HostName(req.HostName); err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	if req.StartCmd != "" {
		if err := validate.StartCommand(req.StartCmd); err != nil {
			writeError(w, http.StatusBadRequest, err.Error())
			return
		}
	}
	if req.EnvContent != "" {
		if err := validate.EnvContent(req.EnvContent); err != nil {
			writeError(w, http.StatusBadRequest, err.Error())
			return
		}
	}

	u, err := user.Lookup(req.HostName)
	if err != nil {
		writeError(w, http.StatusNotFound, "host system user not found")
		return
	}
	uid, _ := strconv.Atoi(u.Uid)
	gid, _ := strconv.Atoi(u.Gid)

	appDir := filepath.Join("/srv/host", req.HostName, "app")
	if req.StartCmd != "" {
		startPath := filepath.Join(appDir, ".start_cmd")
		if err := os.WriteFile(startPath, []byte(strings.TrimSpace(req.StartCmd)+"\n"), 0640); err != nil {
			writeError(w, http.StatusInternalServerError, err.Error())
			return
		}
		_ = os.Chown(startPath, uid, gid)
	}
	if req.EnvContent != "" {
		envPath := filepath.Join(appDir, ".env")
		if err := os.WriteFile(envPath, []byte(req.EnvContent), 0600); err != nil {
			writeError(w, http.StatusInternalServerError, err.Error())
			return
		}
		_ = os.Chown(envPath, uid, gid)
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}


func (s *Server) handleAppService(w http.ResponseWriter, r *http.Request) {
	var req struct {
		HostName string `json:"host_name"`
		Action   string `json:"action"`
	}
	if err := decodeJSON(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid JSON payload")
		return
	}
	if err := validate.HostName(req.HostName); err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	if err := validate.AppAction(req.Action); err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}

	unit := "webapp@" + req.HostName
	res, err := executor.Run(r.Context(), 15*time.Second, "systemctl", req.Action, unit)
	if req.Action == "status" {
		// systemctl status returns non-zero when inactive; return stdout cleanly.
		writeJSON(w, http.StatusOK, map[string]any{"ok": true, "status": res.Stdout})
		return
	}
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "output": res.Stdout})
}

func (s *Server) handleAppLogs(w http.ResponseWriter, r *http.Request) {
	hostName := r.URL.Query().Get("host")
	if err := validate.HostName(hostName); err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	lines := 100
	if raw := r.URL.Query().Get("lines"); raw != "" {
		if n, err := strconv.Atoi(raw); err == nil && n >= 10 && n <= 500 {
			lines = n
		}
	}

	unit := "webapp@" + hostName
	res, err := executor.Run(r.Context(), 10*time.Second, "journalctl",
		"-u", unit, "-n", strconv.Itoa(lines), "--no-pager", "-o", "short-iso")
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "logs": res.Stdout})
}

func readDBEnv() (mongoUser, mongoPass string) {
	b, err := os.ReadFile("/etc/webhost-db.env")
	if err != nil {
		return "", ""
	}
	for _, line := range strings.Split(string(b), "\n") {
		line = strings.TrimSpace(line)
		if strings.HasPrefix(line, "MONGO_ADMIN_USER=") {
			mongoUser = strings.Trim(strings.TrimPrefix(line, "MONGO_ADMIN_USER="), `"'`)
		} else if strings.HasPrefix(line, "MONGO_ADMIN_PASS=") {
			mongoPass = strings.Trim(strings.TrimPrefix(line, "MONGO_ADMIN_PASS="), `"'`)
		}
	}
	return mongoUser, mongoPass
}

func (s *Server) handleDBSizes(w http.ResponseWriter, r *http.Request) {
	var req struct {
		PG    []string `json:"pg"`
		Mongo []string `json:"mongo"`
	}
	if err := decodeJSON(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid JSON payload")
		return
	}
	sizes := make(map[string]int64)
	for _, db := range req.PG {
		if err := validate.DBIdentifier(db); err != nil {
			continue
		}
		sql := fmt.Sprintf("SELECT COALESCE(pg_database_size('%s'), 0);", db)
		res, err := executor.Run(r.Context(), 5*time.Second, "sudo", "-u", "postgres", "psql", "-At", "-c", sql)
		if err == nil {
			if n, err := strconv.ParseInt(strings.TrimSpace(res.Stdout), 10, 64); err == nil {
				sizes["pg:"+db] = n
			}
		}
	}
	if len(req.Mongo) > 0 {
		mUser, mPass := readDBEnv()
		if mUser != "" && mPass != "" {
			uri := fmt.Sprintf("mongodb://%s:%s@127.0.0.1:27017/admin", mUser, mPass)
			for _, db := range req.Mongo {
				if err := validate.DBIdentifier(db); err != nil {
					continue
				}
				eval := fmt.Sprintf("JSON.stringify({size: db.getSiblingDB('%s').stats().storageSize || 0})", db)
				res, err := executor.Run(r.Context(), 5*time.Second, "mongosh", uri, "--quiet", "--eval", eval)
				if err == nil {
					var out struct {
						Size int64 `json:"size"`
					}
					if json.Unmarshal([]byte(res.Stdout), &out) == nil {
						sizes["mongo:"+db] = out.Size
					}
				}
			}
		}
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "sizes": sizes})
}

func (s *Server) handleDBCreate(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Type   string `json:"type"`
		DBName string `json:"db_name"`
		DBUser string `json:"db_user"`
		DBPass string `json:"db_pass"`
	}
	if err := decodeJSON(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid JSON payload")
		return
	}
	if req.Type != "pg" && req.Type != "mongo" {
		writeError(w, http.StatusBadRequest, "type must be 'pg' or 'mongo'")
		return
	}
	if err := validate.DBIdentifier(req.DBName); err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	if err := validate.DBIdentifier(req.DBUser); err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	if err := validate.Password(req.DBPass); err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}

	action := "create-" + req.Type
	res, err := executor.Run(r.Context(), 20*time.Second, webhostDBBin,
		action, req.DBName, req.DBUser, req.DBPass)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "output": res.Stdout})
}

func (s *Server) handleDBDelete(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Type   string `json:"type"`
		DBName string `json:"db_name"`
		DBUser string `json:"db_user"`
	}
	if err := decodeJSON(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid JSON payload")
		return
	}
	if req.Type != "pg" && req.Type != "mongo" {
		writeError(w, http.StatusBadRequest, "type must be 'pg' or 'mongo'")
		return
	}
	if err := validate.DBIdentifier(req.DBName); err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	if err := validate.DBIdentifier(req.DBUser); err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}

	action := "delete-" + req.Type
	res, err := executor.Run(r.Context(), 20*time.Second, webhostDBBin, action, req.DBName, req.DBUser)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "output": res.Stdout})
}

func (s *Server) handleBackupSnapshots(w http.ResponseWriter, r *http.Request) {
	res, err := executor.Run(r.Context(), 20*time.Second, "restic",
		"-r", resticRepo, "--password-file", resticPassFile, "snapshots", "--json")
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	var snapshots json.RawMessage
	if err := json.Unmarshal([]byte(res.Stdout), &snapshots); err != nil {
		snapshots = json.RawMessage("[]")
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "snapshots": snapshots})
}

func (s *Server) handleBackupRun(w http.ResponseWriter, r *http.Request) {
	if !s.backupMu.TryLock() {
		writeError(w, http.StatusConflict, "another backup or restore operation is already in progress")
		return
	}
	defer s.backupMu.Unlock()

	ctx, cancel := context.WithTimeout(r.Context(), 15*time.Minute)
	defer cancel()

	res, err := executor.Run(ctx, 15*time.Minute, webhostBackupBin)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "output": res.Stdout})
}

func (s *Server) handleBackupRestore(w http.ResponseWriter, r *http.Request) {
	var req struct {
		SnapshotID  string `json:"snapshot_id"`
		IncludePath string `json:"include_path"`
		TargetDir   string `json:"target_dir"`
	}
	if err := decodeJSON(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid JSON payload")
		return
	}
	if err := validate.SnapshotID(req.SnapshotID); err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	if err := validate.RestoreIncludePath(req.IncludePath); err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	target := req.TargetDir
	if target == "" {
		target = "/srv/backups/restore"
	}
	if !strings.HasPrefix(target, "/srv/backups/restore") && !strings.HasPrefix(target, "/srv/host/") {
		writeError(w, http.StatusBadRequest, "target_dir must be under /srv/backups/restore or /srv/host/")
		return
	}

	if !s.backupMu.TryLock() {
		writeError(w, http.StatusConflict, "another backup or restore operation is already in progress")
		return
	}
	defer s.backupMu.Unlock()

	res, err := executor.Run(r.Context(), 10*time.Minute, "restic",
		"-r", resticRepo, "--password-file", resticPassFile,
		"restore", req.SnapshotID, "--target", target, "--include", req.IncludePath)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "output": res.Stdout})
}

func (s *Server) handleFilesList(w http.ResponseWriter, r *http.Request) {
	hostName := r.URL.Query().Get("host")
	root := r.URL.Query().Get("root")
	relPath := r.URL.Query().Get("path")

	entries, err := files.List(hostBaseDir, hostName, root, relPath)
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "entries": entries})
}

func (s *Server) handleFilesMkdir(w http.ResponseWriter, r *http.Request) {
	var req struct {
		HostName string `json:"host_name"`
		Root     string `json:"root"`
		Path     string `json:"path"`
	}
	if err := decodeJSON(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid JSON payload")
		return
	}
	if err := files.Mkdir(hostBaseDir, req.HostName, req.Root, req.Path); err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}


func (s *Server) handleFilesDelete(w http.ResponseWriter, r *http.Request) {
	var req struct {
		HostName string `json:"host_name"`
		Root     string `json:"root"`
		Path     string `json:"path"`
	}
	if err := decodeJSON(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid JSON payload")
		return
	}
	if err := files.Delete(hostBaseDir, req.HostName, req.Root, req.Path); err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}


func (s *Server) handleFilesUploadSave(w http.ResponseWriter, r *http.Request) {
	var req struct {
		HostName string `json:"host_name"`
		Root     string `json:"root"`
		DirPath  string `json:"dir_path"`
		FileName string `json:"file_name"`
		TempPath string `json:"temp_path"`
	}
	if err := decodeJSON(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid JSON payload")
		return
	}
	cleanTemp := filepath.Clean(req.TempPath)
	if !strings.HasPrefix(cleanTemp, uploadTmpPrefix) {
		writeError(w, http.StatusBadRequest, "invalid temp_path")
		return
	}
	savedRel, err := files.SaveUploadedFile(hostBaseDir, req.HostName, req.Root, req.DirPath, req.FileName, cleanTemp)
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "saved_path": savedRel})
}

func (s *Server) handleFilesUnzip(w http.ResponseWriter, r *http.Request) {
	var req struct {
		HostName    string   `json:"host_name"`
		Root        string   `json:"root"`
		DirPath     string   `json:"dir_path"`
		Files       []string `json:"files"`
		CleanTarget bool     `json:"clean_target"`
	}
	if err := decodeJSON(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, "invalid JSON payload")
		return
	}
	count, err := files.Unzip(hostBaseDir, req.HostName, req.Root, req.DirPath, req.Files, req.CleanTarget)
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "extracted_count": count})
}
