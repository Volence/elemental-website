#!/bin/sh
# Sent over SSH by deploy.yml. The probe never owns the gateway or runs jobs.
set -eu
cd "${APP_DIR:-/home/ubuntu/elemental-website}"
live=elemental-website-payload-1
candidate=elemental-website-payload-new
previous=elemental-website-payload-previous

: "${GHCR_USER:?Missing registry user}" "${GHCR_PAT:?Missing registry token}"
case "${IMAGE_REF:-}" in
  ghcr.io/volence/elemental-website@sha256:?*) ;;
  *) echo 'Expected the image digest from this build' >&2; exit 1 ;;
esac
password=$(sed -n 's/^POSTGRES_PASSWORD=//p' .env)
: "${password:?Missing POSTGRES_PASSWORD in .env}"
grep -q '^PAYLOAD_SECRET=.' .env || { echo 'Missing PAYLOAD_SECRET' >&2; exit 1; }
printf '%s' "$GHCR_PAT" | docker login ghcr.io -u "$GHCR_USER" --password-stdin
unset GHCR_PAT
docker pull "$IMAGE_REF"

if docker container inspect "$previous" >/dev/null 2>&1; then
  echo 'An earlier handoff left a previous container. Check it before deploying.' >&2
  exit 1
fi

# Keep the actual old container, including its image, environment and mounts,
# until the live port and the configured Discord gateway are both ready.
probing=false
preserved=false
started=false
rollback() {
  status=$?
  trap - EXIT INT TERM HUP
  if [ "$probing" = true ]; then docker rm -f "$candidate" >/dev/null || true; fi
  if [ "$status" -ne 0 ]; then
    if [ "$started" = true ]; then docker rm -f "$live" >/dev/null || true; fi
    if [ "$preserved" = true ]; then
      echo 'Restoring the previous container' >&2
      docker rename "$previous" "$live"
      docker start "$live" >/dev/null
    fi
  fi
  exit "$status"
}
trap rollback EXIT
trap 'exit 1' INT TERM HUP

launch() {
  name=$1
  port=$2
  shift 2
  docker run -d --name "$name" -p "127.0.0.1:$port:3000" \
    --env-file .env -e NODE_ENV=production -e PAYLOAD_DB_PUSH=false \
    -e "DATABASE_URI=postgresql://payload:${password}@elemental-website-postgres-1:5432/payload" \
    --network elemental-website_default \
    -v elemental-website_media:/app/public/media \
    -v elemental-website_graphics_assets:/app/public/graphics-assets \
    "$@" "$IMAGE_REF" >/dev/null
}

wait_ready() {
  attempts=0
  while [ "$attempts" -lt 12 ]; do
    if code=$(curl -s --max-time 8 -o /dev/null -w '%{http_code}' "http://127.0.0.1:$1/api/health/ready") && [ "$code" = 200 ]; then
      return 0
    fi
    attempts=$((attempts + 1))
    sleep 2
  done
  echo "Readiness failed on port $1" >&2
  return 1
}

# An interrupted preflight may have left this dedicated probe behind.
docker rm -f "$candidate" >/dev/null 2>&1 || true
probing=true
launch "$candidate" 3001 -e DEPLOY_PROBE_ONLY=true -e DISCORD_BOT_TOKEN= -e DISCORD_GUILD_ID=
wait_ready 3001
docker rm -f "$candidate" >/dev/null
probing=false

if docker container inspect "$live" >/dev/null 2>&1; then
  docker rename "$live" "$previous"
  preserved=true
  docker stop --time 25 "$previous" >/dev/null
fi
started=true
launch "$live" 3000 --restart unless-stopped -e DEPLOY_PROBE_ONLY=false
wait_ready 3000

trap - EXIT INT TERM HUP
if [ "$preserved" = true ]; then docker rm "$previous" >/dev/null; fi
echo 'Production ready'
