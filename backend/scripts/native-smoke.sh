#!/usr/bin/env bash
# Verify the prebuilt Spring Boot image (native by default), its bundled admin UI and MongoDB.
# Compose v2.24.4+ supports !override. All ports are ephemeral and loopback only.
set -euo pipefail

cd "$(dirname "${BASH_SOURCE[0]}")/../.."
for tool in docker curl jq awk cmp; do
  command -v "$tool" >/dev/null || { echo "[smoke] missing $tool" >&2; exit 2; }
done
docker compose version >/dev/null
compose_files=(-f docker-compose.yml)
runtime=${SEAFOOD_SMOKE_RUNTIME:-native}
case "$runtime" in
  native) ready_timeout=30 ;;
  jvm)    ready_timeout=90; compose_files+=(-f docker-compose.jvm.yml) ;;
  *) echo '[smoke] SEAFOOD_SMOKE_RUNTIME must be native or jvm' >&2; exit 2 ;;
esac
export SEAFOOD_SMOKE_IMAGE="${SEAFOOD_SMOKE_IMAGE:-seafood-backend:$runtime}"
work_dir=$(mktemp -d "${TMPDIR:-/tmp}/seafood-native-XXXXXXXX")
project=$(basename "$work_dir" | tr '[:upper:]' '[:lower:]')
touch "$work_dir/empty.env"
cat > "$work_dir/smoke.yml" <<'YAML'
services:
  mongodb:
    container_name: ${COMPOSE_PROJECT_NAME}-mongodb
    ports: !override []
  backend:
    container_name: ${COMPOSE_PROJECT_NAME}-backend
    image: ${SEAFOOD_SMOKE_IMAGE}
    ports: !override
      - "127.0.0.1::8080"
      - "127.0.0.1::9090"
YAML
if [ "${SEAFOOD_VERIFY_CLIENTS:-false}" = true ]; then
  # These tests create disposable users, orders and images on this private replica set.
  cat >> "$work_dir/smoke.yml" <<'YAML'
    environment:
      SECURITY_RATE_LIMIT_REQUESTS_PER_MINUTE: "800"
      WECHAT_ENABLED: "false"
YAML
fi

# A new project name keeps smoke data separate from a developer's existing database volume.
compose=(docker compose --env-file "$work_dir/empty.env" -p "$project" "${compose_files[@]}"
  -f docker-compose.transactions.yml -f "$work_dir/smoke.yml")
cleanup() {
  local outcome=$?
  if [ "$outcome" -ne 0 ]; then
    "${compose[@]}" logs --tail 600 backend 2>/dev/null |
      grep -E 'ERROR|Caused by|RegistrationError| (java|org|com|jakarta)\.[a-zA-Z.]+(Exception|Error):' | tail -12 >&2 || true
  fi
  "${compose[@]}" down --volumes || echo "[smoke] failed to clean up $project" >&2
  rm -f "$work_dir"/{empty.env,smoke.yml,admin.html,detail.html,health,products,metrics,assets,asset,cookies,upload,image,before,after}
  rmdir "$work_dir"
}
trap cleanup EXIT
fail() { echo "[smoke] $*" >&2; exit 1; }
fetch_local() {
  curl --noproxy '*' --fail --silent --show-error --max-time 8 "$1" --output "$2"
}

# Inspect only the resolved configuration. The managed database is never contacted.
(
  unset MONGODB_URI SPRING_MONGODB_URI COMPOSE_PROFILES ADMIN_COOKIE_SECURE
  cloud=(docker compose --env-file "$work_dir/empty.env" -p "$project-cloud"
    -f docker-compose.yml -f docker-compose.cloud.yml)
  if "${cloud[@]}" config --quiet >/dev/null 2>&1; then fail 'managed mode accepted a missing database URI'; fi
  export MONGODB_URI='mongodb://db.invalid/isolated?replicaSet=rs0'
  export SPRING_MONGODB_URI='mongodb://stale.invalid/other'
  [ "$("${cloud[@]}" config --services)" = backend ] || fail 'managed mode starts local services'
  "${cloud[@]}" config --format json | jq -e '
    .services.backend as $b |
    ($b.depends_on | length) == 0 and ($b.ports | length) == 1 and
    $b.ports[0].host_ip == "127.0.0.1" and $b.environment.ADMIN_COOKIE_SECURE == "true" and
    $b.environment.SEAFOOD_ORDERS_TRANSACTIONS == "true" and
    $b.environment.MONGODB_URI == env.MONGODB_URI and
    $b.environment.SPRING_MONGODB_URI == env.MONGODB_URI' >/dev/null || fail 'incorrect managed database settings'
  echo "[smoke] Managed configuration uses only the specified URI and a loopback port"
)

