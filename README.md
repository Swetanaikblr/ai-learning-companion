# AI Learning Companion

A personal AI tutor that explains concepts, answers questions grounded in your own study material and tracks your progress.

This repository holds the **application foundation**: project structure, UI kit, responsive shell, landing page and pre-configured integrations. Business modules (tutor chat, document ingestion, quizzes, progress tracking) are built on top of it.

## Tech stack

| Layer | Technology | Version |
| --- | --- | --- |
| Framework | Next.js (App Router) + React | 16.4 / 19.3 |
| Language | TypeScript (strict) | 5.x |
| Styling | Tailwind CSS | 4.3 |
| Auth & database | Supabase (`@supabase/ssr`, `@supabase/supabase-js`) | 0.12 / 2.119 |
| Vector search | PostgreSQL + pgvector (HNSW, cosine) | via Supabase |
| LLM | Claude API (`@anthropic-ai/sdk`), default model `claude-opus-5-5` | 1.14 |
| Embeddings | Voyage AI (`voyageai`), default `voyage-4`, 1024 dimensions | 0.6 |
| Validation | Zod | 4.x |
| Hosting | Vercel | |

## Quick start

```bash
npm install
cp .env.example .env.local   # add keys when you have them; the app starts without them
npm run dev                  # http://localhost:3000
npm run check                # lint + type-check + tests
```

## Getting started

### Prerequisites

- Node.js 20.9 or later (22 LTS recommended, see `.nvmrc`)
- npm 10 or later
- Accounts / API keys for Supabase, Anthropic and Voyage AI (optional for a first run, see below)

### 1. Install dependencies

```bash
npm install
```

Always install on the machine you run on. Don't copy `node_modules` between computers (for example Windows to macOS): native binaries and executable permissions differ, and commands fail with `Permission denied`. If that happens: `rm -rf node_modules && npm ci`.

### 2. Configure environment variables

```bash
cp .env.example .env.local
```

On Windows PowerShell: `Copy-Item .env.example .env.local`

Fill in `.env.local`:

| Variable | Where to find it | Exposed to browser? |
| --- | --- | --- |
| `NEXT_PUBLIC_SITE_URL` | `http://localhost:3000` locally, your domain in production | yes |
| `NEXT_PUBLIC_SUPABASE_URL` | Supabase -> Project Settings -> API | yes |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Supabase -> Project Settings -> API Keys (publishable key, or legacy `anon` key) | yes |
| `SUPABASE_SECRET_KEY` | Supabase -> API Keys (secret key, or legacy `service_role`). **Bypasses RLS.** | **no** |
| `ANTHROPIC_API_KEY` | console.anthropic.com -> API Keys | **no** |
| `ANTHROPIC_MODEL` | Optional, default `claude-opus-5-5` | **no** |
| `VOYAGE_API_KEY` | dashboard.voyageai.com -> API Keys | **no** |
| `VOYAGE_EMBEDDING_MODEL` / `VOYAGE_EMBEDDING_DIMENSIONS` | Optional, defaults `voyage-4` / `1024` | **no** |
| `CHILD_SESSION_SECRET` | 32+ random characters (signs Kids-mode sessions). See `.env.example` | **no** |

The app **starts without any keys**: pages render, and each integration only validates its own keys when first used, failing with a message that names the missing variable.

### 3. Set up the database (Supabase)

The schema is in `supabase/migrations/` (ordered migration files). It covers families, parent and child roles, child profiles and preferences, timetables and activity tracking, CBSE curriculum (grades 6-10), documents with pgvector embeddings, conversations, study progress, quizzes, subjective tests, notifications, health reminders and media metadata. Row Level Security is on for every table. **See [docs/database.md](docs/database.md) for the relationships, access rules and full migration guide.**

Local (needs Docker Desktop running):

```bash
npm run db:start     # start the local Supabase stack
npm run db:reset     # apply migrations + fictional seed data
```

Hosted project:

```bash
npx supabase login
npx supabase link --project-ref <your-project-ref>
npm run db:push      # apply migrations (seed data is never pushed)
npm run db:types     # regenerate src/types/database.ts
```

Then add `academic` under **Project Settings -> Data API -> Exposed schemas**.

No Docker? `npm run db:test` checks every migration and access rule in an in-memory Postgres.

### 4. Run the app

```bash
npm run dev
```

Open http://localhost:3000. Useful routes:

- `/` - landing page
- `/signup`, `/login` - parent registration and login
- `/dashboard`, `/children/new`, `/children/[id]`, `/settings` - parent area (sign-in required)
- `/kids` - Kids mode: children pick their avatar and enter a PIN (see [docs/parent-and-child-access.md](docs/parent-and-child-access.md))
- `/admin/content` - CBSE content repository for platform admins: upload, processing status and logs, versions, retrieval test (see [docs/content-repository.md](docs/content-repository.md))
- `/api/health` - JSON health check showing which integrations are configured (never shows secret values)

## Scripts

