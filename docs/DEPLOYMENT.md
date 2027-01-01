# Deployment

The repository includes Dockerfiles for the web app and Go worker and a
Kubernetes Helm chart. It does not currently include a Docker Compose file.
Use PostgreSQL, Riot and Twitch credentials, and a public HTTPS origin for
Twitch EventSub. Prepare a new database as described in
[Database migration](./MIGRATION.md).

## Kubernetes

The Helm chart deploys the web app, worker, Service, autoscaler and HAProxy
Ingress. It uses fixed resource names, so install only one release per
namespace. The chart creates its application Secrets but cannot obtain
external database or API credentials. Supply these in a private Helm values
file outside the repository:

```yaml
credentials:
  betterAuthSecret: "your-unique-random-auth-secret"
  databaseUrl: "postgresql://user:password@host:5432/database"
  riotApiKey: "your-riot-api-key"
  twitchClientId: "your-twitch-client-id"
  twitchClientSecret: "your-twitch-client-secret"
  twitchEventsubSecret: "your-random-eventsub-secret"
```

The chart's `namespace` value defaults to `lol-bootcamp-tracker` and must match
the Helm release namespace passed with `--namespace`. To use another
namespace, set both to the same value. The production deployment workflow
targets `lol-bootcamp-tracker` and must be updated separately if it changes.

Replace every placeholder, protect the file, and do not commit it. Helm stores
values in release history and rendered manifests contain Secret contents:
restrict access to Helm releases and Kubernetes Secrets, protect backups,
enable encryption at rest, and avoid publishing Helm dry-run output.

The Service and Ingress use HTTP only. Install the HAProxy Ingress controller
separately; the chart does not install it or require cert-manager. An external
load balancer must terminate public HTTPS with a trusted certificate and
forward HTTP to HAProxy with the public hostname. Restrict HTTP backend access
to the load balancer and trusted networks, and configure forwarded headers and
HTTPS redirects at the trusted proxy boundary. Traffic between the load
balancer, Ingress, and Service is unencrypted.

With the controller in place, install the chart using the mutable tags
published by the main-branch build:

```bash
helm upgrade --install lol-bootcamp-tracker ./Kubernetes \
  --namespace lol-bootcamp-tracker \
  --create-namespace \
  --values /path/to/private-values.yaml \
  --set-string image.webTag=ui-latest \
  --set-string image.workerTag=worker-latest \
  --set-string image.pullPolicy=Always \
  --set-string app.url=https://your-domain.com \
  --set-string ingress.host=your-domain.com
```

Set other options from `Kubernetes/values.yaml` in a separate values file or
with Helm flags. `image.webRepository` and `image.workerRepository` default to
the separate GHCR repositories published by the build workflow:
`ghcr.io/ninepiece2/lol-bootcamp-tracker-ui` and
`ghcr.io/ninepiece2/lol-bootcamp-tracker-worker`. Ensure the cluster can pull
both images. Set `app.url` and
`ingress.host` to the same public origin and hostname. Next.js inlines
`NEXT_PUBLIC_*` variables at image build time; setting `app.url` at deployment
time does not change bundled values. Set `ingress.enabled=false` if using
another routing solution. Credential changes roll out the web and worker pods.
Run only one worker replica per Riot API key; its limiter is process-local.

The resource defaults are starting estimates for up to 50 bootcampers and
75 accounts, not measured capacity guarantees. The web app retains memory
headroom for Next.js and image processing; its CPU-based autoscaler targets
70% of the CPU request per replica. Monitor pod CPU, memory, throttling,
OOM kills, response latency and worker queue delays under real traffic, then
adjust requests, limits and autoscaling in your values file. Account count
does not determine the number of concurrent website visitors.

The worker schedules a spectator check every minute per active account, but
its Riot client spaces requests at least 1.2 seconds apart. With 75 active
accounts, spectator checks alone exceed that rate, before rank and match
requests; update delays can occur even when CPU and memory are sufficient.

### Existing installations and upgrades

Plan TLS and traffic cutover first: the Service changed from a public HTTPS
LoadBalancer to an internal HTTP ClusterIP, and the Nginx sidecar and
certificate mount were removed. Taking ownership of old unmanaged resources
requires a Helm version supporting `--take-ownership`; check that no other
release owns them before using that flag. The old `nginx-config` ConfigMap and
previously provisioned Redis resources are not removed. Rotate the previously
committed sample TLS private key if it was ever used.

The chart takes ownership of the three existing application Secrets and
replaces their contents with supplied values. Preserve existing credentials in
the private values file if they should remain unchanged. When upgrading from a
chart with the private CA, Helm removes its managed Issuers and CA Certificate;
previous certificate Secrets may remain and should be reviewed before removal.

After both images build on `main`, the deployment workflow restarts the web
deployment first; the web container applies pending migrations before readiness.
It then restarts the worker. The workflow checks both deployments use the
published `ui-latest` and `worker-latest` tags in their respective GHCR
repositories and `imagePullPolicy: Always`; it fails before restarting either
deployment otherwise. For an existing installation, ensure both images have
been published to the new repositories before upgrading the Helm release with
the new repository values, mutable tags, and pull policy shown above. Remove
any old `image.repository` override and apply the chart's readiness probe
before using the workflow. The first automatic deployment can fail its image
check until that upgrade is complete.

The workflow can also be started manually to restart the currently published
tags; it cannot select a historical commit. Do not start it while images are
being published. Mutable tags can also change what a replacement pod pulls
between deployments, including if only one image build succeeds. Use
commit-specific tags and a separate deployment process if immutable or
reproducible rollbacks are required. Keep migrations compatible with old pods
during rollout.
