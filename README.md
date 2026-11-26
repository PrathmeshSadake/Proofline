# Proofline

A self-hosted RAG chat. Questions are answered from your documents, with citations, and an answer leaves the system only after the reliability gate checks it.

`docker compose up -d --build` starts the site, the API, the inbox worker, Postgres, Redis, Qdrant, and Langfuse (web, worker, and the AI Gateway).

OpenAI is the model provider. The OpenAI key is saved on an AI Gateway connection inside Langfuse. The API calls the gateway, and the gateway calls OpenAI.

## Run

```bash
cp .env.example .env
cp infra/langfuse/.env.example infra/langfuse/.env
# Fill the CHANGEME values in infra/langfuse/.env, then append the gateway JWT:
printf '%s\n' "LANGFUSE_AI_GATEWAY_JWT_PRIVATE_KEY='$(openssl ecparam -name prime256v1 -genkey -noout | awk '{printf "%s\\n", $0}')'" >> infra/langfuse/.env

mkdir -p data/inbox
docker compose up -d --build
```

Open http://localhost. Langfuse is http://127.0.0.1:3000. Qdrant’s dashboard is http://127.0.0.1:6333/dashboard. Compose pulls the Qdrant image; there is no separate install.

Drop a file into `data/inbox`. Within a couple of seconds it shows up on the site as `queued`.

### OpenAI in the gateway

1. Sign in to Langfuse with `LANGFUSE_INIT_USER_EMAIL` and `LANGFUSE_INIT_USER_PASSWORD`.
2. Organization settings → AI Gateway → add an **OpenAI** connection. Paste your OpenAI API key. Leave the base URL as `https://api.openai.com/v1`.
3. Enable `gpt-4.1-mini` and `text-embedding-3-small` on that connection (or change `CHAT_MODEL` and `EMBED_MODEL` in `.env` to the names you enabled).
4. AI Gateway → Gateway keys → create a service-account key. Put it in `.env` as `GATEWAY_KEY`.
5. `docker compose up -d api worker`

Chat and embeddings both use `LLM_BASE_URL` (`http://langfuse-ai-gateway:3031/openai/v1`) with `GATEWAY_KEY`. Traces go to `LANGFUSE_HOST`.

## Ports

| What | Where |
| --- | --- |
| Site (nginx) | `:80` on all interfaces. This is the port a domain and EC2 use. |
| API | `127.0.0.1:4000` |
| Frontend container | `127.0.0.1:8081` |
| App Postgres | `127.0.0.1:5434` |
| App Redis | `127.0.0.1:6380` |
| Qdrant | `127.0.0.1:6333` |
| Langfuse | `127.0.0.1:3000` |
| AI Gateway | `127.0.0.1:3031` |

nginx accepts any `Host`, so a DNS record pointed at the machine serves the site. On EC2, the security group should allow port 80. Langfuse stays on localhost; use an SSH tunnel when you need the UI on a remote box (`ssh -L 3000:127.0.0.1:3000`).

GitHub Actions (`.github/workflows/deploy.yml`) SSHs to the instance and runs `docker compose up -d --build` in `~/proofline`. Secrets: `EC2_HOST`, `EC2_USER`, `EC2_SSH_KEY`.

## Layout

```
compose.yaml
.env.example
data/inbox/                 # drop documents here
infra/nginx/nginx.conf      # public edge: / → web, /api/ → api
infra/postgres/init.sql     # app database
infra/langfuse/             # official Langfuse compose and its env
backend/                    # Express + TypeScript. api and worker share this image
frontend/                   # React + Vite, built into nginx
```

## Postgres and Redis

Langfuse’s Postgres and Redis stay inside `infra/langfuse`. They hold Langfuse’s schema and its queue, and that compose file owns their volumes and passwords.

The app has `app-postgres` and `app-redis` in the root compose. Init SQL and nginx config live under `infra/` because they are deploy config. The containers are declared in `compose.yaml` because that is the file that starts them. The backend only receives `DATABASE_URL` and `REDIS_URL`.

Host ports are 5434 and 6380 so they do not collide with Langfuse (5433 and 6379) or a Postgres already installed on the Mac (5432).

## What the running code does

- `nginx` is the only public port. It serves the React build and proxies `/api/` to the API, with buffering off so SSE can stream later.
- `GET /api/health` checks Postgres, Redis, and Qdrant.
- `GET /api/documents` lists rows the worker has recorded.
- The worker polls `data/inbox` every two seconds (polling works on Docker Desktop, where file events often do not). A new or changed file is hashed, stored in `documents` as `queued`, and pushed onto the Redis list `inbox:jobs`. An unchanged hash is left alone. A removed file is marked `deleted`.

Parsing, chunking, embedding, and Qdrant indexing attach to that queue. The stages below are the pipeline to build in `backend/src`.

## Pipeline

A question takes this path. Greetings and escalations return at the router. A cache hit skips retrieval. An empty evidence set returns “not found” with no model call. The gate decides whether a drafted answer is shown.

