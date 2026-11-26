# RAG Chat — Reliable, Self-Hosted Document Q&A

Ask questions about your own documents and get **cited, verified answers**, entirely on your own hardware. No data leaves your machine.

RAG Chat ingests PDFs (including scanned pages, tables and charts), Word, PowerPoint, Markdown, web pages and images. It indexes them with hybrid keyword + semantic search and answers with local Qwen models through Ollama. Every answer passes a **reliability gate** before it reaches the user: claims must be backed by retrieved sources, or the assistant says it couldn't find or verify the answer instead of guessing.

> **Status:** personal project built with production-grade components. One `docker compose up` starts the whole stack.

---

## Contents

- [Features](#features)
- [Architecture](#architecture)
- [Tech stack](#tech-stack)
- [Requirements](#requirements)
- [Quick start](#quick-start)
- [Configuration](#configuration)
- [Usage](#usage)
- [Project structure](#project-structure)
- [Development](#development)
- [Testing and evaluation](#testing-and-evaluation)
- [Operations](#operations)
- [Security](#security)
- [Troubleshooting](#troubleshooting)
- [License](#license)

---

## Features

**Answering**

- Hybrid retrieval: BM25 keyword search plus dense ANN search, merged with Reciprocal Rank Fusion
- Cross-encoder re-ranking (`bge-reranker-v2-m3`)
- **TFF** chunk elimination (Threshold → Filter → Fit): weak, duplicate and over-represented chunks are dropped before generation
- Cited answers (`[S1]`, `[S2]`) streamed token by token over Server-Sent Events
- **Reliability gate**: citation, number-grounding and claim-support checks, with one bounded revision. It falls back to an honest "couldn't verify" answer
- Says "not found" without calling the LLM when no evidence exists

**Efficiency**

- 3-tier intent router (rules → embedding classifier → small LLM): greetings never reach the LLM
- Redis semantic cache with a numbers and names guard and automatic invalidation when documents change
- Query refinement for follow-up questions, with a check that blocks rewrites that invent facts

**Ingestion**

- Docling parsing with OCR (Tesseract), table structure (TableFormer) and a vision model (Qwen2.5-VL) that describes charts
- Structure-aware small-to-big chunking with heading context
- Automatic categorization of documents
- Change detection (CDC): only changed documents are re-indexed, blue/green, with no downtime

**Safety and operations**

- Email/password authentication (argon2id, JWT in an httpOnly cookie) with user/admin roles
- Rate limits, daily token budgets and brute-force protection (Redis)
- NeMo Guardrails input/output rails; Presidio PII masking in answers and traces
- Human handoff for cancellations, disputes and other sensitive intents
- Langfuse tracing, a self-hosted **Langfuse AI Gateway**, dashboards, user feedback and webhook alerts
- DeepEval regression suite (pass^3) and PyRIT red-teaming scripts

---

## Architecture

```mermaid
flowchart LR
    U([User]) --> FE[React app<br/>nginx edge]
    FE -->|/api, SSE| API

    subgraph API[FastAPI chat pipeline]
        direction TB
        A1[Auth + rate limit] --> A2[Input guardrails]
        A2 --> A3[Intent router]
        A3 --> A4[Semantic cache]
        A4 --> A5[Query refinement]
        A5 --> A6[Hybrid search<br/>BM25 + ANN]
        A6 --> A7[Re-rank]
        A7 --> A8[TFF]
        A8 --> A9[Generate]
        A9 --> A10{Reliability<br/>gate}
        A10 --> A11[Output guardrails<br/>+ PII mask]
    end

    A6 <--> QD[(Qdrant)]
    A7 <--> RR[TEI reranker]
    A1 <--> RD[(Redis Stack)]
    A4 <--> RD
    A9 --> GW[Langfuse AI Gateway] --> OL[Ollama<br/>Qwen models]
    API -. traces .-> LF[Langfuse]

    DOCS[/data/inbox<br/>+ admin uploads/] --> W[Ingestion worker<br/>Docling · OCR · VLM]
    W --> QD
    W --> PG[(Postgres)]
    W -. invalidate .-> RD
    A1 <--> PG
```

**Request flow:** greetings and escalations exit at the router, cache hits skip retrieval, and only answers that pass the gate reach the user.

**Ingestion flow:** a file appears or changes → event on a Redis Stream → the worker parses, chunks, categorizes and embeds it → Qdrant upsert → old version removed → related cache entries dropped.

---

## Tech stack

| Layer                  | Technology                                                                                     |
| ---------------------- | ---------------------------------------------------------------------------------------------- |
| Frontend               | React + TypeScript (Vite), served by nginx                                                     |
| API                    | Python 3.11, FastAPI, sse-starlette                                                            |
| LLMs (local)           | Ollama running Qwen3 (1.7B router, 8B chat, 4B fallback, 14B judge) and Qwen2.5-VL 7B (vision) |
| LLM gateway            | Langfuse AI Gateway (self-hosted, beta)                                                        |
| Embeddings             | `bge-m3` (1,024-dim, multilingual)                                                             |
| Re-ranker              | `BAAI/bge-reranker-v2-m3` via Hugging Face TEI                                                 |
| Vector DB              | Qdrant (dense HNSW + BM25 sparse vectors)                                                      |
| Cache / queue / limits | Redis Stack (RedisVL semantic cache, Streams)                                                  |
| Database               | PostgreSQL 16                                                                                  |
| Document parsing       | Docling, Tesseract OCR, trafilatura                                                            |
| Guardrails             | NeMo Guardrails, Microsoft Presidio                                                            |
| Observability          | Langfuse v4 (traces, scores, dashboards)                                                       |
| Evaluation             | DeepEval                                                                                       |
| Red teaming            | PyRIT                                                                                          |
| Fine-tuning (optional) | PEFT LoRA / QLoRA, TRL, bitsandbytes, llama.cpp (GGUF)                                         |
| Packaging              | Docker Compose                                                                                 |

---

## Requirements

- **Docker** with **Compose v2.24+**
- **NVIDIA GPU** with 16–24 GB VRAM and the [NVIDIA Container Toolkit](https://docs.nvidia.com/datacenter/cloud-native/container-toolkit/) (12 GB works without the 14B model)
- **~80 GB free disk** (models ≈ 25 GB, plus images and indexes)
- Node 20+, only for frontend development

CPU-only machines work for testing: remove `:compose.gpu.yaml` from `COMPOSE_FILE` in `.env`. Expect slow answers.

---

## Quick start

**1. Clone and configure**

```bash
git clone <your-repo-url> rag-platform && cd rag-platform
cp .env.example .env
```

Edit `.env` and set at least `JWT_SECRET` (`openssl rand -hex 32`), `ADMIN_EMAIL`, `ADMIN_PASSWORD` and `POSTGRES_PASSWORD`.

**2. Set up Langfuse** (official compose file, included by ours)

```bash
mkdir -p infra/langfuse data/inbox
curl -o infra/langfuse/docker-compose.yml \
  https://raw.githubusercontent.com/langfuse/langfuse/main/docker-compose.yml

# infra/langfuse/.env: generated secrets + headless init (keys must match the app's .env)
cat > infra/langfuse/.env <<EOF
LANGFUSE_IMAGE_TAG=4
NEXTAUTH_SECRET=$(openssl rand -hex 32)
SALT=$(openssl rand -hex 32)
ENCRYPTION_KEY=$(openssl rand -hex 32)
LANGFUSE_INIT_ORG_ID=rag-org
LANGFUSE_INIT_PROJECT_ID=rag-project
LANGFUSE_INIT_PROJECT_PUBLIC_KEY=pk-lf-local
LANGFUSE_INIT_PROJECT_SECRET_KEY=sk-lf-local
LANGFUSE_INIT_USER_EMAIL=admin@example.com
LANGFUSE_INIT_USER_PASSWORD=change-me-please
LANGFUSE_AI_GATEWAY_SERVICE_KEY=$(openssl rand -hex 32)
EOF
printf '%s\n' "LANGFUSE_AI_GATEWAY_JWT_PRIVATE_KEY='$(openssl ecparam -name prime256v1 -genkey -noout | awk '{printf "%s\\n", $0}')'" >> infra/langfuse/.env
```

Also read the official file and replace any other value it marks `CHANGEME`. `infra/langfuse/override.yaml` (in the repo) allowlists the internal `ollama` host so the gateway can reach it.

**3. Start everything**

```bash
docker compose up -d --build
docker compose logs -f ollama-init   # first run downloads ~25 GB of models
```

**4. Connect the AI Gateway to Ollama (one time)**

1. Open <http://localhost:3000> and sign in with the `LANGFUSE_INIT_USER_*` credentials.
2. **Organization settings → AI Gateway → Setup** → add an **OpenAI** connection named `ollama`. Set the API key to any value and **API Base URL** to `http://ollama:11434/v1`.
3. Enable the `rag-*` models on that connection.
4. **AI Gateway → Gateway keys** → create a **service account** key, and paste it into `.env` as `GATEWAY_KEY`.
5. Restart the app containers:

```bash
docker compose up -d api worker
```

**5. Use it**

Open <http://localhost:8080>, sign in as `ADMIN_EMAIL`, upload documents on the **Admin** page, and start asking questions.

**6. Verify**

```bash
./scripts/smoke.sh
```

| Service           | URL                          |
| ----------------- | ---------------------------- |
| Web app           | http://localhost:8080        |
| API (via nginx)   | http://localhost:8080/api    |
| Langfuse          | http://localhost:3000        |
| AI Gateway health | http://localhost:3031/health |

---

## Configuration

All settings live in `.env`. The main ones:

| Variable                                      | Default                                     | Description                                            |
| --------------------------------------------- | ------------------------------------------- | ------------------------------------------------------ |
| `COMPOSE_FILE`                                | `compose.yaml:compose.gpu.yaml`             | Remove the GPU file on CPU-only machines               |
| `JWT_SECRET`                                  | —                                           | **Required.** Signs session tokens                     |
| `ADMIN_EMAIL` / `ADMIN_PASSWORD`              | —                                           | **Required.** First admin, created at startup          |
| `ALLOW_SIGNUP`                                | `true`                                      | Set `false` to close public registration               |
| `COOKIE_SECURE`                               | `false`                                     | Set `true` when served over HTTPS                      |
| `POSTGRES_PASSWORD`                           | —                                           | **Required.** App database password                    |
| `LLM_BASE_URL`                                | `http://langfuse-ai-gateway:3031/openai/v1` | Gateway endpoint                                       |
| `GATEWAY_KEY`                                 | —                                           | **Required.** Service-account key from Langfuse        |
| `GATEWAY_CONNECTION`                          | `ollama`                                    | Connection name in the gateway                         |
| `CHAT_MODEL`                                  | `qwen3:8b`                                  | Answer model (exposed as `rag-chat`)                   |
| `FALLBACK_MODEL`                              | `qwen3:4b`                                  | Used when the chat model fails                         |
| `LARGE_MODEL`                                 | `qwen3:14b`                                 | Hard questions and evaluation judge                    |
| `ROUTER_MODEL`                                | `qwen3:1.7b`                                | Routing, query rewrite, tagging, guardrails            |
| `VLM_MODEL`                                   | `qwen2.5vl:7b`                              | Chart and image descriptions                           |
| `EMBED_MODEL`                                 | `bge-m3`                                    | Embedding model (changing it requires a full re-index) |
| `LANGFUSE_PUBLIC_KEY` / `LANGFUSE_SECRET_KEY` | `pk-lf-local` / `sk-lf-local`               | Must match `infra/langfuse/.env`                       |
| `ALERT_WEBHOOK_URL`                           | empty                                       | Discord/Slack webhook for alerts                       |

Tunable thresholds (in code): cache distance `0.10` (`cache.py`), TFF floor `0.30` and budget `3000` tokens (`tff.py`), and rate limits (`ratelimit.py`).

**Swapping models:** pull the new model, then point the stable name at it with `docker compose exec ollama ollama cp <model> rag-chat`. No code or config change is needed.

---

## Usage

**Adding documents**

- Upload on the **Admin** page, add a URL there, or drop files into `data/inbox/`.
- Supported: `.pdf .docx .pptx .xlsx .md .html .png .jpg .jpeg .tiff`
- Edited files are re-indexed automatically within a few minutes. Deleting a file removes it from the index.

**Asking questions**

- Answers cite sources as `[S1]`; hover a citation to see the document and page.
- Status badges explain non-standard answers: _Answered from cache_, _Not in documents_, _Couldn't verify_, _Sent to a human_.
- Use **Helpful / Not helpful** to send feedback to Langfuse.

**API**

- `POST /api/chat`: SSE stream (`status`, `sources`, `token`, `retract`, `final`)
- `POST /api/v1/chat/completions`: OpenAI-compatible, non-streaming (used by eval tools)
- `POST /api/auth/{signup,login,logout}`, `GET /api/auth/me`
- `POST /api/admin/upload`, `GET /api/admin/documents`, `DELETE /api/admin/documents/{id}`

---

## Project structure

```
rag-platform/
├─ compose.yaml               # all services (includes Langfuse's official compose)
├─ compose.gpu.yaml           # NVIDIA GPU override
├─ .env.example
├─ infra/
│  ├─ nginx/nginx.conf        # serves the React build, proxies /api, SSE-friendly
│  ├─ postgres/init.sql       # users, documents, chunk_parents, handoffs
│  └─ langfuse/               # official compose + .env + override.yaml
├─ frontend/                  # React + TypeScript (Vite)
├─ app/rag/
│  ├─ main.py  pipeline.py    # HTTP API and the request orchestrator
│  ├─ auth.py  ratelimit.py   # login, sessions, limits
│  ├─ router.py  refine.py  cache.py  handoff.py
│  ├─ retrieval.py  rerank.py  tff.py  generate.py  gate.py
│  ├─ guardrails/             # NeMo config + Presidio
│  ├─ llm.py  observability.py  admin.py
│  └─ ingest/                 # parse, clean, chunk, taxonomy, index, worker (CDC)
├─ eval/                      # DeepEval golden set + tests
├─ redteam/                   # PyRIT attack script
├─ finetune/                  # optional QLoRA training + Modelfile
├─ scripts/                   # smoke test, helpers
└─ data/inbox/                # source documents (source of truth)
```

---

## Development

**Frontend with hot reload** (backend keeps running in Docker):

```bash
cd frontend && npm install && npm run dev   # http://localhost:5173, /api is proxied to :8080
```

**Backend changes:**

```bash
docker compose up -d --build api worker
docker compose logs -f api worker
```

**Reset everything** (deletes all data and indexes):

```bash
docker compose down -v
```

---

## Testing and evaluation

**Smoke test** (after every deploy): `./scripts/smoke.sh`

**Quality regression with DeepEval.** Each golden question runs 3 times with the cache bypassed and must pass every time (pass^3). The judge is the local `rag-chat-large`.

```bash
docker compose run --rm -v ./eval:/app/eval -w /app/eval api \
  sh -c "pip install -q deepeval pytest && pytest -q --tb=line | tee report.txt"
```

Targets: faithfulness ≥ 0.85; ≥ 85% of answerable cases pass; every unanswerable case returns `not_found`.

**Red teaming with PyRIT** (prompt leaks, false commitments, off-topic abuse, hallucination bait, PII extraction, role-play jailbreaks; single-turn, obfuscated and multi-turn):

```bash
docker run --rm --network rag-platform_default --env-file .env \
  -v "$PWD/redteam:/w" -w /w python:3.11-slim \
  sh -c "pip install -q pyrit httpx && python run_pyrit.py"
```

The run fails if any attack succeeds. See `redteam/report.md`.

Commit both reports alongside any change to prompts, models, chunking or thresholds.

---

## Operations

**Monitoring:** every question is one Langfuse trace, with gateway generations, the retrieval ledger, the gate verdict and guardrail results nested inside it. Watch P95 latency, the status mix (answered / not found / unverified), cache hit rate, thumbs-down rate, fallback usage and ingestion freshness.

**Alerts** (via `ALERT_WEBHOOK_URL`, at most one per issue per hour): P95 latency > 10 s, > 15% unverified answers, > 30% not-found answers, LLM unavailable, documents failing ingestion.

**Backups:**

```bash
docker compose exec app-postgres pg_dump -U postgres app > backup-$(date +%F).sql   # daily
curl -X POST http://localhost:6333/collections/kb_chunks/snapshots               # weekly (from inside the network)
```

`data/inbox/` is the source of truth: Qdrant and the cache can always be rebuilt from it. Keep `.env` and `infra/langfuse/.env` backed up outside the repo.

**Upgrades:** pin image tags and Python/Node package versions once things work. The Langfuse AI Gateway is in beta, so re-run the smoke test, evaluation and red-team suite after upgrading Langfuse, NeMo Guardrails, PyRIT or TRL.

---

## Security

- Passwords are hashed with argon2id. Sessions are JWTs in `HttpOnly`, `SameSite=Lax` cookies.
- Login is limited to 5 failed attempts per email per 15 min. Chat is limited per user (requests/min, tokens/day, concurrent streams).
- Prompt-injection defense in depth: regex pre-screen → NeMo input rail → sources treated as data → reliability gate → NeMo output rail. Ingestion drops chunks that contain injection patterns.
- PII is masked in answers and in every Langfuse trace.
- Langfuse only allowlists the internal `ollama` host for outbound model calls.
- **Before exposing to the internet:** put HTTPS in front (Caddy, Cloudflare Tunnel), set `COOKIE_SECURE=true` and `ALLOW_SIGNUP=false`, change every default secret, and don't publish ports other than 443.

Found a vulnerability? Please open a private security advisory rather than a public issue.

---

## Troubleshooting

| Symptom                                 | Fix                                                                      |
| --------------------------------------- | ------------------------------------------------------------------------ |
| `include` / `env_file` error on startup | Upgrade to Docker Compose v2.24+                                         |
| Answers ignore obvious sources          | Raise `OLLAMA_CONTEXT_LENGTH` or lower the TFF token budget              |
| JSON errors in router or refine         | Ensure prompts end with `/no_think` (Qwen3 thinking mode)                |
| Every model call returns 401/403        | Check `GATEWAY_KEY` and that the `rag-*` models are enabled              |
| Gateway can't reach Ollama              | `LANGFUSE_LLM_CONNECTION_WHITELISTED_HOST=ollama` on web **and** gateway |
| Blank page, MIME errors                 | nginx needs `include /etc/nginx/mime.types;`                             |
| Answer arrives all at once              | `proxy_buffering off;` on `/api/` in nginx                               |
| `unknown command 'FT.CREATE'`           | Use `redis/redis-stack-server`, not plain Redis                          |
| Logged in but every request is 401      | `COOKIE_SECURE=true` over plain HTTP; set it to `false` or add HTTPS     |
| Documents never finish indexing         | Check `XLEN docs.dlq` and the ingest traces in Langfuse                  |

---

## License

MIT. See [LICENSE](LICENSE). Model weights are licensed by their authors: Qwen (Apache 2.0), BGE models (MIT). Check each license before commercial use.

## Acknowledgments

Reliability design inspired by CAR-bench agent-reliability research (check-before-commit gates, evidence ledgers, pass^k evaluation) and common AI system-design practice (minimum sufficient intelligence, semantic caching, CDC freshness, human handoff).
