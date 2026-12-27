# Nexternel UI. Made once by release/build-parts.sh; homes download it.
FROM --platform=$BUILDPLATFORM node:22.23.3-alpine AS builder
WORKDIR /app

# One list of package versions for everything (package-lock.json at the top): every home gets exactly
# the versions the release was tested with. "npm ci" stops if the list and package.json disagree.
COPY package.json package-lock.json ./
COPY packages/domain/package.json ./packages/domain/
COPY packages/plugin-sdk/package.json ./packages/plugin-sdk/
COPY apps/api/package.json ./apps/api/
COPY apps/ui/package.json ./apps/ui/
RUN npm ci --workspace=@nexternel/ui --no-audit --no-fund

COPY packages/domain ./packages/domain
COPY packages/plugin-sdk ./packages/plugin-sdk
COPY apps/ui ./apps/ui
RUN npm run build --workspace=@nexternel/domain && npm run build --workspace=@nexternel/plugin-sdk
ARG VITE_API_URL=
ENV VITE_API_URL=$VITE_API_URL
RUN npm run build --workspace=@nexternel/ui

FROM nginx:1.27.5-alpine AS runner
COPY apps/ui/nginx.conf /etc/nginx/conf.d/default.conf
COPY apps/ui/camera-proxy.inc /etc/nginx/conf.d/camera-proxy.inc
COPY --from=builder /app/apps/ui/dist /usr/share/nginx/html
EXPOSE 80
CMD ["nginx", "-g", "daemon off;"]
