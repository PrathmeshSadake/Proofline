FROM node:22-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY tsconfig.json ./
COPY src ./src
RUN npm run build

FROM node:22-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production
ENV HF_CACHE=/app/.cache
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
RUN node --input-type=module -e "import { pipeline, env } from '@huggingface/transformers'; env.cacheDir = '/app/.cache'; await pipeline('text-classification', process.env.RERANK_MODEL || 'Xenova/ms-marco-MiniLM-L-6-v2');"
COPY --from=build /app/dist ./dist
EXPOSE 4000
CMD ["node", "dist/index.js"]
