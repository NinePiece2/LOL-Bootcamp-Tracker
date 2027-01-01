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
helm lint "$chart" --namespace lol-bootcamp-tracker "${credential_args[@]}" >/dev/null

render() {
  helm template test "$chart" --namespace lol-bootcamp-tracker "${credential_args[@]}" "$@"
}

assert_namespace() {
  awk -v expected="$1" '
    function check() {
      if (kind != "" && namespace != expected) {
        print "Incorrect or missing namespace for " kind > "/dev/stderr"
        exit 1
      }
    }
    /^---/ { check(); kind = ""; namespace = ""; in_metadata = 0; next }
    /^kind: / { kind = $2; next }
    /^metadata:$/ { in_metadata = 1; next }
    /^[^ #]/ { in_metadata = 0 }
    in_metadata && /^  namespace: / {
      namespace = $2
      gsub(/"/, "", namespace)
    }
    END { check() }
  ' <<<"$2"
}

assert_absent() {
  if grep -qi "$1" <<<"$2"; then
    echo "Unexpected chart output: $1" >&2
    exit 1
  fi
}

default="$(render)"
assert_namespace lol-bootcamp-tracker "$default"
custom_namespace="$(render --namespace staging --set-string namespace=staging)"
assert_namespace staging "$custom_namespace"
if render --namespace staging >/dev/null 2>&1; then
  echo "Mismatched Helm release and resource namespaces should fail" >&2
  exit 1
fi
if render --set-string namespace= >/dev/null 2>&1; then
  echo "Missing namespace should fail to render" >&2
  exit 1
fi
grep -q 'image: "ghcr.io/ninepiece2/lol-bootcamp-tracker-ui:ui-latest"' <<<"$default"
grep -q 'image: "ghcr.io/ninepiece2/lol-bootcamp-tracker-worker:worker-latest"' <<<"$default"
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
  --set-string image.webRepository=example.com/custom-ui \
  --set-string image.workerRepository=example.com/custom-worker \
  --set app.url=https://example.com/)"
grep -q 'image: "example.com/custom-ui:ui-latest"' <<<"$custom"
grep -q 'image: "example.com/custom-worker:worker-latest"' <<<"$custom"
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
