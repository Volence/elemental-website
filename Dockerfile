# To use this Dockerfile, you have to set `output: 'standalone'` in your next.config.js file.
# From https://github.com/vercel/next.js/blob/canary/examples/with-docker/Dockerfile

FROM node:22.23.5-alpine AS base

# Install dependencies only when needed
FROM base AS deps
WORKDIR /app

# Resolve native packages (including Sharp) for the builder's target platform.
COPY package.json package-lock.json ./
RUN npm ci --legacy-peer-deps --no-audit --no-fund \
  && node -e "require('sharp')"

# Rebuild the source code only when needed
FROM base AS builder
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
# Copy source code (node_modules excluded via .dockerignore)
COPY . .

# No database credentials or runtime secrets are needed to build the image.
ENV NEXT_TELEMETRY_DISABLED=1
ENV NEXT_BUILD_SKIP_DB=1
ENV PAYLOAD_SECRET=build-only

# Google Analytics 4 - Public Measurement ID (embedded at build time)
# This is not a secret - it's visible in page source on any GA-enabled site
ENV NEXT_PUBLIC_GA_MEASUREMENT_ID=G-LS4RTBQY5T

RUN npm run build

# Strip stale 308 redirects from routes-manifest.json
# During next build without a DB, dynamic pages may generate redirect/notFound entries
# that get permanently baked into the manifest, causing pages to always 308 even at runtime
RUN node -e " \
  const fs = require('fs'); \
  const paths = ['.next/routes-manifest.json', '.next/standalone/.next/routes-manifest.json']; \
  for (const p of paths) { \
    if (!fs.existsSync(p)) continue; \
    const manifest = JSON.parse(fs.readFileSync(p, 'utf8')); \
    const before = (manifest.redirects || []).length; \
    manifest.redirects = (manifest.redirects || []).filter(r => { \
      if (r.statusCode !== 308) return true; \
      if (r.source.startsWith('/players/') || r.source.startsWith('/teams/')) return false; \
      return true; \
    }); \
    fs.writeFileSync(p, JSON.stringify(manifest)); \
    const removed = before - manifest.redirects.length; \
    if (removed > 0) console.log('Stripped ' + removed + ' stale 308 redirects from ' + p); \
  } \
"

# Verify standalone output was created (required for production deployment)
RUN test -f .next/standalone/server.js

FROM base AS runner
WORKDIR /app

ENV NODE_ENV=production
# Uncomment the following line in case you want to disable telemetry during runtime.
# ENV NEXT_TELEMETRY_DISABLED=1

RUN addgroup --system --gid 1001 nodejs
RUN adduser --system --uid 1001 nextjs

# Copy public folder (includes logos and other static assets)
COPY --from=builder --chown=nextjs:nodejs /app/public ./public

# Verify logos directory exists and has files
RUN ls -la /app/public/logos/ | head -10 || echo "Warning: logos directory check failed"

# Set the correct permission for prerender cache
RUN mkdir .next
RUN chown nextjs:nodejs .next

# Create upload directories for volume mounting (where Payload saves uploads)
RUN mkdir -p /app/public/media
RUN chown nextjs:nodejs /app/public/media
RUN mkdir -p /app/public/graphics-assets
RUN chown nextjs:nodejs /app/public/graphics-assets

# Automatically leverage output traces to reduce image size
# https://nextjs.org/docs/advanced-features/output-file-tracing
COPY --from=builder --chown=nextjs:nodejs /app/.next/standalone ./
COPY --from=builder --chown=nextjs:nodejs /app/.next/static ./.next/static

USER nextjs

EXPOSE 3000

ENV PORT=3000

# server.js is created by next build from the standalone output
# https://nextjs.org/docs/pages/api-reference/next-config-js/output
CMD ["sh", "-c", "HOSTNAME=0.0.0.0 exec node --max-old-space-size=512 server.js"]
