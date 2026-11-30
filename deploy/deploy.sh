#!/usr/bin/env bash
set -euo pipefail

APP_DIR="${APP_DIR:-/opt/inkstudio}"
BRANCH="${BRANCH:-main}"
SERVICE_NAME="${SERVICE_NAME:-inkstudio}"
ENV_FILE="$APP_DIR/apps/server/.env"

echo "[deploy] Starting InkStudio deployment in $APP_DIR (branch: $BRANCH)"
cd "$APP_DIR"

# 1. Sync latest code from GitHub while preserving gitignored .env and data/
git fetch origin "$BRANCH"
git reset --hard "origin/$BRANCH"

# 2. Install dependencies cleanly
if command -v yarn >/dev/null 2>&1; then
  YARN_BIN="$(command -v yarn)"
else
  npm install -g yarn
  YARN_BIN="$(command -v yarn)"
fi

"$YARN_BIN" install --frozen-lockfile --ignore-scripts || "$YARN_BIN" install --ignore-scripts

# 3. Build shared, server typecheck, and frontend production bundle
"$YARN_BIN" build

# 4. Sync systemd service definition if changed
if [ -f "$APP_DIR/deploy/inkstudio.service" ]; then
  if ! cmp -s "$APP_DIR/deploy/inkstudio.service" "/etc/systemd/system/${SERVICE_NAME}.service" 2>/dev/null; then
    cp "$APP_DIR/deploy/inkstudio.service" "/etc/systemd/system/${SERVICE_NAME}.service"
    systemctl daemon-reload
    systemctl enable "$SERVICE_NAME"
  fi
fi

# 5. Restart service
systemctl restart "$SERVICE_NAME"

# 6. Resolve configured PORT for health check
PORT="3010"
if [ -f "$ENV_FILE" ]; then
  ENV_PORT="$(grep -E '^PORT=' "$ENV_FILE" | tail -n 1 | cut -d '=' -f2- | tr -d '[:space:]\r\"'\''' || true)"
  if [ -n "$ENV_PORT" ]; then
    PORT="$ENV_PORT"
  fi
fi

echo "[deploy] Waiting for health check at http://127.0.0.1:${PORT}/api/health ..."
for i in $(seq 1 25); do
  if curl -fsS "http://127.0.0.1:${PORT}/api/health" >/dev/null 2>&1; then
    echo "[deploy] Health check passed:"
    curl -fsS "http://127.0.0.1:${PORT}/api/health"
    echo ""
    echo "[deploy] InkStudio deployed successfully (commit $(git rev-parse --short HEAD))."
    exit 0
  fi
  sleep 1
done

echo "[deploy] ERROR: Health check failed after 25s. Recent logs:" >&2
journalctl -u "$SERVICE_NAME" -n 40 --no-pager >&2 || true
exit 1
