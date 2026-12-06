#!/usr/bin/env bash
set -euo pipefail

: "${DATABASE_URL:?Set the restricted Supabase DATABASE_URL in Render}"
: "${VITE_FIREBASE_PROJECT_ID:?Set the Firebase project ID in Render}"
: "${GOOGLE_APPLICATION_CREDENTIALS:?Set the Firebase Admin secret file path in Render}"
if [[ ! -r "$GOOGLE_APPLICATION_CREDENTIALS" ]]; then
    printf '%s\n' 'The Firebase Admin secret file is missing or unreadable.' >&2
    exit 1
fi

export FIREBASE_PROJECT_ID=$VITE_FIREBASE_PROJECT_ID
if [[ -z "${CORS_ORIGINS:-}" ]]; then
    printf -v CORS_ORIGINS '["%s"]' "${RENDER_EXTERNAL_URL:?Set CORS_ORIGINS or use the Render service URL}"
    export CORS_ORIGINS
fi
export NITRO_HOST=127.0.0.1 NITRO_PORT=3000

children=()
stop_services() {
    if (( ${#children[@]} )); then
        kill "${children[@]}" 2>/dev/null || true
        wait "${children[@]}" 2>/dev/null || true
    fi
}
trap stop_services EXIT
trap 'exit 143' TERM
trap 'exit 130' INT

python -m uvicorn app.main:app --host 127.0.0.1 --port 8000 \
    --proxy-headers --forwarded-allow-ips 127.0.0.1 --ws-max-size 16384 --ws-per-message-deflate false &
children+=("$!")
node /app/web/server/index.mjs &
children+=("$!")
caddy run --config /app/Caddyfile.render --adapter caddyfile &
children+=("$!")

if wait -n "${children[@]}"; then
    exit 1
else
    exit $?
fi
