#!/usr/bin/env bash

# Usage:
#   ./launch.sh                 production (built client served by the server)
#   ./launch.sh dev             development (live reload)
#   NODE_ENV=dev ./launch.sh    same as above

set -Eeuo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

# Load Cloudflare configuration
CLOUDFLARE_CONFIG="$ROOT_DIR/cloudflare.conf"

if [[ -f "$CLOUDFLARE_CONFIG" ]]; then
    set -a
    # shellcheck source=./cloudflare.conf
    source "$CLOUDFLARE_CONFIG"
    set +a
fi

SERVER_PORT=3001
CLIENT_PORT=5173

MODE="prod"
case "${1:-${NODE_ENV:-}}" in
    dev|development) MODE="dev" ;;
esac

COMPOSE=(docker compose -f "$ROOT_DIR/docker-compose.yml")

if [[ "$MODE" == "dev" ]]; then
    COMPOSE+=(-f "$ROOT_DIR/docker-compose.dev.yml")
    export NODE_ENV=development
    SERVICES=(blindtest client)
    TUNNEL_PORT="$CLIENT_PORT"   # Vite proxies sockets and media to the server
else
    export NODE_ENV=production
    SERVICES=(blindtest)
    TUNNEL_PORT="$SERVER_PORT"
fi

TUNNEL_PID=""
TUNNEL_LOG="$(mktemp)"
CONTAINER_IDS=()

cleanup() {
    echo
    echo "Stopping Anime Blind Test..."

    if [[ -n "$TUNNEL_PID" ]]; then
        kill "$TUNNEL_PID" 2>/dev/null || true
    fi

    "${COMPOSE[@]}" down >/dev/null 2>&1 || true

    wait 2>/dev/null || true
    rm -f "$TUNNEL_LOG"

    echo "All processes stopped."
}

trap cleanup EXIT
trap 'exit 130' INT TERM

# Check dependencies
for cmd in docker cloudflared curl; do
    if ! command -v "$cmd" >/dev/null 2>&1; then
        echo "Error: $cmd is not installed."
        exit 1
    fi
done

if ! docker compose version >/dev/null 2>&1; then
    echo "Error: the Docker Compose plugin is not installed (docker compose)."
    exit 1
fi

if ! docker info >/dev/null 2>&1; then
    echo "Error: the Docker daemon is not running (or you lack permission to use it)."
    exit 1
fi

# Build and start the containers
echo "Building and starting the containers ($MODE mode)..."
"${COMPOSE[@]}" up -d --build

for service in "${SERVICES[@]}"; do
    CONTAINER_IDS+=("$("${COMPOSE[@]}" ps -q "$service")")
done

all_running() {
    for id in "${CONTAINER_IDS[@]}"; do
        if [[ "$(docker inspect -f '{{.State.Running}}' "$id" 2>/dev/null)" != "true" ]]; then
            return 1
        fi
    done
    return 0
}

wait_for() {
    local url="$1"

    for _ in {1..60}; do
        if curl -fsS "$url" >/dev/null 2>&1; then
            return 0
        fi

        if ! all_running; then
            return 1
        fi

        sleep 1
    done

    return 1
}

# Wait for everything to answer
echo "Waiting for the app..."

WAIT_URLS=("http://127.0.0.1:$SERVER_PORT/health")

if [[ "$MODE" == "dev" ]]; then
    WAIT_URLS+=("http://127.0.0.1:$CLIENT_PORT/")
fi

for url in "${WAIT_URLS[@]}"; do
    if ! wait_for "$url"; then
        echo "Error: $url did not come up."
        "${COMPOSE[@]}" logs --tail 50
        exit 1
    fi
done

# Start Cloudflare Tunnel
echo "Starting Cloudflare Tunnel..."

if [[ "$MODE" == "dev" ]]; then

    # Development: temporary Quick Tunnel
    cloudflared tunnel --url "http://127.0.0.1:$TUNNEL_PORT" \
        --no-autoupdate >"$TUNNEL_LOG" 2>&1 &

    TUNNEL_PID=$!

    DOMAIN=""

    echo "Waiting for temporary domain..."

    for _ in {1..60}; do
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

else

    # Production: permanent Cloudflare Tunnel

    if [[ -z "${CLOUDFLARED_TUNNEL_TOKEN:-}" ]]; then
        echo "Error: CLOUDFLARED_TUNNEL_TOKEN is missing from .env"
        exit 1
    fi

    if [[ -z "${PUBLIC_DOMAIN:-}" ]]; then
        echo "Error: PUBLIC_DOMAIN is missing from .env"
        exit 1
    fi

    DOMAIN="$PUBLIC_DOMAIN"

    cloudflared tunnel --no-autoupdate run \
        --token "$CLOUDFLARED_TUNNEL_TOKEN" \
        >"$TUNNEL_LOG" 2>&1 &

    TUNNEL_PID=$!

fi

echo
echo "=========================================="
echo "       ANIME BLIND TEST IS ONLINE"
echo "=========================================="
echo
echo "  Mode:       $MODE"
echo "  Public URL: $DOMAIN"

if [[ "$MODE" == "dev" ]]; then
    echo "  Local URL:  http://localhost:$CLIENT_PORT"
else
    echo "  Local URL:  http://localhost:$SERVER_PORT"
fi

echo
echo "  Logs:       docker compose logs -f"
echo "  Press Ctrl+C to stop everything."
echo "=========================================="
echo

# Keep script alive and detect failures
while true; do
    if ! all_running; then
        echo "A container stopped unexpectedly."
        "${COMPOSE[@]}" logs --tail 50
        exit 1
    fi

    if ! kill -0 "$TUNNEL_PID" 2>/dev/null; then
        echo "Cloudflare Tunnel stopped unexpectedly."
        cat "$TUNNEL_LOG"
        exit 1
    fi

    sleep 2
done
