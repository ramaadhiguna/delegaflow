# delegaflow

A proof of concept for a Node.js backend that serves a **5-million-row dataset through long-running streaming requests**, and for running that backend three ways: with PM2 on your machine, in a Docker container, and on a local Kubernetes cluster.

It was built as a learning project for routing, Docker and Kubernetes. It isn't meant for real deployments: the login is a hardcoded demo user, and the default token secrets are for development only.

## What it does

- **5M rows without loading them into memory.** The orders live in one NDJSON file, one JSON order per line (about 733 MB). Every request reads it as a stream in batches, so a process stays at roughly 120–140 MB of memory even while streaming the whole file.
- **Three ways to read the data:**
    - `GET /orders`: one page at a time (up to 1,000 rows), with a cursor for the next page.
    - `GET /orders/export`: the whole dataset (or a filtered part) in one long HTTP response, streamed as NDJSON. Slow clients slow the reading down instead of filling memory (backpressure).
    - WebSocket `/ws`: streams batches as messages, several streams per connection, and each can be cancelled.
- **Login with JWT.** An access token (15 min) and a refresh token (7 days). The password check (scrypt) runs in a pool of worker threads, so it never blocks the requests that are streaming data.
- **Graceful shutdown.** On SIGINT or SIGTERM the server reports itself unhealthy (`/healthz` → 503), closes WebSockets with code 1001 and finishes open requests before it exits. Restarts and rolling updates don't drop requests.

### Three ways to run it

| How                   | Processes                                 | Address                 | Keeps it running                   |
| --------------------- | ----------------------------------------- | ----------------------- | ---------------------------------- |
| PM2 (`npm run start`) | 4 Node processes on your machine          | `http://localhost:3000` | PM2                                |
| Docker Compose        | 1 container, 1 Node process               | `http://localhost:3000` | Docker (`restart: unless-stopped`) |
| Kubernetes (kind)     | 4 Pods, 1 Node process each, on 2 workers | `http://localhost:8080` | Kubernetes (Deployment + Service)  |

## Project structure

```
server.ts                 Express app, WebSocket upgrade, /healthz, graceful shutdown
serverConfig.ts           settings read from environment variables
src/auth/                 /auth/login, /auth/refresh, JWT signing and checking
src/orders/               /orders and /orders/export, NDJSON file reader
src/ws/                   WebSocket messages (orders.stream, cancel)
src/workers/              worker-thread pool (Piscina) for the password check
data/generate.ts          generates data/orders.ndjson
ecosystem.config.cjs      PM2 settings (4 instances, cluster mode)
Dockerfile                image: dependencies + generated data + app
compose.yaml              runs the image with Docker Compose
k8s/                      kind cluster and Kubernetes manifests (kustomize)
```

## Prerequisites (Linux)

Tested on Ubuntu 22.04 (WSL2 with systemd), x86_64.

| Tool                       | Tested version                         | Needed for                         |
| -------------------------- | -------------------------------------- | ---------------------------------- |
| Node.js + npm              | 26.13.1 + 11.20.0 (Node ≥ 26 required) | everything                         |
| Docker Engine              | 29.10.0                                | Docker Compose and Kubernetes      |
| Docker Compose (v2 plugin) | 5.8.0                                  | `docker compose`                   |
| kind                       | 0.33.0                                 | the local Kubernetes cluster       |
| kubectl                    | 1.37.3                                 | deploying to Kubernetes            |
| curl, openssl              | any                                    | trying the API, generating secrets |

Free ports: **3000** (Node, PM2, Docker) and **8080** (Kubernetes). Disk: about 1 GB for the 5M-row data file, plus 0.4–1.1 GB per Docker image.

### Node.js 26

