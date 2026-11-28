package server

import (
	"fmt"
	"net/http"
	"os"
	"os/user"
	"path/filepath"
	"strconv"
	"time"

	"webhost-agent/internal/executor"
	"webhost-agent/internal/validate"
)

func renderStarterHTML(domainName, hostName, runtimeLabel string) string {
	return fmt.Sprintf(`<!doctype html>
<html lang="th">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>%s — พร้อมให้บริการ</title>
  <style>
    body { font-family: system-ui, -apple-system, sans-serif; min-height: 100vh; margin: 0; display: flex; align-items: center; justify-content: center; background: linear-gradient(135deg, #0f172a 0%%, #1e3a8a 55%%, #0284c7 100%%); color: #0f172a; padding: 24px; }
    .card { max-width: 560px; width: 100%%; background: #fff; border-radius: 20px; padding: 32px; box-shadow: 0 25px 50px -12px rgba(0,0,0,0.4); }
    .badge { display: inline-block; padding: 5px 12px; border-radius: 999px; background: #dcfce7; color: #166534; font-size: 12px; font-weight: 700; margin-bottom: 14px; }
    h1 { font-size: 24px; margin: 0 0 8px; color: #1e3a8a; }
    p { color: #475569; line-height: 1.6; margin: 0 0 20px; }
    .meta { background: #f1f5f9; padding: 14px; border-radius: 12px; font-family: monospace; font-size: 13px; line-height: 1.8; }
  </style>
</head>
<body>
  <div class="card">
    <span class="badge">● ONLINE — %s</span>
    <h1>ยินดีต้อนรับสู่ %s</h1>
    <p>เว็บไซต์ของคุณพร้อมออนไลน์แล้ว สามารถอัปโหลดไฟล์หรือแก้ไขโค้ดได้ผ่าน NSM Webhost Control Panel</p>
    <div class="meta">Host: %s<br/>Domain: %s<br/>Runtime: %s</div>
  </div>
</body>
</html>`, domainName, runtimeLabel, domainName, hostName, domainName, runtimeLabel)
}

func (s *Server) handleAppInitStarter(w http.ResponseWriter, r *http.Request) {
	var req struct {
		HostName    string `json:"host_name"`
		DomainName  string `json:"domain_name"`
		RuntimeType string `json:"runtime_type"`
		Port        int    `json:"port"`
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
	if req.RuntimeType != "php" {
		if err := validate.Port(req.Port); err != nil {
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

	writeOwned := func(p string, data []byte, mode os.FileMode) error {
		if _, err := os.Stat(p); err == nil {
			return nil // Keep user's existing file
		}
		if err := os.WriteFile(p, data, mode); err != nil {
			return err
		}
		return os.Chown(p, uid, gid)
	}

	appDir := filepath.Join(hostBaseDir, req.HostName, "app")
	pubDir := filepath.Join(hostBaseDir, req.HostName, "public_html")

	switch req.RuntimeType {
	case "php":
		html := renderStarterHTML(req.DomainName, req.HostName, "PHP 8.5 FPM")
		phpCode := "<?php\nheader('Content-Type: text/html; charset=utf-8');\n?>\n" + html
		if err := writeOwned(filepath.Join(pubDir, "index.php"), []byte(phpCode), 0644); err != nil {
			writeError(w, http.StatusInternalServerError, err.Error())
			return
		}
	case "node":
		html := renderStarterHTML(req.DomainName, req.HostName, "Node.js 26")
		js := fmt.Sprintf(`const http = require('node:http');
const port = process.env.PORT || %d;
const html = %q;
http.createServer((req, res) => {
  if (req.url === '/health') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ ok: true, host: %q, runtime: 'node' }));
  }
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
  res.end(html);
}).listen(port, '127.0.0.1', () => console.log('Listening on 127.0.0.1:' + port));
`, req.Port, html, req.HostName)
		if err := writeOwned(filepath.Join(appDir, "server.js"), []byte(js), 0644); err != nil {
			writeError(w, http.StatusInternalServerError, err.Error())
			return
		}
	case "python":
		html := renderStarterHTML(req.DomainName, req.HostName, "Python 3")
		py := fmt.Sprintf(`import json, os
from http.server import BaseHTTPRequestHandler, HTTPServer

HTML = %q
PORT = int(os.environ.get("PORT", %d))

class Handler(BaseHTTPRequestHandler):
    def do_GET(self):
        if self.path == "/health":
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.end_headers()
            self.wfile.write(json.dumps({"ok": True, "host": %q, "runtime": "python"}).encode())
            return
        self.send_response(200)
        self.send_header("Content-Type", "text/html; charset=utf-8")
        self.end_headers()
        self.wfile.write(HTML.encode("utf-8"))

HTTPServer(("127.0.0.1", PORT), Handler).serve_forever()
`, html, req.Port, req.HostName)
		if err := writeOwned(filepath.Join(appDir, "app.py"), []byte(py), 0644); err != nil {
			writeError(w, http.StatusInternalServerError, err.Error())
			return
		}
	case "go":
		html := renderStarterHTML(req.DomainName, req.HostName, "Go Binary")
		goSrc := fmt.Sprintf(`package main

import (
	"encoding/json"
	"log"
	"net/http"
	"os"
)

func main() {
	port := os.Getenv("PORT")
	if port == "" {
		port = "%d"
	}
	html := %q
	mux := http.NewServeMux()
	mux.HandleFunc("/", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "text/html; charset=utf-8")
		_, _ = w.Write([]byte(html))
	})
	mux.HandleFunc("/health", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(map[string]any{"ok": true, "host": %q, "runtime": "go"})
	})
	log.Fatal(http.ListenAndServe("127.0.0.1:"+port, mux))
}
`, req.Port, html, req.HostName)
		mainPath := filepath.Join(appDir, "main.go")
		binPath := filepath.Join(appDir, "app-bin")
		if err := writeOwned(mainPath, []byte(goSrc), 0644); err != nil {
			writeError(w, http.StatusInternalServerError, err.Error())
			return
		}
		if _, err := os.Stat(binPath); os.IsNotExist(err) {
			if _, err := executor.Run(r.Context(), 30*time.Second, "go", "build", "-o", binPath, mainPath); err != nil {
				writeError(w, http.StatusInternalServerError, err.Error())
				return
			}
			_ = os.Chmod(binPath, 0755)
			_ = os.Chown(binPath, uid, gid)
		}
	default:
		writeError(w, http.StatusBadRequest, "unsupported runtime_type")
		return
	}

	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}