"${compose[@]}" up -d --no-build || exit 3
wait_until_ready() {
  backend=$("${compose[@]}" ps -q backend)
  [ -n "$backend" ] || fail 'backend did not start'
  web="http://$("${compose[@]}" port backend 8080)"
  management="http://$("${compose[@]}" port backend 9090)"
  [[ "$web" == http://127.0.0.1:* && "$management" == http://127.0.0.1:* ]] || fail 'expected loopback ports'
  local deadline=$((SECONDS + ready_timeout))
  until fetch_local "$management/actuator/health" "$work_dir/health" 2>/dev/null &&
      jq -e '.status == "UP"' "$work_dir/health" >/dev/null; do
    if [ "$SECONDS" -ge "$deadline" ]; then
      "${compose[@]}" logs --tail 120 backend
      fail "management health was not UP within $ready_timeout seconds"
    fi
    sleep 1
  done
  echo "[smoke] Management health is UP"
}
wait_until_ready
fetch_local "$web/api/products?page=0&size=10" "$work_dir/products"
jq -e '.content | type == "array"' "$work_dir/products" >/dev/null || fail 'invalid products page'

# Check direct visits to the login and nested detail routes and every JS/CSS entry in the HTML.
fetch_local "$web/admin/login" "$work_dir/admin.html"
fetch_local "$web/admin/orders/smoke" "$work_dir/detail.html"
cmp -s "$work_dir/admin.html" "$work_dir/detail.html" || fail 'nested admin route lost the SPA entry'
grep -q 'id="root"' "$work_dir/admin.html" || fail 'missing admin root'
grep -Eo '/assets/[a-zA-Z0-9_-]+\.(js|css)' "$work_dir/admin.html" | sort -u > "$work_dir/assets"
grep -q '\.js$' "$work_dir/assets" && grep -q '\.css$' "$work_dir/assets" || fail 'missing JS or CSS entry'
while IFS= read -r asset; do
  fetch_local "$web$asset" "$work_dir/asset"
  [ -s "$work_dir/asset" ] || fail "empty asset $asset"
  if cmp -s "$work_dir/asset" "$work_dir/admin.html"; then fail "incorrect HTML response for $asset"; fi
done < "$work_dir/assets"
echo "[smoke] Products, admin routes and static assets passed"

fetch_local "$management/actuator/prometheus" "$work_dir/metrics"
grep -q 'http_server_requests_seconds_count' "$work_dir/metrics" || fail 'missing HTTP server metrics'
if [ "$runtime" = native ]; then
  # Nested Docker can report the whole parent cgroup, including compiler and JVM.
  echo "[smoke] Docker working set and limit: $(docker stats --no-stream --format '{{.MemUsage}}' "$backend")"
  if processes=$(docker top "$backend" -eo pid,rss,comm 2>/dev/null); then
    rss_kib=$(awk 'NR > 1 && $2 ~ /^[0-9]+$/ {total += $2} END {print total + 0}' <<< "$processes")
  else
    # Only use the daemon PID if it points to our native entrypoint on this host.
    pid=$(docker inspect --format '{{.State.Pid}}' "$backend")
    [[ "$pid" =~ ^[1-9][0-9]*$ ]] || fail 'backend has no running process'
    rss_kib=$(ps -p "$pid" -o rss=,comm= | awk '$2=="seafood-backend" {print $1}')
  fi
  [[ "$rss_kib" =~ ^[0-9]+$ ]] || fail 'backend RSS measurement is not a number'
  [ "$rss_kib" -gt 0 ] || fail 'unable to measure backend process RSS'
  echo "[smoke] Backend process RSS: $rss_kib KiB"
  [ "$rss_kib" -lt $((200 * 1024)) ] || fail "backend RSS must stay below 200 MiB"
fi

# Exercise cookie + CSRF on an empty database and prove that recreating the
# non-root container preserves the uploaded bytes. Secrets never enter the log.
image=frontend-uni/src/static/images/tabbar/home.png
http=(curl --noproxy '*' -fsS --max-time 12)
jq -nc '{username: (env.ADMIN_BOOTSTRAP_USERNAME // "admin"), password: env.ADMIN_BOOTSTRAP_PASSWORD}' |
  "${http[@]}" -c "$work_dir/cookies" -H 'Content-Type: application/json' --data-binary @- \
    "$web/api/admin/auth/cookie-login" -o /dev/null
http+=(-b "$work_dir/cookies")
csrf=$("${http[@]}" "$web/api/admin/auth/csrf" | jq -er '.csrfToken')
"${http[@]}" "$web/api/admin/dashboard" | jq -e '.orderStats.gmvToday == 0 and .orderStats.awaitingShipment == 0' >/dev/null

# Empty pages skip Spring Data's document and aggregation readers. Exercise both
# paths in native code even when the optional browser suite is not installed.
product_id=$("${http[@]}" -H "X-CSRF-Token: $csrf" -H 'Content-Type: application/json' \
  --data '{"name":"验收用鲜鱼","price":50,"stock":7,"category":"鱼类"}' "$web/api/admin/products" |
  jq -er '.id | select(type == "string" and length > 0)')
"${http[@]}" "$web/api/admin/products" | jq -e --arg id "$product_id" \
  '.content[0] | .id == $id and .stock == 7 and .status == "ACTIVE"' >/dev/null
"${http[@]}" "$web/api/admin/products/stats" | jq -e '.onSale == 1 and .byCategory["鱼类"] == 1' >/dev/null
"${http[@]}" "$web/api/admin/dashboard" | jq -e --arg id "$product_id" \
  '.productStats.total == 1 and .lowStock[0].id == $id and .lowStock[0].stock == 7' >/dev/null
"${http[@]}" -X DELETE -H "X-CSRF-Token: $csrf" "$web/api/admin/products/$product_id" -o /dev/null
echo "[smoke] Product readback, category counts and low-stock alerts passed"
"${http[@]}" -H "X-CSRF-Token: $csrf" -F "files=@$image;type=image/png" "$web/api/admin/uploads" -o "$work_dir/upload"
url=$(jq -er '.files[0].url' "$work_dir/upload")
[[ "$url" == /api/static/uploads/* ]] || fail 'unexpected image URL'

order_snapshot() {
  "${http[@]}" "$web/api/admin/orders/$order_id/detail" |
    jq -eS 'select(.order.status == "COMPLETED" and .order.totalAmount == 102 and
      .order.shippingAddress.detail == "联调路 1 号" and .order.remark == "到门口请联系" and
      .order.latestRefund.status == "REJECTED" and .order.latestRefund.rejectReason == "请补充凭证" and
      (.order.tracking.trackingNumber | startswith("SF")) and .items[0].product.stock == 8)
      | {order, stock: .items[0].product.stock}'
}
if [ "${SEAFOOD_VERIFY_CLIENTS:-false}" = true ]; then
  export SEAFOOD_SMOKE_PORT="${web##*:}"
  python3 scripts/smoke-admin.py
  (cd frontend-uni && npm run test:checkout)
  # The last completed order had its address-book entry deleted and refund declined.
  order_id=$("${http[@]}" "$web/api/admin/dashboard" |
    jq -er 'first(.recentOrders[] | select(.status == "COMPLETED") | .id)')
  order_snapshot > "$work_dir/before"
  "${compose[@]}" up -d --no-build --force-recreate mongodb backend
else
  "${compose[@]}" up -d --no-build --no-deps --force-recreate backend
fi
wait_until_ready
fetch_local "$web$url" "$work_dir/image"
cmp -s "$work_dir/image" "$image" || fail 'uploaded bytes changed after backend recreation'
echo "[smoke] Cookie login, dashboard and image persistence passed"

if [ "${SEAFOOD_VERIFY_CLIENTS:-false}" = true ]; then
  order_snapshot > "$work_dir/after"
  cmp -s "$work_dir/before" "$work_dir/after" || fail 'order or stock changed after database recreation'
  echo "[smoke] Order snapshot, shipment and stock persisted across database and backend recreation"
fi
"${http[@]}" -X POST -H "X-CSRF-Token: $csrf" "$web/api/admin/auth/logout" -o /dev/null
echo "[smoke] All checks passed"
