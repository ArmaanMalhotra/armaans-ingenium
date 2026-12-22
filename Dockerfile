# Production image: API + built web app. Data (embedded PostgreSQL, photos,
# backups) lives in /data — mount a volume there. Or set DATABASE_URL to use a
# PostgreSQL server (see docker-compose.yml).
FROM node:24-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build

FROM node:24-slim
WORKDIR /app
ENV NODE_ENV=production DATA_DIR=/data PORT=3000
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY --from=build /app/dist ./dist
COPY src ./src
VOLUME /data
EXPOSE 3000
CMD ["node", "src/server/index.ts"]
