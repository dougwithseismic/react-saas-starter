FROM node:24-alpine AS build
WORKDIR /workspace
RUN corepack enable
COPY . .
# The build context has no Git checkout, so skip lifecycle scripts such as the
# lefthook prepare hook. Nothing below depends on an install script.
RUN pnpm install --frozen-lockfile --ignore-scripts
RUN pnpm --filter @repo/server build
# The server renders public pages with the web app's server bundle (PRD 33).
# It bundles its dependencies, so the runtime image needs no web packages.
RUN pnpm --filter @repo/web build:ssr

# Keep this stage last: Railway builds the final stage and cannot pick a target.
# The same image runs migrations with `node apps/server/dist/migrate.mjs`, so the
# pre-deploy step needs no package manager and writes nothing to the app folder.
FROM node:24-alpine AS server
WORKDIR /workspace
ENV NODE_ENV=production
COPY --from=build --chown=node:node /workspace/node_modules ./node_modules
COPY --from=build --chown=node:node /workspace/apps/server/node_modules ./apps/server/node_modules
COPY --from=build --chown=node:node /workspace/apps/server/dist ./apps/server/dist
# Share cards draw with the Tanker file kept here (seo/og.ts).
COPY --from=build --chown=node:node /workspace/apps/server/assets ./apps/server/assets
COPY --from=build --chown=node:node /workspace/packages/db/drizzle ./packages/db/drizzle
# Admin → Docs reads the handbook's Markdown at run time.
COPY --from=build --chown=node:node /workspace/docs/handbook ./docs/handbook
# The public docs at /docs read docs/public the same way.
COPY --from=build --chown=node:node /workspace/docs/public ./docs/public
# The public changelog page reads CHANGELOG.md at run time.
COPY --from=build --chown=node:node /workspace/CHANGELOG.md ./CHANGELOG.md
COPY --from=build --chown=node:node /workspace/apps/web/dist-ssr ./apps/web/dist-ssr
# Uploads (PRD 75) go to the bucket when S3_BUCKET is set, or here when
# MEDIA_DIR names it (with a volume mounted, as compose.yaml does). With
# neither, production refuses uploads rather than lose them on redeploy.
RUN mkdir -p .data/media && chown -R node:node .data
USER node
EXPOSE 4301
CMD ["node", "apps/server/dist/index.mjs"]
