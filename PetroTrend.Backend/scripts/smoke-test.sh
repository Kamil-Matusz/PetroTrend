#!/usr/bin/env bash
# Runs a backend image next to a throwaway mongo:8 and calls the endpoints most likely to break
# in a native image. Usage: smoke-test.sh <image>
set -euo pipefail

image="${1:?usage: smoke-test.sh <image>}"
network=petrotrend-smoke
base=http://localhost:18080

cleanup() {
  docker rm -f smoke-app smoke-mongo >/dev/null 2>&1 || true
  docker network rm "$network" >/dev/null 2>&1 || true
}
trap cleanup EXIT
cleanup

curl() {
  command curl --max-time 10 "$@"
}

fail() {
  echo "FAIL: $1" >&2
  docker logs smoke-app >&2 || true
  exit 1
}

docker network create "$network" >/dev/null
docker run -d --name smoke-mongo --network "$network" mongo:8 >/dev/null
docker run -d --name smoke-app --network "$network" -p 18080:8080 \
  -e SPRING_MONGODB_URI=mongodb://smoke-mongo:27017/petrotrend "$image" >/dev/null

# Captures the body before grepping: `curl | grep -q` lets grep exit early, and pipefail then
# fails the check on SIGPIPE once a response no longer fits one write.
expect() {
  local path=$1 body pattern
  shift
  body=$(curl -fsS "$base$path") || fail "GET $path failed"
  for pattern in "$@"; do
    grep -qF -- "$pattern" <<<"$body" || fail "GET $path does not contain $pattern"
  done
}

for _ in $(seq 60); do
  [ "$(docker inspect -f '{{.State.Running}}' smoke-app)" = true ] || fail "container exited"
  [[ $(curl -fsS "$base/actuator/health" 2>/dev/null) == *'"UP"'* ]] && break
  sleep 1
done
expect /actuator/health '"UP"'
docker logs smoke-app 2>&1 | grep 'Started PetroTrendApplication' || true

yesterday=$(date -d yesterday +%F)
status=$(curl -sS -o /dev/null -w '%{http_code}' -X POST "$base/api/fuelPrices" \
  -H 'Content-Type: application/json' \
  -d "{\"fuelSymbol\":\"PB95\",\"currency\":\"PLN\",\"price\":6.49,\"date\":\"$yesterday\",\"source\":\"smoke\"}")
[ "$status" = 201 ] || fail "POST /api/fuelPrices returned $status, expected 201"

expect "/api/fuelPrices/latest?fuelSymbols=PB95" '6.49' "\"$yesterday\""
expect "/api/fuelPrices/search?fuelSymbol=PB95" '"page"' '6.49' "\"$yesterday\""

status=$(curl -sS -o /dev/null -w '%{http_code}' -X POST "$base/api/fuelPrices" \
  -H 'Content-Type: application/json' -d '{"fuelSymbol":"PB95"}')
[ "$status" = 400 ] || fail "invalid POST returned $status, expected 400"

expect /v3/api-docs 'PetroTrend API'
expect /scalar 'scalar.js'
curl -fsS -o /dev/null "$base/scalar/scalar.js" || fail "/scalar/scalar.js is not served"

echo "Smoke test passed for $image"
