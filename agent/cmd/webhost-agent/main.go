package main

import (
	"context"
	"log"
	"net"
	"net/http"
	"os"
	"os/signal"
	"os/user"
	"strconv"
	"syscall"
	"time"

	"webhost-agent/internal/server"
)

func main() {
	sockPath := os.Getenv("AGENT_SOCKET")
	if sockPath == "" {
		sockPath = "/run/webhost-agent.sock"
	}

	_ = os.Remove(sockPath)

	listener, err := net.Listen("unix", sockPath)
	if err != nil {
		log.Fatalf("failed to listen on %s: %v", sockPath, err)
	}
	defer listener.Close()

	// Set ownership to root:webhostpanel (if group exists) and mode 0660.
	if grp, err := user.LookupGroup("webhostpanel"); err == nil {
		if gid, err := strconv.Atoi(grp.Gid); err == nil {
			if err := os.Chown(sockPath, 0, gid); err != nil {
				log.Printf("warning: chown socket failed: %v", err)
			}
		}
	}
	if err := os.Chmod(sockPath, 0660); err != nil {
		log.Fatalf("failed to chmod socket %s: %v", sockPath, err)
	}

	srv := &http.Server{
		Handler:           server.New().Handler(),
		ReadHeaderTimeout: 10 * time.Second,
	}

	go func() {
		log.Printf("webhost-agent listening on unix://%s", sockPath)
		if err := srv.Serve(listener); err != nil && err != http.ErrServerClosed {
			log.Fatalf("server error: %v", err)
		}
	}()

	sigCh := make(chan os.Signal, 1)
	signal.Notify(sigCh, syscall.SIGINT, syscall.SIGTERM)
	<-sigCh

	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	_ = srv.Shutdown(ctx)
	_ = os.Remove(sockPath)
}