1. Auth and a Redis rate limit (20 requests/minute, 200k tokens/day per user).
2. Input check: reject prompt injection, mask PII before anything is cached or traced.
3. Router: rules, then a small model (`CHAT_MODEL` is fine here too). Greeting, out of scope, human handoff, or search.
4. Semantic cache. Exact repeats live in Redis. Similar questions live in a Qdrant collection `query_cache`. Tune the distance on real paraphrase pairs and near-misses, and keep the near-miss hit rate at zero.
5. Query refinement for follow-ups. Block rewrites that add facts the user did not say.
6. Hybrid retrieval in Qdrant, then re-rank, then TFF.
7. Generate from the surviving parent chunks. Cite `[S1]`, `[S2]`.
8. Reliability gate. One revision, then an honest “couldn’t verify”.
9. Stream SSE: `status`, `sources`, `token`, `retract`, `final`.

Ingestion is the other direction. `inbox:jobs` → parse → clean → chunk → embed through the gateway → upsert Qdrant → drop cached answers for that document.

### Chunking

Search over small child chunks, and hand the model the parent section.

- Child: about 256 tokens. Parent: about 1,500 tokens, stored in `chunk_parents`.
- Split on headings. Prefix the embedded text with the heading path (`Title > Section`).
- A table or figure is its own chunk.
- Drop chunks that are tiny or mostly non-letters, and near-duplicates. If a document loses more than 30% of its chunks, set `documents.status` to `needs_review` and do not index that version.
- Embedding model: `text-embedding-3-small` (1,536 dimensions). Re-index the whole collection if you change it.

### Qdrant

One collection, `kb_chunks`. Each point has a dense vector (`dense`, cosine, 1,536 dims) and a sparse BM25 vector (`bm25`). Payload fields worth filtering on: `category`, `content_type`, `doc_id`, `chunk_id`, `parent_id`, `version`, `is_latest`. Store `title`, `section_path`, `page_start`, `page_end`, `source_uri`, and `text` for citations.

Retrieval always filters `is_latest = true` and `acl_roles` contains the signed-in role. The inbox folder sets `acl_roles` at ingest (`backend/src/access.ts`): `company` and `support` are employee, HR, and admin; `employees` is HR and admin; `hr-staff` and `admin` are admin only. A file outside those folders is admin only. Copy `acl_roles` onto every Qdrant point. Cache keys include the role, so an employee cannot be served an answer stored for an admin. If the filter returns nothing, say it is not in the documents they can access. Do not run a second search without the filter.

Fuse the two lists in the API with Reciprocal Rank Fusion, k = 60. Give BM25 weight 1.5 when the query contains a code or id, otherwise 1. Paraphrase vectors get weight 0.5. Keep about 40 candidates.

```ts
function rrf(lists: { name: string; weight: number; ids: string[] }[]) {
  const scores = new Map<string, { score: number; foundBy: Record<string, number> }>();
  for (const list of lists) {
    list.ids.forEach((id, index) => {
      const row = scores.get(id) ?? { score: 0, foundBy: {} };
      const rank = index + 1;
      row.score += list.weight / (60 + rank);
      row.foundBy[list.name] = rank;
      scores.set(id, row);
    });
  }
  return [...scores.entries()].sort((a, b) => b[1].score - a[1].score);
}
```

### Re-rank and TFF

Re-rank the 40 candidates with a short gateway call: the standalone question plus each chunk, scored 0 to 1. Sort by that score. If the call fails, keep RRF order and set `rerankerOk = false`.

TFF then decides what the model may see.

| Stage | Rule | Default |
| --- | --- | --- |
| Threshold | Score ≥ 0.30 and ≥ half of the top score | |
| Filter | One child per parent, drop near-duplicates, at most 3 chunks per document | |
| Fit | Expand to the parent text, pack into 3,000 tokens, strongest first and second-strongest last | |

If the reranker was down, only chunks found by both BM25 and dense search pass the threshold. If nothing survives, answer “not found” and do not call the chat model. Record every candidate and why it was kept or cut, and send that ledger to Langfuse. `topScore ≥ 0.6` is strong evidence.

### Gate

The model proposes. Code decides.

- Every `[S#]` must be a source that was provided.
- A factual sentence needs a citation.
- A number in the answer must appear in the cited source.
- A small model checks that the cited text supports the claim.
- Weak evidence plus an unverifiable claim fails.

One revision with the failure list. A second failure returns the sources and says the answer could not be verified. High-risk categories (`legal`, `finance`, `hr`) are verified before any token is streamed. Everything else streams, then a `retract` event replaces the text if the gate fails.

### Evals

Keep the same bar. A golden set of questions, each run 3 times with the cache bypassed, must pass every time (pass^3). Faithfulness ≥ 0.85. Unanswerable questions return `not_found`. A version test re-ingests a changed document and asserts that retrieval returns no old `version`.

When `POST /api/v1/chat/completions` exists, DeepEval can call it the same way it calls any OpenAI-compatible server. Point the judge at the gateway as well.

## Deploy checklist

- `APP_POSTGRES_PASSWORD`, `JWT_SECRET`, and the Langfuse secrets are not the example values.
- `GATEWAY_KEY` is set. `COOKIE_SECURE=true` once the site is on HTTPS.
- `ALLOW_SIGNUP=false` once the accounts you want exist.
- Port 80 is the only public port. Put HTTPS in front with Cloudflare or Caddy when you have a domain.
