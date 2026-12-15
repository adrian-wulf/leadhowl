# Built from the repository root: docker compose --profile worker up -d
# Node + only Chromium's headless shell (the official Playwright image also ships Firefox and WebKit).
FROM node:22-bookworm-slim
ENV PLAYWRIGHT_BROWSERS_PATH=/ms-playwright
WORKDIR /app
COPY package.json package-lock.json ./
COPY packages/core/package.json packages/core/
COPY apps/worker/package.json apps/worker/
# The lockfile decides every version: a build fails when it is out of step with a package.json.
RUN npm ci --omit=dev -w @leadhowl/worker --include-workspace-root
# System libraries + the headless shell, in one layer; drop apt caches.
RUN npx playwright-core install --with-deps --only-shell chromium \
 && rm -rf /var/lib/apt/lists/* /root/.npm /tmp/*
COPY LICENSE ./
COPY packages/core packages/core
COPY apps/worker apps/worker
USER node
CMD ["node", "apps/worker/src/main.js"]
