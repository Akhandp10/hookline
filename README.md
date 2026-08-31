<div align="center">

# 🪝 Hookline

### Reliable webhook delivery as a service — signed, retried, and fully observable.

Publish an event once. Hookline fans it out to every subscriber with **HMAC-signed payloads**, **exponential-backoff retries**, **SSRF protection** and a **per-attempt delivery log** — so none of your services ever has to build a retry queue again.

[![CI](https://github.com/Akhandp10/hookline/actions/workflows/ci.yml/badge.svg)](https://github.com/Akhandp10/hookline/actions/workflows/ci.yml)
![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178C6?logo=typescript&logoColor=white)
![NestJS](https://img.shields.io/badge/NestJS-11-E0234E?logo=nestjs&logoColor=white)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-Prisma-4169E1?logo=postgresql&logoColor=white)
![Redis](https://img.shields.io/badge/Redis-BullMQ-DC382D?logo=redis&logoColor=white)
![Docker](https://img.shields.io/badge/Docker-ready-2496ED?logo=docker&logoColor=white)
[![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)](LICENSE)

[Why](#-why-hookline) · [Features](#-features) · [Architecture](#-architecture) · [Quick start](#-quick-start) · [API](#-api-reference) · [Design decisions](#-design-decisions) · [Testing](#-testing)

</div>

---

## 💡 Why Hookline?

Sending a webhook looks like one `fetch()` call. Sending it **reliably** is a whole system:

| The hard part | What Hookline does |
| --- | --- |
| Subscriber is down for 10 minutes | Retries with exponential backoff + jitter (10s → 20s → 40s … capped at 1h) |
| Receiver can't tell if a request is genuine | Every payload is HMAC-SHA256 signed with a per-endpoint secret and a timestamp |
| Attacker replays an old request | Signed timestamp lets receivers reject anything older than 5 minutes |
| Client retries `POST /events` after a timeout | `Idempotency-Key` guarantees one event, even under concurrent requests |
| Someone registers `http://169.254.169.254/` | SSRF guard resolves DNS at send time and blocks private / internal ranges |
| "Did customer X get the webhook?" | Every attempt logged: status code, latency, response body; replay with one call |
| An endpoint is permanently gone | `410 Gone` automatically disables it |

## ✨ Features

**Delivery**
- 🔁 **Smart retries** — retries on network errors, timeouts, `408`, `429` and `5xx`; other `4xx` are treated as permanent. Max attempts and timeout are configurable.
- ✍️ **Signed payloads** — `Hookline-Signature: t=<unix>,v1=<hmac-sha256>` over `"<t>.<body>"`, with secret rotation per endpoint.
- 🎯 **Event filtering** — endpoints subscribe to exact types (`order.created`), prefixes (`order.*`) or everything.
- 🏢 **Tenant isolation** — an optional `tenantId` keeps each of your customers' events on their own endpoints.
- ♻️ **Idempotent publishing** — duplicate requests return the original event with `Idempotent-Replayed: true`.
- ⚡ **Concurrent worker** — BullMQ worker processes 20 deliveries in parallel with deterministic job ids.

**Security**
- 🛡️ **SSRF protection** — refuses loopback, private, link-local (cloud metadata) and CGNAT addresses; redirects are not followed.
- 🔑 **Two auth modes** — JWT for humans; SHA-256-hashed, revocable, prefix-identifiable API keys for servers.
- 🚦 **Rate limiting** — per credential (falls back to IP), with stricter limits on login and register.

**Observability & ops**
- 📊 **Delivery insights** — cursor-paginated history, status filters, manual replay, per-endpoint success rate and **p50 / p95 latency**.
- ❤️ **Health probes** — liveness at `/health`, readiness at `/health/ready` (Postgres, Redis and queue depth).
- 📘 **OpenAPI docs** at `/docs` with both auth schemes wired in.
- 🐳 **Production image** — multi-stage Docker build running as a non-root user.

## 🏗 Architecture

```mermaid
flowchart LR
    Client["Your service"] -- "POST /events<br/>(X-Api-Key)" --> API["Hookline API<br/>(NestJS)"]
    API -- "event + deliveries<br/>(one transaction)" --> PG[(PostgreSQL)]
    API -- "enqueue job per delivery" --> Q[(Redis / BullMQ)]
    Q --> W["Delivery worker"]
    W -- "signed POST" --> S1["Subscriber A"]
    W -- "signed POST" --> S2["Subscriber B"]
    W -- "attempt log, status" --> PG
    W -- "delayed retry job" --> Q
```

### Life of a delivery

```mermaid
sequenceDiagram
    participant App as Your service
    participant API as Hookline API
    participant DB as PostgreSQL
    participant Q as BullMQ
    participant W as Worker
    participant Sub as Subscriber

    App->>API: POST /events (Idempotency-Key)
    API->>DB: insert event + 1 delivery per matching endpoint
    API->>Q: enqueue deliver job(s)
    API-->>App: 201 Created
    Q->>W: deliver
    W->>W: SSRF check + sign payload
    W->>Sub: POST (Hookline-Signature)
    alt 2xx
        W->>DB: attempt log, status = SUCCEEDED
    else retryable (timeout / 429 / 5xx)
        W->>DB: attempt log, nextAttemptAt
        W->>Q: delayed job (backoff + jitter)
    else permanent failure or attempts exhausted
        W->>DB: status = FAILED (replayable)
    end
```

## 🚀 Quick start

Requirements: **Node 20+** and **Docker**.

```bash
git clone https://github.com/Akhandp10/hookline.git && cd hookline
npm install
cp .env.example .env            # set ALLOW_PRIVATE_ENDPOINTS=true to test against localhost
docker compose up -d            # Postgres on :5433, Redis on :6380
npx prisma migrate deploy
npm run start:dev               # http://localhost:3000, docs at /docs
```

Or run the whole stack in containers:

```bash
docker compose --profile app up --build
```

### Send your first webhook in 60 seconds

```bash
# 1. Create an account and an API key
TOKEN=$(curl -s localhost:3000/api/v1/auth/register -H 'content-type: application/json' \
  -d '{"email":"me@example.com","password":"a-long-password"}' | jq -r .accessToken)
KEY=$(curl -s localhost:3000/api/v1/api-keys -H "authorization: Bearer $TOKEN" \
  -H 'content-type: application/json' -d '{"name":"local"}' | jq -r .key)

# 2. Register an endpoint (the response includes its signing secret)
curl -s localhost:3000/api/v1/endpoints -H "x-api-key: $KEY" -H 'content-type: application/json' \
  -d '{"url":"http://localhost:4000/hook","eventTypes":["order.*"]}'

# 3. Start the example receiver with that secret, then publish an event
HOOKLINE_SECRET=whsec_... node examples/receiver.js
curl -s localhost:3000/api/v1/events -H "x-api-key: $KEY" -H 'content-type: application/json' \
  -H 'Idempotency-Key: order-42-created' \
  -d '{"type":"order.created","payload":{"orderId":42}}'
```

The receiver prints `received order.created (…), attempt 1`. Stop it and publish again to watch the retries in the delivery log.

### Tenant isolation (optional)

If you send webhooks on behalf of many customers, give each one a `tenantId` (1–100 characters, matched exactly):

```bash
curl -s localhost:3000/api/v1/endpoints -H "x-api-key: $KEY" -H 'content-type: application/json' \
  -d '{"url":"https://customer-a.example/hook","tenantId":"customer-a"}'

curl -s localhost:3000/api/v1/events -H "x-api-key: $KEY" -H 'content-type: application/json' \
  -d '{"type":"order.created","payload":{"orderId":42},"tenantId":"customer-a"}'
```

| Event published | Delivered to |
| --- | --- |
| with `tenantId` | only your endpoints with the same `tenantId` |
| without `tenantId` | only your endpoints without one |

An endpoint's tenant is fixed at creation. Reusing an `Idempotency-Key` with a different `tenantId` returns `409`.

`tenantId` controls where events are delivered. It is not a login: your API key can still read the endpoints and events of all your tenants, so do not give it to your customers.

### Configuration

| Variable | Default | Description |
| --- | --- | --- |
| `DELIVERY_MAX_ATTEMPTS` | `6` | Attempts before a delivery is marked `FAILED` |
| `DELIVERY_TIMEOUT_MS` | `10000` | Per-request timeout when calling subscribers |
| `ALLOW_PRIVATE_ENDPOINTS` | `false` | Dev only: allow localhost / private targets |
| `JWT_SECRET`, `JWT_EXPIRES_IN` | — / `1h` | User session tokens |
| `DATABASE_URL`, `REDIS_HOST`, `REDIS_PORT` | see `.env.example` | Infrastructure |

## 📡 API reference

All routes are under `/api/v1` and accept either `Authorization: Bearer <jwt>` or `X-Api-Key: <key>` unless noted. Full interactive docs live at **`/docs`**.

| Method | Route | Description |
| --- | --- | --- |
| POST | `/auth/register`, `/auth/login` | Get a JWT (no auth) |
| GET | `/auth/me` | Current user (JWT) |
| POST / GET / DELETE | `/api-keys`, `/api-keys/:id` | Create, list, revoke API keys (JWT only) |
| POST / GET | `/endpoints` | Create (returns secret, optional `tenantId`) / list endpoints |
| GET / PATCH / DELETE | `/endpoints/:id` | Read, update, delete an endpoint |
| POST | `/endpoints/:id/rotate-secret` | Issue a new signing secret |
| GET | `/endpoints/:id/deliveries?status=&cursor=&limit=` | Delivery history |
| GET | `/endpoints/:id/stats?hours=24` | Success rate and latency percentiles |
| POST | `/events` | Publish an event (supports `Idempotency-Key`, optional `tenantId`) |
| GET | `/events`, `/events/:id` | Events, with deliveries and attempts |
| GET | `/deliveries/:id` | Delivery with full attempt log |
| POST | `/deliveries/:id/replay` | Retry a failed delivery |

### What your subscribers receive

```http
POST /your/webhook HTTP/1.1
Content-Type: application/json
Hookline-Signature: t=1755590400,v1=5f2b…
Hookline-Event-Id: 3f0c…
Hookline-Delivery-Id: 9a1e…
Hookline-Attempt: 1

{"id":"3f0c…","type":"order.created","createdAt":"2026-08-19T08:00:00.000Z","data":{"orderId":42}}
```

### Verifying a signature (Node, zero dependencies)

```js
const [t, v1] = header.split(',').map((p) => p.split('=')[1]);
const expected = crypto.createHmac('sha256', SECRET).update(`${t}.${rawBody}`).digest();
const valid =
  Math.abs(Date.now() / 1000 - Number(t)) <= 300 &&
  crypto.timingSafeEqual(expected, Buffer.from(v1, 'hex'));
```

Always verify against the **raw** request body. See [`examples/receiver.js`](examples/receiver.js) for a complete, runnable receiver.

## 🧠 Design decisions

- **Database first, queue second.** Events and deliveries are committed before jobs are enqueued, and the worker treats Postgres as the source of truth (it skips deliveries that are no longer `PENDING`), so a duplicate or replayed job can never double-deliver a settled webhook.
- **Retries are explicit jobs, not BullMQ's built-in retry.** Each attempt gets a deterministic job id (`<deliveryId>-<n>`), which keeps `nextAttemptAt` visible in the database and makes scheduling idempotent.
- **DNS is checked at send time, on every attempt.** A hostname that looks public can resolve (or later re-resolve) to an internal address, so the worker validates the resolved IPs right before each request instead of trusting the URL.
- **No tenant is its own group, not a wildcard.** An event without a `tenantId` never reaches an endpoint that has one, so forgetting the field cannot leak one customer's data to another.
- **Secrets never leave the API after creation.** Endpoint secrets are returned only on create or rotate; API keys are stored only as hashes.

## 🧪 Testing

```bash
npm test            # unit tests: signing, backoff, SSRF guard, event matching, worker logic
npm run test:e2e    # full flow and tenant isolation against real Postgres + Redis (requires docker compose up)
npm run lint
```

**46 unit tests** plus **21 end-to-end tests** that publish real events through Postgres, Redis and a live HTTP receiver, and prove that one tenant's events never reach another. CI runs lint, a format check, the build, unit tests with coverage, migrations, and the e2e suite against Postgres and Redis service containers on every push.

## 🛠 Tech stack

**NestJS** · **TypeScript** · **PostgreSQL** + **Prisma** · **Redis** + **BullMQ** · **Jest** + **Supertest** · **Docker** · **GitHub Actions**

## 📄 License

[MIT](LICENSE)
