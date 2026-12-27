#!/usr/bin/env bash
set -euo pipefail

chart="$(dirname "$0")/../Kubernetes"
credential_args=(
  --set-string credentials.betterAuthSecret=test-auth-secret
  --set-string credentials.databaseUrl=postgresql://test
  --set-string credentials.riotApiKey=test-riot-key
  --set-string credentials.twitchClientId=test-client-id
  --set-string credentials.twitchClientSecret=test-client-secret
  --set-string credentials.twitchEventsubSecret=test-eventsub-secret
)
helm lint "$chart" "${credential_args[@]}" >/dev/null

render() {
  helm template test "$chart" "${credential_args[@]}" "$@"
}

assert_absent() {
  if grep -qi "$1" <<<"$2"; then
    echo "Unexpected chart output: $1" >&2
    exit 1
  fi
}

default="$(render)"
grep -q 'kind: HorizontalPodAutoscaler' <<<"$default"
grep -q 'type: ClusterIP' <<<"$default"
grep -q 'targetPort: 3000' <<<"$default"
grep -q 'readinessProbe:' <<<"$default"
grep -q 'tcpSocket:' <<<"$default"
assert_absent 'nodePort:' "$default"
grep -q 'kind: Ingress' <<<"$default"
grep -q 'ingressClassName: "haproxy"' <<<"$default"
grep -q 'haproxy-ingress.github.io/timeout-server: 600s' <<<"$default"
grep -q 'kind: Secret' <<<"$default"
grep -q 'url: "postgresql://test"' <<<"$default"
grep -q 'twitch-eventsub-secret: "test-eventsub-secret"' <<<"$default"
assert_absent nginx "$default"
assert_absent '^  tls:' "$default"
assert_absent 'cert-manager.io/' "$default"
assert_absent 'kind: Certificate' "$default"
assert_absent 'kind: Issuer' "$default"

custom="$(render \
  --set ingress.enabled=true \
  --set ingress.host=example.com \
  --set ingress.className=traefik \
  --set autoscaling.enabled=false \
  --set web.replicas=2 \
  --set app.url=https://example.com/)"
grep -q 'kind: Ingress' <<<"$custom"
grep -q 'ingressClassName: "traefik"' <<<"$custom"
grep -q 'host: "example.com"' <<<"$custom"
grep -q 'value: "https://example.com/api/webhooks/twitch"' <<<"$custom"
grep -q 'replicas: 2' <<<"$custom"
assert_absent 'kind: HorizontalPodAutoscaler' "$custom"

no_ingress="$(render --set ingress.enabled=false)"
assert_absent 'kind: Ingress' "$no_ingress"
assert_absent 'kind: Certificate' "$no_ingress"
assert_absent 'kind: Issuer' "$no_ingress"

if render --set ingress.enabled=true --set ingress.host= >/dev/null 2>&1; then
  echo "Ingress without a host should fail to render" >&2
  exit 1
fi

for key in betterAuthSecret databaseUrl riotApiKey twitchClientId twitchClientSecret twitchEventsubSecret; do
  if render --set-string "credentials.$key=" >/dev/null 2>&1; then
    echo "Missing credentials.$key should fail to render" >&2
    exit 1
  fi
done

updated="$(render --set-string credentials.riotApiKey=updated-key)"
original_checksum="$(grep -m1 'checksum/secrets:' <<<"$default")"
updated_checksum="$(grep -m1 'checksum/secrets:' <<<"$updated")"
if [[ "$original_checksum" == "$updated_checksum" ]]; then
  echo "Changing credentials should update the pod checksum" >&2
  exit 1
fi

echo "Helm chart tests passed"
