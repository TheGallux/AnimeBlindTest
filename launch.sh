#!/usr/bin/env bash

set -Eeuo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
CLIENT_DIR="$ROOT_DIR/client"
SERVER_DIR="$ROOT_DIR/server"

PIDS=()
TUNNEL_LOG="$(mktemp)"
BACKEND_LOG="$(mktemp)"
FRONTEND_LOG="$(mktemp)"

cleanup() {
    echo
    echo "Stopping Anime Blind Test..."

    for pid in "${PIDS[@]}"; do
        kill "$pid" 2>/dev/null || true
    done

    wait 2>/dev/null || true
    rm -f "$TUNNEL_LOG" "$BACKEND_LOG" "$FRONTEND_LOG"

    echo "All processes stopped."
}

trap cleanup EXIT INT TERM

# Check dependencies
for cmd in node npm cloudflared; do
    if ! command -v "$cmd" >/dev/null 2>&1; then
        echo "Error: $cmd is not installed."
        exit 1
    fi
done

# Start backend
echo "Starting backend..."
(
    cd "$SERVER_DIR"
    npm run dev
) >"$BACKEND_LOG" 2>&1 &
BACKEND_PID=$!
PIDS+=("$BACKEND_PID")

# Start frontend
echo "Starting frontend..."
(
    cd "$CLIENT_DIR"
    npm run dev -- --host 0.0.0.0
) >"$FRONTEND_LOG" 2>&1 &
FRONTEND_PID=$!
PIDS+=("$FRONTEND_PID")

# Wait for frontend to become available
echo "Waiting for frontend..."
for i in {1..30}; do
    if curl -fsS http://127.0.0.1:5173/ >/dev/null 2>&1; then
        break
    fi
    sleep 1
done

if ! curl -fsS http://127.0.0.1:5173/ >/dev/null 2>&1; then
    echo "Error: Frontend did not start."
    cat "$FRONTEND_LOG"
    exit 1
fi

# Start Cloudflare Tunnel
echo "Starting Cloudflare Tunnel..."
cloudflared tunnel --url http://127.0.0.1:5173 --no-autoupdate >"$TUNNEL_LOG" 2>&1 &
TUNNEL_PID=$!
PIDS+=("$TUNNEL_PID")

# Wait for public URL
DOMAIN=""
echo "Waiting for public domain..."

for i in {1..60}; do
    DOMAIN="$(grep -oE 'https://[a-zA-Z0-9-]+\.trycloudflare\.com' "$TUNNEL_LOG" | head -n 1 || true)"

    if [[ -n "$DOMAIN" ]]; then
        break
    fi

    if ! kill -0 "$TUNNEL_PID" 2>/dev/null; then
        echo "Error: Cloudflare Tunnel exited unexpectedly."
        cat "$TUNNEL_LOG"
        exit 1
    fi

    sleep 1
done

if [[ -z "$DOMAIN" ]]; then
    echo "Error: Could not retrieve Cloudflare domain."
    cat "$TUNNEL_LOG"
    exit 1
fi

echo
echo "=========================================="
echo "       ANIME BLIND TEST IS ONLINE"
echo "=========================================="
echo
echo "  Public URL: $DOMAIN"
echo
echo "  Press Ctrl+C to stop everything."
echo "=========================================="
echo

# Keep script alive and detect process failures
while true; do
    if ! kill -0 "$BACKEND_PID" 2>/dev/null; then
        echo "Backend stopped unexpectedly."
        cat "$BACKEND_LOG"
        exit 1
    fi

    if ! kill -0 "$FRONTEND_PID" 2>/dev/null; then
        echo "Frontend stopped unexpectedly."
        cat "$FRONTEND_LOG"
        exit 1
    fi

    if ! kill -0 "$TUNNEL_PID" 2>/dev/null; then
        echo "Cloudflare Tunnel stopped unexpectedly."
        cat "$TUNNEL_LOG"
        exit 1
    fi

    sleep 2
done
