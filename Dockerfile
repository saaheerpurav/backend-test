# ============================================
# Stage 1: Dependencies
# ============================================
FROM node:20-alpine AS dependencies

WORKDIR /app

# Copy package files
COPY package*.json ./

# Install ALL dependencies (including dev for testing in CI)
RUN npm ci && npm cache clean --force

# ============================================
# Stage 2: Builder (for testing/validation)
# ============================================
FROM node:20-alpine AS builder

WORKDIR /app

# Copy dependencies from previous stage
COPY --from=dependencies /app/node_modules ./node_modules

# Copy application code
COPY . .

# Run linting and tests (optional - can be commented out for faster builds)
# RUN npm run lint
# RUN npm run test:ci

# ============================================
# Stage 3: Production
# ============================================
FROM node:20-alpine AS production

# Build arguments for metadata
ARG BUILD_DATE
ARG VCS_REF
ARG VERSION=1.0.0

# Add labels for metadata
LABEL org.opencontainers.image.created="${BUILD_DATE}" \
      org.opencontainers.image.revision="${VCS_REF}" \
      org.opencontainers.image.version="${VERSION}" \
      org.opencontainers.image.title="MentorEDGE Backend" \
      org.opencontainers.image.description="Backend API for MentorEDGE platform" \
      org.opencontainers.image.vendor="MentorEDGE Team"

WORKDIR /app

# Install dumb-init and wget for health checks
RUN apk add --no-cache dumb-init wget

# Create non-root user for security
RUN addgroup -g 1001 -S nodejs && \
    adduser -S mentoredge -u 1001 -G nodejs

# Copy package files
COPY package*.json ./

# Install ONLY production dependencies
RUN npm ci --only=production && npm cache clean --force

# Copy application code from builder
COPY --from=builder --chown=mentoredge:nodejs /app .

# Remove sensitive and development files. NOTE: .env* files are not included
# in the production image; environment variables must be provided at runtime
# via docker-compose or container orchestration as documented in DOCKER_README.md.
RUN rm -rf \
    .env* \
    tests \
    test-*.js \
    check-*.js \
    debug-*.js \
    diagnose-*.js \
    fix-*.js \
    validate-*.js \
    *.md \
    .git \
    .gitignore \
    Dockerfile \
    docker-compose.yml

# Change ownership
RUN chown -R mentoredge:nodejs /app

# Switch to non-root user
USER mentoredge

# Expose port
EXPOSE 5000

# Add health check
HEALTHCHECK --interval=30s --timeout=10s --start-period=40s --retries=3 \
  CMD wget --no-verbose --tries=1 --spider http://localhost:5000/health || exit 1

# Environment variables (can be overridden at runtime)
ENV NODE_ENV=production \
    PORT=5000 \
    APP_BUILD_SHA=${VCS_REF} \
    APP_BUILD_TIME=${BUILD_DATE}

# Use dumb-init for proper signal handling
ENTRYPOINT ["dumb-init", "--"]

# Start application
CMD ["node", "server.js"]
