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
  mkdir -p /tmp/nginx
  # Retired domains get the migration notice. nginx renders the same LEGACY_HOSTS list Node reads, so a domain added to
  # the environment is diverted and explained by both layers; an empty list leaves only the map default.
  {
    echo 'map $host $legacy_divert {'
    echo '  default 0;'
    IFS=',' read -r -a legacy_hosts <<< "${LEGACY_HOSTS:-}"
    for host in "${legacy_hosts[@]}"; do
      # Same normalization Node applies: drop the port, keep a bracketed IPv6 literal. Only a bare host reaches the map,
      # so a malformed entry can never inject nginx syntax.
      host=$(printf '%s' "$host" | tr 'A-Z' 'a-z' | tr -d '[:space:]')
      if [[ $host =~ ^(\[[0-9a-f:.]+\]|[a-z0-9.-]+)(:[0-9]+)?$ ]]; then
        printf '  "%s" 1;\n' "${BASH_REMATCH[1]}"
      fi
    done
    echo '}'
  } > /tmp/nginx/legacy-hosts.map
  sed -e "s/__PORT__/$public_port/" -e "s/__UPSTREAM_PORT__/$PORT/" "$NGINX_TEMPLATE" > /tmp/nginx/nginx.conf
  nginx -t -c /tmp/nginx/nginx.conf
  nginx -c /tmp/nginx/nginx.conf &
fi
if [ "$#" -eq 0 ]; then
  set -- pnpm start
fi
exec "$@"
