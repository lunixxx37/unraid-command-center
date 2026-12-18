# Development

## Repository layout

```
server/        backend (Node.js 24, TypeScript, Fastify) and the cc-agent entry point (server/src/agent)
web/           frontend (React 19, TypeScript, Vite, Tailwind CSS 4, ECharts)
docs/          documentation, design system (docs/design)
unraid/        Unraid Docker templates
scripts/       helper scripts (build on Unraid, repository checks)
Dockerfile     multi-stage image build
docker-compose.yml, .env.example
```

## Prerequisites

- Node.js 24 (22.13+ works for development; production uses 24)
- npm 10+
- An Unraid server to run the backend against (the collectors read Unraid's host paths)

## Backend

```bash
cd server
npm ci
npm run typecheck
npm test          # parser and classifier tests (Vitest)
npm run build     # esbuild → dist/server.mjs and dist/agent.mjs
```

The backend only makes sense on an Unraid host (or inside the container with the host paths mounted). The usual workflow is to build the image and run it on your server, then develop the frontend against it.

## Frontend

```bash
cd web
npm ci
CC_DEV_TARGET=http://<your-server-ip>:8765 npm run dev   # http://localhost:5173
npm run typecheck
npm run build
```

The Vite dev server proxies `/api` and the WebSocket to `CC_DEV_TARGET`. Sign in on `localhost:5173` with your normal account; the session cookie is set for `localhost`.

## Checks

```bash
node scripts/check.mjs     # i18n coverage, no hex colours in components, no German outside dictionaries
```

CI runs type checks, tests, builds, the repository checks and a Docker build for every pull request.

## Design system

The UI follows [design/design-system.md](design/design-system.md). The essentials:

- Use the components from `web/src/components/ui` (`Panel`, `Pill`, `Value`, `TimeSeries`, `DataTable`, `Drawer`, `ConfirmDialog`, …) and `web/src/components/domain`.
- **No hex colours and no Tailwind default colours** in components. Use token utilities (`bg-surface-1`, `text-fg-2`, `border-line-1`, `text-ok-fg`, …) or `var(--cc-…)`.
- **Sizes in rem** (wall screens scale the root font size). Pixel values only for 1–3 px lines.
- Numbers, units and dates only through `web/src/lib/format.ts`.
- **Never show invented values.** Missing data is `–`; unavailable sources use `<Unavailable>` / `<NaValue>` with a reason; errors use `<ErrorState>`; loading uses `<Skeleton>`.
- Every status colour comes with an icon or a word.
- Live data: `useTopic()` / `useStream()` from `web/src/lib/live.ts`; history: `useHistory()` from `web/src/lib/series.ts`.

## Translations

English is the source language. Wrap every user-facing string:

```tsx
import { t, tn } from '@/i18n';

t('Container stopped');
t('{name} restarted in {s} s', { name, s });
tn(count, '{n} warning', '{n} warnings');
```

German translations live in `web/src/i18n/de/<area>.ts` (key = English text). A missing entry falls back to English. Server-generated texts use `L(en, de)` from `server/src/i18n.ts`. Details: [i18n.md](i18n.md).

**Adding a language:** create `web/src/i18n/<code>/` with the same files, register it in `web/src/i18n/index.ts` (`LOCALES`, `DICTS`) and extend `L()` on the server. Pull requests are welcome.

## Adding a data source

1. Write a collector in `server/src/collectors/` (or extend one). Register the source with `sources.define(id, () => L('Label', 'Label'), group, intervalMs)` and report `ok`, `unavailable(reason)` or `error(reason, detail)`.
2. Publish live data with `hub.publish(topic, payload)` and record history with `record(seriesKey, value)`.
3. Add a REST endpoint in `server/src/api/routes.ts` if the page needs an initial snapshot.
4. Add the types to `web/src/shell/types.ts` and build the UI with the existing components.
5. Document it in [features.md](features.md) and, if it needs a mount, in [unraid-setup.md](unraid-setup.md) and `docker-compose.yml`.

## Releasing

1. Update `CHANGELOG.md` (move items from *Unreleased* to the new version).
2. Bump `version` in `server/package.json`, `web/package.json` and `server/src/config.ts`.
3. Tag: `git tag v0.2.0 && git push origin v0.2.0`. The release workflow builds and pushes the image and creates a GitHub release from the changelog section. Versions below 1.0.0 are published as pre-releases.
