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
  sed -e "s/__PORT__/$public_port/" -e "s/__UPSTREAM_PORT__/$PORT/" "$NGINX_TEMPLATE" > /tmp/nginx/nginx.conf
  nginx -t -c /tmp/nginx/nginx.conf
  nginx -c /tmp/nginx/nginx.conf &
fi
if [ "$#" -eq 0 ]; then
  set -- pnpm start
fi
exec "$@"
