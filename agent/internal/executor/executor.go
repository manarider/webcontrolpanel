package executor

import (
	"bytes"
	"context"
	"fmt"
	"os/exec"
	"strings"
	"time"
)

// Result holds command execution output.
type Result struct {
	Stdout string `json:"stdout"`
	Stderr string `json:"stderr"`
}

// Run executes a binary with explicit arguments (never via shell) and a timeout.
func Run(ctx context.Context, timeout time.Duration, binary string, args ...string) (Result, error) {
	cctx, cancel := context.WithTimeout(ctx, timeout)
	defer cancel()

	cmd := exec.CommandContext(cctx, binary, args...)
	var stdout, stderr bytes.Buffer
	cmd.Stdout = &stdout
	cmd.Stderr = &stderr

	err := cmd.Run()
	res := Result{
		Stdout: strings.TrimSpace(stdout.String()),
		Stderr: strings.TrimSpace(stderr.String()),
	}
	if err != nil {
		return res, fmt.Errorf("%s failed: %w (stderr: %s)", binary, err, res.Stderr)
	}
	return res, nil
}

// RunWithStdin executes a binary with stdin input (e.g. chpasswd) without shell interpolation.
func RunWithStdin(ctx context.Context, timeout time.Duration, stdinData string, binary string, args ...string) (Result, error) {
	cctx, cancel := context.WithTimeout(ctx, timeout)
	defer cancel()

	cmd := exec.CommandContext(cctx, binary, args...)
	cmd.Stdin = strings.NewReader(stdinData)
	var stdout, stderr bytes.Buffer
	cmd.Stdout = &stdout
	cmd.Stderr = &stderr

	err := cmd.Run()
	res := Result{
		Stdout: strings.TrimSpace(stdout.String()),
		Stderr: strings.TrimSpace(stderr.String()),
	}
	if err != nil {
		return res, fmt.Errorf("%s failed: %w (stderr: %s)", binary, err, res.Stderr)
	}
	return res, nil
}
