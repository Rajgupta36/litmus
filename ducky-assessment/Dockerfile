# ─── Stage 1: Build ───────────────────────────────────────────────────────────
FROM node:22-slim AS builder

WORKDIR /app

# Install build tools required by better-sqlite3 native addon
RUN apt-get update && apt-get install -y --no-install-recommends \
    python3 \
    make \
    g++ \
    && rm -rf /var/lib/apt/lists/*

# Copy dependency manifests first (layer cache optimisation)
COPY package.json package-lock.json ./

# Install all deps (including devDependencies needed for build)
RUN npm ci

# Copy source and config
COPY tsconfig.json vitest.config.ts ./
COPY src/ ./src/

# Compile TypeScript → dist/
RUN npm run build

# ─── Stage 2: Test runner ─────────────────────────────────────────────────────
FROM node:22-slim AS test

WORKDIR /app

# Install runtime tools used by trackers
# - procps: provides `ps aux` for process tracker
# - lsof:   provides `lsof -i TCP` for network tracker
# - git:    needed by integration tests (git init for test projects)
RUN apt-get update && apt-get install -y --no-install-recommends \
    procps \
    lsof \
    git \
    python3 \
    make \
    g++ \
    && rm -rf /var/lib/apt/lists/*

# Configure git (required by git init in integration tests)
RUN git config --global user.email "ducky-test@ci.local" && \
    git config --global user.name "Ducky CI"

# Copy deps and built output from builder stage
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/dist ./dist
COPY --from=builder /app/package.json ./package.json
COPY --from=builder /app/vitest.config.ts ./vitest.config.ts

# Copy test source (not compiled — vitest uses tsx to run .ts directly)
COPY tests/ ./tests/
COPY src/ ./src/

# Ensure the ducky binary is executable
RUN chmod +x dist/index.js

CMD ["npm", "test"]

# ─── Stage 3: Runtime (production install) ────────────────────────────────────
FROM node:22-slim AS runtime

WORKDIR /app

RUN apt-get update && apt-get install -y --no-install-recommends \
    procps \
    lsof \
    git \
    python3 \
    make \
    g++ \
    && rm -rf /var/lib/apt/lists/*

COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/dist ./dist
COPY --from=builder /app/package.json ./package.json

RUN chmod +x dist/index.js && \
    npm link

ENTRYPOINT ["ducky"]
CMD ["--help"]
