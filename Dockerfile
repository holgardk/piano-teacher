# Piano Teacher: the server and the built web app. Node has SQLite built in, so there is nothing to compile.
FROM node:26-alpine AS build
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY tsconfig.json vite.config.ts ./
COPY shared ./shared
COPY web ./web
RUN npm run build

FROM node:26-alpine
ENV NODE_ENV=production PORT=8080 DB_PATH=/data/piano.db
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev
COPY server ./server
COPY shared ./shared
COPY content ./content
COPY LICENSE CREDITS.md ./
COPY licenses ./licenses
COPY --from=build /app/dist/web ./dist/web
RUN mkdir /data && chown node:node /data
VOLUME /data
EXPOSE 8080
USER node
CMD ["./node_modules/.bin/tsx", "server/index.ts"]
