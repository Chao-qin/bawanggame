#!/bin/bash
set -e
cd "$(dirname "$0")"
if [ -z "$TURN_URL" ] && [ -z "$RENDER" ] && [ "$TURN" != "0" ] && command -v turnserver >/dev/null; then
  TURN_IP=${TURN_IP:-$(curl -fsS --max-time 5 https://api.ipify.org || true)}
  if [ -n "$TURN_IP" ]; then
    export TURN_SECRET=${TURN_SECRET:-$(head -c 24 /dev/urandom | base64 | tr -d '/+=')}
    export TURN_URL="turn:$TURN_IP:3478,turn:$TURN_IP:3478?transport=tcp"
    turn_options=()
    if [ -n "$TURN_STATE_DIR" ]; then
      turn_options+=(--pidfile="$TURN_STATE_DIR/turnserver.pid" --log-file=stdout --simple-log)
    fi
    turnserver -c turnserver.conf --external-ip="$TURN_IP" --static-auth-secret="$TURN_SECRET" "${turn_options[@]}" &
  fi
fi
# In the Docker image nginx owns the public port and serves static files; Node moves to loopback behind it.
if [ -n "$NGINX_TEMPLATE" ]; then
  public_port=${PORT:-8080}
  export PORT=${UPSTREAM_PORT:-3000} HOST=127.0.0.1
  relay_port=${RELAY_PORT:-3001}
  export RELAY_HOST=127.0.0.1 RELAY_PORT=$relay_port
  ./relay &
  relay_pid=$!
  cleanup_relay() {
    if [ -n "${relay_pid:-}" ]; then
      kill "$relay_pid" 2>/dev/null || true
      wait "$relay_pid" 2>/dev/null || true
      relay_pid=""
    fi
  }
  trap cleanup_relay EXIT
  mkdir -p /tmp/nginx
  # Retired domains get the migration notice. nginx renders the same LEGACY_HOSTS list Node reads, so a domain added to
  # the environment is diverted and explained by both layers; an empty list leaves only the map default. nginx rejects a
  # map with two identical keys, so entries are normalized, validated and de-duplicated before they are written.
  {
    echo 'map $host $legacy_divert {'
    echo '  default 0;'
    declare -A legacy_seen=()
    while IFS= read -r host; do
      host=$(printf '%s' "$host" | tr 'A-Z' 'a-z' | tr -d '\r')
      if [[ $host =~ ^[[:space:]]*(\[[0-9a-f:.]+\]|[a-z0-9.-]+)(:[0-9]+)?[[:space:]]*$ ]]; then
        host=${BASH_REMATCH[1]%.}
        if [[ -n $host && -z ${legacy_seen[$host]:-} ]]; then
          legacy_seen[$host]=1
          printf '  "%s" 1;\n' "$host"
        fi
      fi
    done < <(printf '%s\n' "${LEGACY_HOSTS:-}" | tr ',\n' '\n\n')
    echo '}'
  } > /tmp/nginx/legacy-hosts.map
  sed -e "s/__PORT__/$public_port/" -e "s/__UPSTREAM_PORT__/$PORT/" -e "s/__RELAY_PORT__/$relay_port/" "$NGINX_TEMPLATE" > /tmp/nginx/nginx.conf
  nginx -t -c /tmp/nginx/nginx.conf
  nginx -c /tmp/nginx/nginx.conf &
fi
if [ "$#" -eq 0 ]; then
  set -- pnpm start
fi
if [ -n "$NGINX_TEMPLATE" ]; then
  # Keep a shell around the app so the EXIT trap stops the relay on shutdown; signals are forwarded by the trap.
  app_pid=""
  on_signal() {
    if [ -n "$app_pid" ]; then
      kill -TERM "$app_pid" 2>/dev/null || true
    fi
    exit "$1"
  }
  trap 'on_signal 143' TERM
  trap 'on_signal 130' INT
  "$@" &
  app_pid=$!
  set +e
  wait "$app_pid"
  status=$?
  set -e
  exit "$status"
fi
exec "$@"
