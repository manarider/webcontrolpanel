package server

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestHealthEndpoint(t *testing.T) {
	srv := New()
	req := httptest.NewRequest(http.MethodGet, "/health", nil)
	rec := httptest.NewRecorder()
	srv.Handler().ServeHTTP(rec, req)

	if rec.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d", rec.Code)
	}
	var body map[string]any
	if err := json.Unmarshal(rec.Body.Bytes(), &body); err != nil {
		t.Fatalf("invalid json: %v", err)
	}
	if body["ok"] != true {
		t.Fatalf("expected ok=true, got %v", body)
	}
}

func TestValidationRejectsBadPayloads(t *testing.T) {
	srv := New()
	cases := []struct {
		method string
		path   string
		body   map[string]any
	}{
		{http.MethodPost, "/hosts/create", map[string]any{"host_name": "BAD;id", "quota_gb": 5, "password": "StrongPassword123"}},
		{http.MethodPost, "/hosts/create", map[string]any{"host_name": "valid01", "quota_gb": 5000, "password": "StrongPassword123"}},
		{http.MethodPost, "/domains/proxy", map[string]any{"host_name": "valid01", "domain_name": "app.example.com", "port": 80}},
		{http.MethodPost, "/databases/create", map[string]any{"type": "pg", "db_name": "webhost_panel_db", "db_user": "u1", "db_pass": "StrongPassword123"}},
		{http.MethodPost, "/apps/service", map[string]any{"host_name": "valid01", "action": "kill -9"}},
	}

	for _, tc := range cases {
		raw, _ := json.Marshal(tc.body)
		req := httptest.NewRequest(tc.method, tc.path, bytes.NewReader(raw))
		rec := httptest.NewRecorder()
		srv.Handler().ServeHTTP(rec, req)
		if rec.Code != http.StatusBadRequest {
			t.Errorf("%s %s expected 400, got %d (%s)", tc.method, tc.path, rec.Code, rec.Body.String())
		}
	}
}
