# Proofline

Self-hosted RAG chat over your company documents. Answers cite sources, and a reliability gate checks them before they are shown. OpenAI is the model provider. Its API key stays in the Langfuse AI Gateway. The app calls the gateway.

## Architecture

![Proofline architecture. nginx is the only public port. NeMo Guardrails checks input and output. The API searches Qdrant by role and calls OpenAI through the Langfuse gateway. Langfuse stores traces and eval scores.](docs/architecture.svg)

Port 80 is the only public port. A domain pointed at the machine is served by nginx. The React app is at `/`. The API is at `/api`. NeMo Guardrails checks the question and the answer. Langfuse keeps the trace and the eval scores.

The folder under `data/inbox` sets who may ask about a file. That list is stored on the document and copied onto each Qdrant chunk as `acl_roles`. If a search matches nothing, the answer is that it is not in the documents this person can access.

| Folder | Employee | HR | Admin |
| --- | --- | --- | --- |
| `company`, `support` | yes | yes | yes |
| `employees` | no | yes | yes |
| `hr-staff`, `admin` | no | no | yes |

The app has its own Postgres and Redis. Langfuse has a separate Postgres, Redis, ClickHouse, and MinIO. The app does not use those.

## Run

```bash
cp .env.example .env
cp infra/langfuse/.env.example infra/langfuse/.env
docker compose up -d --build
```

Open http://localhost. Fill the Langfuse secrets before the first start, including the gateway JWT described in `infra/langfuse/.env.example`. Then, in the Langfuse UI, add an OpenAI connection (`https://api.openai.com/v1`), enable `gpt-4.1-mini` and `text-embedding-3-small`, and put a gateway key in `.env` as `GATEWAY_KEY`.

| Service | Address |
| --- | --- |
| Site | `:80` |
| API | `127.0.0.1:4000` |
| App Postgres | `127.0.0.1:5434` |
| App Redis | `127.0.0.1:6380` |
| Qdrant | `127.0.0.1:6333/dashboard` |
| Langfuse | `127.0.0.1:3000` |
| AI Gateway | `127.0.0.1:3031` |

On EC2, open port 80 only. GitHub Actions (`.github/workflows/deploy.yml`) runs `docker compose up -d --build` in `~/proofline`. Secrets: `EC2_HOST`, `EC2_USER`, `EC2_SSH_KEY`.

## Repo

```
compose.yaml
data/inbox/          company, support, employees, hr-staff, admin
backend/             Express API and inbox worker
frontend/            React
infra/nginx/         public edge
infra/postgres/      app schema
infra/langfuse/      Langfuse and its stores
```

The retrieval pipeline, chunk sizes, and eval bar are in [Project Walkthrough](<Project Walkthrough.md>).
