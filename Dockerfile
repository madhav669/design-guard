FROM node:22-slim

WORKDIR /app

COPY package.json package-lock.json tsconfig.base.json ./
COPY packages ./packages
COPY apps ./apps

RUN npm ci && npm run build

ENTRYPOINT ["node", "packages/cli/dist/bin.js", "mcp"]