| Command | Purpose |
| --- | --- |
| `npm run dev` | Start the dev server on port 3000 |
| `npm run build` | Production build |
| `npm run start` | Serve the production build |
| `npm run lint` | ESLint (Next.js core-web-vitals + TypeScript rules) |
| `npm run typecheck` | Generate route types (`next typegen`), then TypeScript check without emitting |
| `npm run test` | All tests: database / RLS tests and content-ingestion tests |
| `npm run test:content` | Content pipeline tests (extraction, OCR routing, chunking, grade isolation, versions, duplicates) |
| `npm run admin:grant -- <email>` | Make an existing user a platform admin (`--revoke` to remove) |
| `npm run content:samples` | Build the sample upload files into `content/samples/dist` |
| `npm run content:ingest` | Ingest the sample content (or `-- --manifest <file>`) into the linked Supabase project |
| `npm run check` | Everything CI checks before building: lint + typecheck + test |
| `npm run db:start` / `db:reset` | Start the local Supabase stack / rebuild it from migrations + seed |
| `npm run db:push` | Apply Supabase migrations to the linked project |
| `npm run db:new <name>` | Create a new timestamped migration file |
| `npm run db:test` | Apply migrations + seed to an in-memory Postgres and run the RLS test suite |
| `npm run db:types` | Regenerate TypeScript types from the linked project |
| `npm run db:types:local` | Regenerate TypeScript types from the migration files (no Docker needed) |

## Project structure

```
src/
  app/
    (marketing)/          Public pages: landing page, site header/footer layout
    (app)/                Application pages inside the responsive AppShell
      dashboard/ learn/ settings/
    api/health/           Health-check route handler
    layout.tsx            Root layout, fonts, metadata
    globals.css           Tailwind v4 theme tokens (light/dark, brand palette)
  components/
    ui/                   Reusable primitives: Button, Card, Input, Badge, Container, Spinner, EmptyState
    layout/               AppShell, SidebarNav, SiteHeader, SiteFooter, PageHeader, Logo
  config/                 Site metadata and navigation
  lib/
    env/                  Zod-validated env: client.ts (public) and server.ts (secrets, server-only)
    supabase/             client.ts (browser), server.ts (RSC/actions/routes), admin.ts (secret key), proxy.ts (session refresh)
    ai/anthropic.ts       Claude client + generateText() helper
    embeddings/voyage.ts  Voyage embed() helper + pgvector formatting
    utils/                cn() class-name helper
  features/
    family/               getFamilyContext(), createFamily(), createChildLogin() (server only)
    content/              CBSE content repository: ingestion pipeline, retrieval, admin actions and screens
    academic/             Curriculum queries against the `academic` schema
  types/database.ts       Generated Supabase database types
  proxy.ts                Next.js 16 Proxy (formerly middleware): refreshes the Supabase session
supabase/
  migrations/             Version-controlled SQL migrations (schemas, tables, RLS, storage)
  seed.sql                Fictional test data for the local stack only
  config.jsonc            Supabase CLI / local stack configuration
scripts/db/               Migration tests and type generator (PGlite, no Docker)
scripts/content/          Content pipeline tests, sample builder and bulk ingestion CLI
content/samples/          Original sample content for grades 6-10 (not textbook text)
docs/database.md          Database architecture, relationships, access rules, migration guide
docs/content-repository.md  Content ingestion pipeline, grade isolation, versioning, admin guide
.github/workflows/ci.yml  Lint, typecheck, database tests and build on every push and PR
```

**Adding a business module:** create its route under `src/app/(app)/<module>/`, put module-specific components and server logic in `src/features/<module>/`, and add it to `src/config/navigation.ts`.

## Security notes

- Secrets are read only in modules that import `server-only` (`src/lib/env/server.ts`, the Supabase admin client, the Claude and Voyage clients). Importing them from a Client Component fails the build.
- Only `NEXT_PUBLIC_*` variables reach the browser. Never prefix a secret with `NEXT_PUBLIC_`.
- `.env*` files are git-ignored, except `.env.example`.
- Every table has Row Level Security enabled, and a parent can only reach their own family's data. The server and browser Supabase clients act as the signed-in user. Use `createAdminClient()` only in trusted server code. Access rules are covered by `npm run db:test`.
- `generateText()` enables Claude's server-side refusal fallback (`fallbacks: "default"`). Always check `stopReason`; `"refusal"` means no model in the chain answered.

## Deployment

### GitHub

```bash
git add .
git commit -m "Initial application foundation"
git branch -M main
git remote add origin https://github.com/<you>/ai-learning-companion.git
git push -u origin main
```

CI (`.github/workflows/ci.yml`) runs `npm run check` (lint, typecheck, tests) and `npm run build`. It needs no secrets.

### Vercel

1. Import the GitHub repository at vercel.com/new. The Next.js preset is detected automatically; no `vercel.json` is required.
2. Under **Settings -> Environment Variables**, add every variable from `.env.example` (set `NEXT_PUBLIC_SITE_URL` to your production URL).
3. Deploy, then check `https://<your-domain>/api/health`.
4. In Supabase -> Authentication -> URL Configuration, add your Vercel domain to the Site URL and redirect URLs once auth is built.
