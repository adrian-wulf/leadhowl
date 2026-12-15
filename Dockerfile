FROM node:22-alpine
WORKDIR /app
COPY package.json package-lock.json ./
COPY packages/core/package.json packages/core/
COPY apps/server/package.json apps/server/
# The lockfile decides every version: a build fails when it is out of step with a package.json.
RUN npm ci --omit=dev --workspaces --include-workspace-root
COPY LICENSE ./
COPY packages/core packages/core
COPY apps/server apps/server
# Listen on every interface inside the container; which host address the port is published on
# is decided outside (LEADHOWL_BIND in docker-compose.yml).
ENV HOST=0.0.0.0
USER node
EXPOSE 8787
CMD ["node", "apps/server/src/main.js"]
