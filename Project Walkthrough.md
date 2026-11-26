# Proofline — build walkthrough

The running stack is already in the repo. This file is the RAG pipeline you add inside `backend/src`, in order. Models are OpenAI, reached through the Langfuse AI Gateway. Qdrant, chunking, hybrid retrieval, re-ranking, TFF, and the reliability gate stay as specified in the [README](README.md).

Work in this order. Each step names the file to add and how you know it is done.

## 0. Stack is up

Follow **Run** and **OpenAI in the gateway** in the README.

Done when `http://localhost/api/health` reports postgres, redis, and qdrant true, Langfuse is on `http://127.0.0.1:3000`, and `http://127.0.0.1:3031/health` returns ok.

## 1. Gateway client

Add `backend/src/llm.ts`. One OpenAI client pointed at `config.llmBaseUrl` with `config.gatewayKey`.

- `embed(texts: string[]): Promise<number[][]>` uses `config.embedModel`.
- `chat(messages, model)` and `streamChat(...)` use `config.chatModel`.
- `chatJson(...)` asks for a JSON object and parses it.

Wrap each call with the Langfuse SDK (`langfuse` npm package) so a generation shows up under the current trace. `LANGFUSE_HOST`, `LANGFUSE_PUBLIC_KEY`, and `LANGFUSE_SECRET_KEY` are already in the container environment.

Done when a one-off script embeds the sentence “hello” to a vector of length 1536 and a chat call returns text, and both appear in Langfuse.

## 2. Parse and clean

Add `backend/src/ingest/parse.ts` and `clean.ts`. The worker already queues `inbox/<filename>` on Redis list `inbox:jobs`. Consume that list.

Read PDF, DOCX, Markdown, HTML, and plain text into a title plus blocks: `{ kind: "text" | "table", text, page }`. Normalize whitespace. Reject a block under 40 characters or with almost no letters. Never drop a block without logging the reason.

Done when a PDF and a DOCX from `data/inbox` each produce blocks you can read, and a tiny file is rejected with a reason in the worker log.

## 3. Chunk and embed

Add `backend/src/ingest/chunk.ts`.

Children are about 256 tokens, split on headings. The text you embed is `heading path + newline + child`. Parents, capped at about 1,500 tokens, go to `chunk_parents`. Tables are their own chunks. Chunk ids are a short hash of `doc_id`, version, and index.

Embed with `embed()` from step 1. If more than 30% of chunks are rejected, set the document to `needs_review` and stop.

Done when a long PDF produces children with a section path, and parents exist in Postgres.

## 4. Index in Qdrant

Add `backend/src/ingest/index.ts`. Create collection `kb_chunks` if it is missing: dense vector `dense`, size 1536, cosine distance, plus a sparse vector `bm25`.

Upsert points with the payload in the README (`is_latest`, `version`, `doc_id`, `parent_id`, `section_path`, pages, `text`, `acl_roles`). Copy `acl_roles` from the `documents` row onto every chunk. On a new version, set the previous points’ `is_latest` to false. Then delete Redis cache keys and Qdrant `query_cache` points that cite that `doc_id`.

A removed inbox file deletes its points and marks the row `deleted`. The same `content_hash` does not re-embed.

Done when the Qdrant dashboard shows points after a file lands in `data/inbox`, and editing the file bumps `version` while old points are no longer latest.

## 5. Auth and rate limit

Add `backend/src/auth.ts`. Email and password, argon2id hashes, a JWT in an httpOnly cookie signed with `JWT_SECRET`. Create `ADMIN_EMAIL` on startup. `ALLOW_SIGNUP` controls registration.

Add `backend/src/ratelimit.ts` using app Redis: 20 requests per minute and 200,000 tokens per day per user.

Routes: `POST /api/auth/signup`, `POST /api/auth/login`, `POST /api/auth/logout`, `GET /api/auth/me`.

Done when a wrong password 5 times in 15 minutes is locked out, and the 21st chat request in a minute returns 429.

## 6. Retrieve, re-rank, TFF

Add `backend/src/retrieve.ts`, `rerank.ts`, and `tff.ts` using the RRF, re-rank, and TFF rules in the README. Every search filters `acl_roles` to the caller’s role from `backend/src/access.ts`. An employee asking about a salary or an HR asking about another HR person gets no chunks, then “not found”. Re-rank through `chatJson` on the gateway. Write the ledger (every candidate, kept or cut, and why) onto the Langfuse trace.

Done when a question that names an exact code finds it via BM25, a paraphrase finds it via the dense vector, an off-topic question (“capital of France”, if that is not in your documents) produces no sources, and a stopped gateway still returns an answer with `rerankerOk: false`.

## 7. Generate, gate, stream

Add `backend/src/generate.ts`, `gate.ts`, and `pipeline.ts`. `POST /api/chat` streams SSE.

The system prompt tells the model to answer only from `<source id="S1">` blocks, cite every factual sentence, and reply `NOT_FOUND` when the sources do not contain the answer. The gate checks are in the README. One revision, then a verified failure message.

Also add `POST /api/v1/chat/completions` returning a normal JSON chat completion, for evals.

Done when a cited answer streams token by token, a made-up number is retracted, and `curl -N localhost/api/chat` shows `status`, `sources`, `token`, and `final` events.

## 8. Frontend

Extend `frontend/src`. Three views: login, chat, admin.

Chat renders `[S1]` as a link to the source title and page. Status text for cache hit, not found, couldn’t verify, and handed to a human. Admin uploads a file (the API writes it into `/data/inbox`, which the worker already watches) and can delete a document.

The dev server proxies `/api` to `127.0.0.1:4000`. The Docker build talks to the API through nginx, so the browser always calls `/api/...`.

Done when you can sign in on http://localhost, ask a question, and see a citation.

## 9. Evals

Add `eval/golden.jsonl`, one JSON object per line: the question, whether it is answerable, and the facts that must appear.

Run each answerable question 3 times with the cache bypassed. All 3 must pass. Faithfulness, judged by `CHAT_MODEL` through the gateway, stays at or above 0.85. Every unanswerable question returns `not_found`.

The version test from the README (change one fact, re-ingest, ask for the old fact) must return no chunk with the old version.

Done when `eval/` prints a pass/fail line you can re-run after any change to prompts, chunk size, or the TFF thresholds.
