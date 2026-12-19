# Unraid Command Center – multi-stage build
# 1) frontend (Vite)  2) backend (esbuild bundle)  3) slim runtime image

FROM node:24-alpine AS web
WORKDIR /src/web
COPY web/package.json web/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY web/ ./
RUN npm run build

FROM node:24-alpine AS server
WORKDIR /src/server
COPY server/package.json server/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY server/ ./
RUN npm run build

FROM node:24-alpine
# virsh (read-only via the ro socket), intel_gpu_top (cc-agent only), ping, tini, time zones
# igt-gpu-tools (intel_gpu_top) is only packaged in edge/testing; take just this package from there
RUN apk add --no-cache libvirt-client iputils-ping tini tzdata hwdata-pci \
 && apk add --no-cache --repository=https://dl-cdn.alpinelinux.org/alpine/edge/testing igt-gpu-tools \
 && rm -rf /var/cache/apk/*
ENV NODE_ENV=production \
    TZ=Etc/UTC \
    CC_WEB=/app/web \
    CC_DATA=/data \
    NODE_OPTIONS=--disable-warning=ExperimentalWarning
WORKDIR /app
COPY --from=server /src/server/dist/ /app/
COPY --from=web /src/web/dist/ /app/web/
LABEL org.opencontainers.image.title="Unraid Command Center" \
      org.opencontainers.image.description="Real-time monitoring and management dashboard for Unraid servers" \
      org.opencontainers.image.version="0.2.0" \
      org.opencontainers.image.licenses="MIT" \
      org.opencontainers.image.source="https://github.com/lunixxx37/unraid-command-center"
EXPOSE 8765
# Default: the main app runs as non-root. cc-agent overrides user and command in Compose.
USER 99:99
HEALTHCHECK --interval=30s --timeout=5s --start-period=40s --retries=3 \
  CMD wget -qO- http://127.0.0.1:8765/api/health >/dev/null || exit 1
ENTRYPOINT ["/sbin/tini", "--"]
CMD ["node", "/app/server.mjs"]
