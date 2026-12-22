FROM node:24-alpine AS builder
WORKDIR /app

COPY package.json ./
RUN npm install --legacy-peer-deps --ignore-scripts

COPY . .
RUN npm run build
RUN node --input-type=module -e "import * as esbuild from 'esbuild'; await esbuild.build({ entryPoints: ['server.ts'], bundle: true, platform: 'node', format: 'esm', packages: 'external', outfile: 'dist-server/server.js' });"
RUN node --input-type=module -e "import fs from 'node:fs'; const p = JSON.parse(fs.readFileSync('./package.json', 'utf8')); fs.writeFileSync('/app/runner-package.json', JSON.stringify({ name: p.name, version: p.version, private: true, type: 'module', dependencies: { express: p.dependencies.express, '@google/genai': p.dependencies['@google/genai'], dotenv: p.dependencies.dotenv } }, null, 2));"

FROM node:24-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production
ENV PORT=3000

COPY --from=builder /app/runner-package.json ./package.json
RUN npm install --omit=dev --ignore-scripts && npm cache clean --force

COPY --from=builder /app/dist ./dist
COPY --from=builder /app/dist-server ./dist-server

USER node
EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 3000) + '/api/health').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["node", "dist-server/server.js"]
