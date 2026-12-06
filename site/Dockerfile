# Site « Classement padel » : serveur Node (Astro) lisant une base SQLite en lecture seule.
# Construction : docker build -t data-padel-site site/
# Lancement   : docker run -d -p 4321:4321 -v /DATA/Projets/Padel/data-padel/pipeline/data/export:/data:ro data-padel-site
FROM node:24-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts
COPY . .
RUN npm run build && npm prune --omit=dev --ignore-scripts

FROM node:24-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production HOST=0.0.0.0 PORT=4321 PADEL_DB=/data/padel.sqlite
COPY --from=build /app/package.json ./
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
USER node
EXPOSE 4321
HEALTHCHECK --interval=60s --timeout=5s CMD node -e "fetch('http://127.0.0.1:4321/robots.txt').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "dist/server/entry.mjs"]
