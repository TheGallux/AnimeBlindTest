FROM node:22-bookworm-slim

# ffmpeg is needed to cut the audio clips; tsx runs the TypeScript server.
RUN apt-get update \
    && apt-get install -y --no-install-recommends ffmpeg ca-certificates \
    && rm -rf /var/lib/apt/lists/* \
    && npm install -g tsx

WORKDIR /app

# Install dependencies first so this layer is cached between builds.
COPY package.json package-lock.json ./
COPY client/package.json client/
COPY server/package.json server/
RUN npm ci

# Copy the sources and build the client (served by the server in production).
COPY . .
RUN cd client && npx vite build

ENV NODE_ENV=production
ENV PORT=3001

EXPOSE 3001

# Persist the AnimeThemes cache between container restarts.
VOLUME /app/data

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s \
    CMD node -e "fetch('http://localhost:3001/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["tsx", "server/src/index.ts"]
