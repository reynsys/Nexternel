# Nexternel API — build from repo root

FROM node:22.23.3-alpine AS builder

WORKDIR /app

# One list of package versions for everything (package-lock.json at the top): every home gets exactly
# the versions the release was tested with. "npm ci" stops if the list and package.json disagree.
COPY package.json package-lock.json ./
COPY packages/domain/package.json ./packages/domain/
COPY packages/plugin-sdk/package.json ./packages/plugin-sdk/
COPY apps/api/package.json ./apps/api/
COPY apps/ui/package.json ./apps/ui/
RUN npm ci --workspace=@nexternel/api --no-audit --no-fund

COPY packages/domain ./packages/domain
COPY packages/plugin-sdk ./packages/plugin-sdk
COPY apps/api ./apps/api
RUN npm run build --workspace=@nexternel/domain && npm run build --workspace=@nexternel/plugin-sdk
RUN npm run build --workspace=@nexternel/api
# Packages only this part needs in another version live here; the folder must exist for the copy below.
RUN mkdir -p apps/api/node_modules

FROM node:22.23.3-alpine AS runner

COPY --from=influxdb:2.7.12-alpine /usr/local/bin/influx /usr/local/bin/influx
# mosquitto_passwd from Alpine's package, with the libraries it needs (copying the bare binary
# from eclipse-mosquitto broke once that image started linking libcjson).
RUN apk add --no-cache mosquitto
COPY --from=docker:27.5.1-cli /usr/local/bin/docker /usr/local/bin/docker

WORKDIR /app

ENV NODE_ENV=production
ENV PORT=4000
ENV HOST=0.0.0.0

COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/packages/domain ./packages/domain
COPY --from=builder /app/packages/plugin-sdk ./packages/plugin-sdk
COPY --from=builder /app/apps/api/package.json ./apps/api/package.json
COPY --from=builder /app/apps/api/node_modules ./apps/api/node_modules
COPY --from=builder /app/apps/api/dist ./apps/api/dist

WORKDIR /app/apps/api

EXPOSE 4000

CMD ["node", "dist/index.js"]
