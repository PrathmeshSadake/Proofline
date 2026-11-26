# Proofline — build walkthrough

The running stack is already in the repo. This file is the RAG pipeline you add inside `backend/src`, in order. Models are OpenAI, reached through the Langfuse AI Gateway. Who can retrieve a folder is in the README and in `backend/src/access.ts`.

## Pipeline numbers

- Children are about 256 tokens. Parents are about 1,500 tokens, stored in `chunk_parents`. Embed `heading path + child`. Tables are their own chunks. Embeddings are `text-embedding-3-small`, 1,536 dimensions.
- Hybrid search fuses dense and BM25 with Reciprocal Rank Fusion, k = 60. BM25 weight is 1.5 when the query has a code or id, otherwise 1. Paraphrases weigh 0.5. Keep about 40 candidates. Every search also filters `is_latest` and `acl_roles`.
- Re-rank those 40 through the gateway, scores 0 to 1. If that call fails, keep fusion order and set `rerankerOk = false`.
- TFF: drop scores under 0.30 and under half the top score, one child per parent, at most 3 chunks per document, then pack parent text into 3,000 tokens. `topScore ≥ 0.6` is strong evidence. If nothing survives, say not found and do not call the chat model.
- The gate checks that every `[S#]` exists, factual sentences are cited, numbers appear in the cited source, and a model agrees the source supports the claim. One revision, then an honest failure.
- NeMo Guardrails checks the question before retrieval and the answer after the gate. It masks PII. It does not choose which documents a role can see.
- Evals run in Langfuse. Each golden question passes 3 times with the cache off. Faithfulness stays at or above 0.85. Unanswerable questions return `not_found`.

Work in this order. Each step names the file to add and how you know it is done.

## 0. Stack is up

Follow **Run** in the README.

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

Upsert points with `is_latest`, `version`, `doc_id`, `parent_id`, `section_path`, pages, `text`, and `acl_roles`. Copy `acl_roles` from the `documents` row onto every chunk. On a new version, set the previous points’ `is_latest` to false. Then delete Redis cache keys and Qdrant `query_cache` points that cite that `doc_id`.

A removed inbox file deletes its points and marks the row `deleted`. The same `content_hash` does not re-embed.

Done when the Qdrant dashboard shows points after a file lands in `data/inbox`, and editing the file bumps `version` while old points are no longer latest.

## 5. Auth and rate limit

Add `backend/src/auth.ts`. Email and password, argon2id hashes, a JWT in an httpOnly cookie signed with `JWT_SECRET`. Create `ADMIN_EMAIL` on startup. `ALLOW_SIGNUP` controls registration.

Add `backend/src/ratelimit.ts` using app Redis: 20 requests per minute and 200,000 tokens per day per user.

Routes: `POST /api/auth/signup`, `POST /api/auth/login`, `POST /api/auth/logout`, `GET /api/auth/me`.

Done when a wrong password 5 times in 15 minutes is locked out, and the 21st chat request in a minute returns 429.

## 6. Retrieve, re-rank, TFF

Add `backend/src/retrieve.ts`, `rerank.ts`, and `tff.ts` using the rules under Pipeline numbers. Every search filters `acl_roles` to the caller’s role from `backend/src/access.ts`. An employee asking about a salary or an HR asking about another HR person gets no chunks, then “not found”. Re-rank through `chatJson` on the gateway. Write the ledger (every candidate, kept or cut, and why) onto the Langfuse trace.

Done when a question that names an exact code finds it via BM25, a paraphrase finds it via the dense vector, an off-topic question (“capital of France”, if that is not in your documents) produces no sources, and a stopped gateway still returns an answer with `rerankerOk: false`.

## 7. Generate, gate, stream

Add `backend/src/generate.ts`, `gate.ts`, and `pipeline.ts`. `POST /api/chat` streams SSE.

The system prompt tells the model to answer only from `<source id="S1">` blocks, cite every factual sentence, and reply `NOT_FOUND` when the sources do not contain the answer. The gate checks are under Pipeline numbers. One revision, then a verified failure message.

Also add `POST /api/v1/chat/completions` returning a normal JSON chat completion, for evals.

Done when a cited answer streams token by token, a made-up number is retracted, and `curl -N localhost/api/chat` shows `status`, `sources`, `token`, and `final` events.

## 8. NeMo Guardrails

Add a Python service in `guardrails/` and a `guardrails` container on the Docker network. Publish nothing. The API calls `http://guardrails:8000`.

NeMo runs an input rail before retrieval and an output rail after the reliability gate. `config.yml` sends NeMo's own model calls to `LLM_BASE_URL` with `GATEWAY_KEY`, so they show up on the same Langfuse trace. `rails.co` has two flows.

The input rail blocks jailbreaks and attempts to override the system prompt, and masks PII before the question is cached or traced. The output rail masks PII and blocks an answer that repeats the system prompt. A block is an SSE `final` with status `blocked`, and retrieval does not run. Document access stays the Qdrant `acl_roles` filter.

Done when a jailbreak returns `blocked` with no Qdrant search, an employee asking for a salary is still stopped by the role filter, and a phone number in an answer is masked.

## 9. Frontend

Extend `frontend/src`. Three views: login, chat, admin.

Chat renders `[S1]` as a link to the source title and page. Status text for cache hit, not found, couldn’t verify, and handed to a human. Admin uploads a file (the API writes it into `/data/inbox`, which the worker already watches) and can delete a document.

The dev server proxies `/api` to `127.0.0.1:4000`. The Docker build talks to the API through nginx, so the browser always calls `/api/...`.

Done when you can sign in on http://localhost, ask a question, and see a citation.

## 10. Observability and evals in Langfuse

One trace per question, named `rag_pipeline`. Spans, in order: input rail, retrieve, rerank, tff, generate, gate, output rail. Put the retrieval ledger on the retrieve span.

Scores on that trace: `status` (categorical), `faithfulness` (0 to 1), and `guardrail` (1 or 0).

Add `eval/golden.jsonl`, one JSON object per line: the question, whether it is answerable, and the facts that must appear. Load it as a Langfuse dataset. Each item runs 3 times with the cache bypassed. The run passes only when every answerable item passes all 3 runs, faithfulness is at least 0.85, and every unanswerable item is `not_found`. Read the scores in the Langfuse UI at `http://127.0.0.1:3000`.

A version test changes one fact, re-ingests the file, asks for the old fact, and expects no chunk with the old `version`.

Done when one chat shows all seven spans, and a dataset run fails after you break the citation prompt.
