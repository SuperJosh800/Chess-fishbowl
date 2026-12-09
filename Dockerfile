# One image, two roles: the web server (default) and the analysis worker (deploy/compose.yml).
FROM node:24-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY scripts ./scripts
RUN npm ci
COPY . .
RUN npm run build

FROM node:24-bookworm-slim
WORKDIR /app
# Native Stockfish 19 for the server-side worker; it picks the fastest instructions the CPU supports.
ADD https://github.com/official-stockfish/Stockfish/releases/download/sf_19/stockfish-linux-x86-64-universal.tar.gz /tmp/sf.tar.gz
RUN tar xzf /tmp/sf.tar.gz -C /tmp \
  && mv /tmp/stockfish/stockfish-linux-x86-64-universal /usr/local/bin/stockfish \
  && rm -rf /tmp/sf.tar.gz /tmp/stockfish \
  && mkdir /data
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts
COPY --from=build /app/dist ./dist
COPY src/lib ./src/lib
COPY server ./server
# Port 80 matches the first nginx-based deploy, so servers on the old compose.yml keep working.
ENV DATA_DIR=/data STATIC_DIR=dist PORT=80
EXPOSE 80
CMD ["node", "server/index.ts"]