Install [nvm](https://github.com/nvm-sh/nvm#installing-and-updating), then:

```bash
nvm install 26
nvm use 26
```

Node 26 runs `.ts` files directly (type stripping), so there is no build step. TypeScript is only used for type checking.

### Docker Engine

Follow [Install Docker Engine on Ubuntu](https://docs.docker.com/engine/install/ubuntu/), which includes the Compose plugin. Then allow your user to run Docker without sudo, and log out and back in:

```bash
sudo usermod -aG docker $USER
```

On WSL, enable systemd so Docker starts together with WSL: put `[boot]` and `systemd=true` in `/etc/wsl.conf`, then run `wsl --shutdown` from Windows.

### kind and kubectl

Both are single binaries. Download them, check them against their published checksums, and install them into `~/.local/bin`, which needs to be on your `PATH`:

```bash
KVER=v1.37.3; KIND=v0.33.0
curl -fsSLo kubectl "https://dl.k8s.io/release/${KVER}/bin/linux/amd64/kubectl"
curl -fsSLo kubectl.sha256 "https://dl.k8s.io/release/${KVER}/bin/linux/amd64/kubectl.sha256"
echo "$(cat kubectl.sha256)  kubectl" | sha256sum --check
curl -fsSLo kind "https://github.com/kubernetes-sigs/kind/releases/download/${KIND}/kind-linux-amd64"
curl -fsSLo kind.sha256sum "https://github.com/kubernetes-sigs/kind/releases/download/${KIND}/kind-linux-amd64.sha256sum"
echo "$(awk '{print $1}' kind.sha256sum)  kind" | sha256sum --check
mkdir -p ~/.local/bin && install -m 0755 kubectl kind ~/.local/bin/
```

A multi-node kind cluster needs more inotify instances than Linux's default of 128 ([kind known issues](https://kind.sigs.k8s.io/docs/user/known-issues/)). Raise the limit now and on every boot:

```bash
echo "fs.inotify.max_user_instances = 512" | sudo tee /etc/sysctl.d/99-kind-inotify.conf
sudo sysctl -w fs.inotify.max_user_instances=512
```

## Dependencies

Installed by `npm install`:

| Package                       | Used for                                       |
| ----------------------------- | ---------------------------------------------- |
| `express` 5                   | HTTP routing                                   |
| `ws`                          | WebSocket server                               |
| `jsonwebtoken`                | signing and checking access and refresh tokens |
| `piscina`                     | worker-thread pool for the password check      |
| `pm2`                         | running 4 processes locally (`npm run start`)  |
| dev: `typescript`, `@types/*` | type checking (`npx tsc --noEmit`)             |
| dev: `prettier`               | formatting                                     |

## Setup

```bash
git clone <this-repo-url> delegaflow
cd delegaflow
npm install
```

### Generate the data

The server reads `data/orders.ndjson`, which is git-ignored, so generate it first. The server won't start without it.

```bash
node data/generate.ts            # 5,000,000 orders, about 733 MB, about 6 s
node data/generate.ts 1000000    # any other count, e.g. 1,000,000 (about 146 MB)
```

Each line is one order:

```text
{"id":1,"customer":"customer-19262","product":"monitor","quantity":5,"amount":945,"status":"shipped","createdAt":"2025-01-01T00:00:06.000Z"}
```

`status` is one of `paid`, `pending`, `shipped` or `cancelled`.

The Docker image doesn't use this file. It generates its own copy while it builds (see [Docker](#3-docker-compose)).

### Environment variables

All are optional. The defaults below are used when a variable isn't set.

| Variable                | Default                   | Meaning                                         |
| ----------------------- | ------------------------- | ----------------------------------------------- |
| `PORT`                  | `3000`                    | HTTP and WebSocket port                         |
| `AUTH_WORKER_POOL_SIZE` | `2`                       | password-check worker threads per process       |
| `ACCESS_TOKEN_SECRET`   | `dev-only-access-secret`  | secret for signing access tokens; set your own  |
| `REFRESH_TOKEN_SECRET`  | `dev-only-refresh-secret` | secret for signing refresh tokens; set your own |
| `ACCESS_TOKEN_TTL`      | `900`                     | access token lifetime, in seconds               |
| `REFRESH_TOKEN_TTL`     | `604800`                  | refresh token lifetime, in seconds              |
| `PM2_INSTANCES`         | `4`                       | processes started by PM2 (PM2 only)             |

## Run it

The first three options all use port 3000, so run one at a time.

### 1. Node, for development

```bash
npm run dev                      # node --watch server.ts: restarts when a file changes
```

### 2. PM2: 4 processes

```bash
npm run start                    # start 4 instances in cluster mode
npm run status                   # list them
npm run logs                     # follow their logs
npm run reload                   # restart them one at a time, without downtime
npm run stop                     # stop and remove them
```

`PM2_INSTANCES=2 npm run start` starts a different number of instances.

### 3. Docker Compose

```bash
docker compose up --build        # build the image and start; Ctrl+C stops
docker compose up -d             # start in the background
docker compose logs -f           # follow the logs
docker compose ps                # status, including the health check
docker compose down              # stop and remove the container
```

The image generates **1,000,000 rows** by default to keep it small (about 440 MB). For the full 5M rows (an image of about 1.1 GB):

```bash
ORDER_COUNT=5000000 docker compose up --build
```

Token secrets come from a `.env` file next to `compose.yaml` (git-ignored) or from your shell. Without them, Compose uses development values:

```bash
printf 'ACCESS_TOKEN_SECRET=%s\nREFRESH_TOKEN_SECRET=%s\n' $(openssl rand -hex 32) $(openssl rand -hex 32) > .env
```

Without Compose:

```bash
docker build -t delegaflow:2.0.0 .                 # add --build-arg ORDER_COUNT=5000000 for 5M rows
docker run --rm -p 3000:3000 --stop-timeout 20 --env-file .env delegaflow:2.0.0
```

`--stop-timeout 20` gives open requests time to finish on `docker stop`. Leave out `--env-file .env` to use the development secrets.

### 4. Kubernetes (kind)

kind runs a real Kubernetes cluster inside Docker: every node is a Docker container. `k8s/kind-cluster.yaml` creates 1 control-plane node and 2 workers, and forwards `127.0.0.1:8080` on your machine to the app's Service (NodePort 30080).

**One-time setup:**

```bash
kind create cluster --config k8s/kind-cluster.yaml     # about a minute
kubectl get nodes

# token secrets for the cluster; k8s/.env is git-ignored
printf 'ACCESS_TOKEN_SECRET=%s\nREFRESH_TOKEN_SECRET=%s\n' $(openssl rand -hex 32) $(openssl rand -hex 32) > k8s/.env
```

**Build, load and deploy:**

```bash
docker build -t delegaflow:2.0.0 .                     # add --build-arg ORDER_COUNT=5000000 for 5M rows
kind load docker-image delegaflow:2.0.0 --name delegaflow
kubectl apply -k k8s/
kubectl -n delegaflow rollout status deployment/delegaflow
curl http://127.0.0.1:8080/healthz                     # ok
```

The cluster has no registry to pull from, so `kind load` copies the image into every node.

`kubectl apply -k k8s/` uses kustomize to create the following in the namespace `delegaflow`:

| Object                        | From                  | What it does                                                                                    |
| ----------------------------- | --------------------- | ----------------------------------------------------------------------------------------------- |
| ConfigMap `delegaflow-config` | `k8s/config.env`      | settings that aren't secret, as environment variables                                           |
| Secret `delegaflow-secrets`   | `k8s/.env`            | the token secrets, as environment variables                                                     |
| Deployment `delegaflow`       | `k8s/deployment.yaml` | 4 Pods spread over both workers, health checks on `/healthz`, rolling updates one Pod at a time |
| Service `delegaflow`          | `k8s/service.yaml`    | spreads connections over the ready Pods; NodePort 30080 → `localhost:8080`                      |

The ConfigMap and Secret names get a hash of their content (e.g. `delegaflow-config-f95m2584cg`). Changing a value and applying again therefore rolls out new Pods automatically.

**Day to day:**

| Task                              | Command                                                                                                                                                              |
| --------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| See the Pods and their nodes      | `kubectl -n delegaflow get pods -o wide`                                                                                                                             |
| Follow the logs of all Pods       | `kubectl -n delegaflow logs -l app.kubernetes.io/name=delegaflow --prefix -f`                                                                                        |
| Deploy a code change              | `docker build -t delegaflow:2.0.0 .`<br>`kind load docker-image delegaflow:2.0.0 --name delegaflow`<br>`kubectl -n delegaflow rollout restart deployment/delegaflow` |
| Deploy a change in `k8s/`         | `kubectl apply -k k8s/`                                                                                                                                              |
| See what apply would change       | `kubectl diff -k k8s/`                                                                                                                                               |
| Scale (until the next apply)      | `kubectl -n delegaflow scale deployment/delegaflow --replicas=6`                                                                                                     |
| Roll back to the previous version | `kubectl -n delegaflow rollout undo deployment/delegaflow`                                                                                                           |
| Remove the app (keep the cluster) | `kubectl delete -k k8s/`                                                                                                                                             |
| Pause / resume the cluster        | `docker stop delegaflow-control-plane delegaflow-worker delegaflow-worker2`<br>`docker start delegaflow-control-plane delegaflow-worker delegaflow-worker2`          |
| Delete the cluster                | `kind delete cluster --name delegaflow`                                                                                                                              |

A code change needs `rollout restart` because the image tag stays `2.0.0`, so the Deployment itself didn't change. Alternatively, build a new tag (e.g. `2.0.1`), put it in `k8s/deployment.yaml` and `kubectl apply -k k8s/`.

The cluster nodes are Docker containers, so they stop when Docker stops (for example on `wsl --shutdown`) and start again with Docker. Nodes you stopped yourself with `docker stop` stay stopped until `docker start`.

## Try the API

Use `B=http://localhost:3000` for Node, PM2 or Docker, and `B=http://localhost:8080` for Kubernetes.

```bash
B=http://localhost:3000

# log in (demo user: rama / rama) and keep the access token
TOKEN=$(curl -s -X POST $B/auth/login -H 'Content-Type: application/json' \
  -d '{"username":"rama","password":"rama"}' | node -pe 'JSON.parse(require("fs").readFileSync(0)).accessToken')

# one page, then the next page with the returned nextCursor
curl -H "Authorization: Bearer $TOKEN" "$B/orders?limit=3"
curl -H "Authorization: Bearer $TOKEN" "$B/orders?limit=3&cursor=<nextCursor>"

# the whole dataset as NDJSON (5M rows = about 733 MB), or a filtered part
curl -H "Authorization: Bearer $TOKEN" $B/orders/export -o export.ndjson
curl -H "Authorization: Bearer $TOKEN" "$B/orders/export?status=paid&limit=10000"

# which process or Pod answered
curl -si $B/healthz | grep X-Served-By
```

### HTTP endpoints

| Endpoint             | Auth          | Description                                                                                                                                                    |
| -------------------- | ------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST /auth/login`   | –             | Body `{"username": "...", "password": "..."}`. Returns `{tokenType, accessToken, refreshToken, expiresIn}`; 401 for wrong credentials, 400 for a missing field |
| `POST /auth/refresh` | refresh token | Header `x-refresh-token: <refreshToken>`. Returns a new token pair                                                                                             |
| `GET /orders`        | access token  | Query `limit` (1–1000, default 100), `status`, `cursor`. Returns `{rows, nextCursor}`; `nextCursor` is `null` at the end                                       |
| `GET /orders/export` | access token  | Query `limit` (default: everything), `status`, `cursor`. Streams `application/x-ndjson`                                                                        |
| `GET /healthz`       | –             | `200 ok`, or `503` while shutting down                                                                                                                         |

Protected routes need the header `Authorization: Bearer <accessToken>`, and return 401 without a valid one. The cursor is a position in the data file: pass back the `nextCursor` you received.

### WebSocket

Connect to `/ws?token=<accessToken>`. A missing or invalid token is rejected with HTTP 401 during the handshake.

```bash
npx wscat -c "ws://localhost:3000/ws?token=$TOKEN"
```

Every message is JSON with a `type`, a string `id` (your name for the stream) and an optional `payload`:

```text
{"type":"orders.stream","id":"a","payload":{"limit":5000,"batchSize":1000,"status":"paid"}}
{"type":"cancel","id":"a"}
```

`orders.stream` accepts `limit` (default: everything), `batchSize` (1–1000, default 100), `status` and `cursor`; all are optional. The server answers with any number of `{"type":"batch","id":"a","payload":{"rows":[...],"nextCursor":...}}`, then `{"type":"completed","id":"a","payload":{"sent":5000,"duration":120}}`. After a `cancel` the final message is `aborted` instead. Problems come back as `{"type":"error","payload":{"message":"..."}}`, with the `id` when the message had one. Messages are limited to 64 KB.

## Troubleshooting

| Problem                                                       | Fix                                                                                                 |
| ------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| `Missing data/orders.ndjson` at startup                       | `node data/generate.ts`                                                                             |
| Port 3000 already in use                                      | stop the other way of running it: `npm run stop` (PM2) or `docker compose down`                     |
| `kind load` fails with `container ... is not running`         | the cluster is paused: `docker start delegaflow-control-plane delegaflow-worker delegaflow-worker2` |
| Kubernetes still runs the old code                            | same image tag: `kubectl -n delegaflow rollout restart deployment/delegaflow` after `kind load`     |
| `kubectl apply -k k8s/` fails because `k8s/.env` is missing   | create it (see [Kubernetes](#4-kubernetes-kind))                                                    |
| `kubectl apply` reports the Secret as `configured` every time | harmless, only the message; `kubectl diff -k k8s/` shows real changes                               |
| `wscat`: `Cannot find module 'https-proxy-agent'`             | Ubuntu's `node-ws` package doesn't work with nvm's Node; use `npx wscat`                            |

## License

[Apache-2.0](LICENSE)
