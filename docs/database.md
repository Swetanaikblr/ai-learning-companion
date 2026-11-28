# Database architecture

PostgreSQL on Supabase, with pgvector for semantic search. Everything is defined in version-controlled migrations in [`supabase/migrations/`](../supabase/migrations).

## Design principles

1. **Two separate data domains.**
   - `academic` schema: the shared CBSE content repository (grades, subjects, chapters, topics, curated documents and their embeddings). It holds no family data. Signed-in users can read it, and only trusted server code can write to it.
   - `public` schema: family data. Every row belongs to exactly one family, either directly through `family_id` or through `child_id`, which leads to one family.
2. **Family isolation is enforced by the database.** Row Level Security (RLS) is on for every table. A parent can only reach rows of families where they are a `parent` in `family_members`. This holds no matter what the frontend sends.
3. **Roles come from data users cannot edit.** Rights come from `family_members.role`. `profiles.account_type` is read from Supabase `app_metadata`, which only the server can set.
4. **Children cannot grade themselves.** Answer keys and model answers live in tables children cannot read. Database triggers compute quiz scores and protect marks.
5. **Secrets stay on the server.** The browser uses only the publishable key, so every request runs as the signed-in user under RLS. The secret key, which bypasses RLS, is used only in `server-only` modules.

## Schemas

| Schema | Purpose | Exposed via API? |
| --- | --- | --- |
| `academic` | Shared CBSE curriculum and content | Yes, read-only (`supabase/config.jsonc` -> `api.schemas`) |
| `public` | Family data | Yes, with RLS on every table |
| `private` | Security helper functions used by RLS policies | **No** |
| `extensions` | `vector`, `pgcrypto` | No |
| `storage` | File buckets `family-files` and `academic-content` | Through Storage API |

## Entity relationships

```mermaid
erDiagram
  AUTH_USERS ||--|| PROFILES : "has"
  AUTH_USERS ||--o{ FAMILY_MEMBERS : "belongs via"
  FAMILIES ||--o{ FAMILY_MEMBERS : "has (parent/child role)"
  FAMILIES ||--o{ CHILD_PROFILES : "has"
  AUTH_USERS |o--o| CHILD_PROFILES : "optional child login"
  CHILD_PROFILES ||--|| CHILD_PREFERENCES : "has"
  CHILD_PROFILES ||--o{ CHILD_INTERESTS : "has"

  CHILD_PROFILES ||--o{ TIMETABLE_ENTRIES : "plan"
  CHILD_PROFILES ||--o{ ACTIVITY_LOGS : "actual"
  TIMETABLE_ENTRIES |o--o{ ACTIVITY_LOGS : "fulfils"
  CHILD_PROFILES ||--o{ HEALTH_REMINDERS : "has"
  HEALTH_REMINDERS ||--o{ HEALTH_REMINDER_EVENTS : "fires"

  CHILD_PROFILES ||--o{ STUDY_SESSIONS : "studies"
  CHILD_PROFILES ||--o{ TOPIC_PROGRESS : "tracks"
  CHILD_PROFILES ||--o{ CONVERSATIONS : "chats"
  STUDY_SESSIONS |o--o{ CONVERSATIONS : "during"
  CONVERSATIONS ||--o{ CONVERSATION_MESSAGES : "contains"

  CHILD_PROFILES ||--o{ QUIZZES : "assigned"
  QUIZZES ||--o{ QUIZ_QUESTIONS : "has"
  QUIZ_QUESTIONS ||--|| QUIZ_ANSWER_KEYS : "hidden key"
  QUIZZES ||--o{ QUIZ_ATTEMPTS : "attempted"
  QUIZ_ATTEMPTS ||--o{ QUIZ_ATTEMPT_ANSWERS : "answers"

  CHILD_PROFILES ||--o{ SUBJECTIVE_TESTS : "assigned"
  SUBJECTIVE_TESTS ||--o{ SUBJECTIVE_QUESTIONS : "has"
  SUBJECTIVE_QUESTIONS ||--|| SUBJECTIVE_ANSWER_KEYS : "hidden rubric"
  SUBJECTIVE_TESTS ||--o| SUBJECTIVE_SUBMISSIONS : "submitted"
  SUBJECTIVE_SUBMISSIONS ||--o{ SUBJECTIVE_ANSWERS : "answers"
  MEDIA_ASSETS |o--o{ SUBJECTIVE_ANSWERS : "attachment"

  FAMILIES ||--o{ FAMILY_DOCUMENTS : "uploads"
  FAMILY_DOCUMENTS ||--o{ FAMILY_DOCUMENT_CHUNKS : "embedded as"
  FAMILIES ||--o{ MEDIA_ASSETS : "drawings/videos"
  FAMILIES ||--o{ NOTIFICATIONS : "for parents"

  GRADES ||--o{ SUBJECTS : "academic"
  SUBJECTS ||--o{ CHAPTERS : "academic"
  CHAPTERS ||--o{ TOPICS : "academic"
  CONTENT_DOCUMENTS ||--o{ CONTENT_CHUNKS : "academic, embedded"
  TOPICS ||--o{ TOPIC_PROGRESS : "referenced by"
```

Family tables also point at `academic.subjects`, `chapters` and `topics` with `on delete set null`, so curriculum changes never delete family history. The academic schema never points back at family data.

### Table reference

| # | Requirement | Tables (schema) | Notes |
| --- | --- | --- | --- |
| 1 | Parent accounts | `profiles`, `families`, `family_members` | Sign-up creates a `profiles` row by trigger. A parent calls `create_family()` to become the family's first parent. |
| 2 | Child profiles | `child_profiles` | Belongs to one family. `user_id` (optional child login) can only be set by the server. |
| 3 | Role management | `family_members.role`, `profiles.account_type` | `parent` or `child`. Membership rows for children are kept in sync by trigger. Users cannot add themselves to a family. |
| 4 | Preferences & interests | `child_preferences` (1-1, created automatically), `child_interests` | Learning style, tutor tone, session length, screen-time limit, quiet hours, parent alert settings. |
| 5 | Daily timetable | `timetable_entries` | Recurring weekly slots (ISO day 1-7, start/end time, optional date range). |
| 6 | Actual activity | `activity_logs` | Optionally linked to a timetable slot to compare plan with actual. `duration_minutes` is computed. |
| 7 | CBSE master data 6-10 | `academic.grades`, `academic.subjects` | Grades 6-10 and five core subjects are created by the migration. |
| 8 | Subjects, chapters, topics | `academic.subjects` -> `chapters` -> `topics` | Topics have learning objectives, estimated minutes and difficulty. |
| 9 | Academic documents | `academic.content_documents` + `content_chunks` (shared); `family_documents` + `family_document_chunks` (per family) | Embeddings are `vector(1024)` with HNSW cosine indexes. Search with `academic.match_content_chunks()` and `public.match_family_document_chunks()`. |
| 10 | Conversation history | `conversations`, `conversation_messages` | Children can only insert `user` messages. Assistant replies are stored by the server. |
| 11 | Study sessions & progress | `study_sessions`, `topic_progress` | Progress has one row per child and topic. Only parents or the server can change mastery. |
| 12 | Quizzes & results | `quizzes`, `quiz_questions`, `quiz_answer_keys`, `quiz_attempts`, `quiz_attempt_answers` | Answers are auto-graded by trigger. Scores are computed when the quiz is submitted. |
| 13 | Subjective tests | `subjective_tests`, `subjective_questions`, `subjective_answer_keys`, `subjective_submissions`, `subjective_answers` | Answers are locked after submission. Marks can only be set by a parent or the server. |
| 14 | Parent notifications | `notifications` | One row per recipient, who must be a parent of the family. |
| 15 | Health reminders | `health_reminders`, `health_reminder_events` | Reminders run on an interval or at fixed times. Children acknowledge events. |
| 16 | Drawing & video metadata | `media_assets` | Stores metadata only. The files live in the `family-files` bucket. Holds dimensions, duration, thumbnail, tags and links to topic or conversation. |

### Keeping child data consistent

Tables that store both `child_id` and a parent record's id use **composite foreign keys**, for example `(conversation_id, child_id)` references `conversations (id, child_id)`. A message, answer or event therefore can never point at another child's conversation, quiz or reminder. Tables with both `family_id` and `child_id` reference `child_profiles (id, family_id)` in the same way.

## Access rules (RLS)

The helper functions live in the unexposed `private` schema:

| Function | True when the current user... |
| --- | --- |
| `is_family_member(family_id)` | is any member of the family |
| `is_family_parent(family_id)` | is a parent in the family |
| `is_parent_of_child(child_id)` | is a parent in the child's family |
| `is_child_self(child_id)` | is the child (logged in with their own account) |
| `can_access_child(child_id)` | is a parent of the child, or the child |
| `is_service_role()` | is trusted server code (service role, migrations, seed) |

| Data | Parent (own family) | Child (own login) | Other families | Signed out |
| --- | --- | --- | --- | --- |
| Family, children, preferences | read/write | read own profile; manage own interests | none | none |
| Timetable, health reminders | read/write | read; acknowledge reminder events | none | none |
| Activity logs, study sessions | read/write | read/create/update own | none | none |
| Topic progress | read/write | read | none | none |
| Conversations | read, delete | read, create; add `user` messages | none | none |
| Quizzes / tests | read/write, grade | read published; attempt and submit (marks protected) | none | none |
| Answer keys, rubrics | read/write | **none** | none | none |
| Documents, media | read/write all family items | read/add own | none | none |
| Notifications | own only | none | none | none |
| Academic content | read | read | read | none |

Storage follows the same rules. Files in `family-files` must be stored under `<family_id>/<child_id or "family">/<file>`. Parents can use the whole family folder; a child can only use their own sub-folder.

## Running migrations

### Option A: local Supabase stack (recommended for development)

Requires Docker Desktop to be running.

```bash
npm run db:start     # start local Supabase (Postgres, Auth, Storage, Studio)
npm run db:reset     # drop the local DB, apply all migrations, then load supabase/seed.sql
```

`npx supabase status` prints the local API URL and keys. Put them in `.env.local` for local development. Studio runs at http://127.0.0.1:54323.

The seed creates three fictional test accounts (`parent.alpha@example.com`, `child.alpha@example.com`, `parent.beta@example.com`) in two test families. The shared local password is documented at the top of `supabase/seed.sql`.

### Option B: hosted Supabase project

```bash
npx supabase login
npx supabase link --project-ref <project-ref>
npm run db:push      # applies pending migrations only; never runs seed.sql
npm run db:types     # regenerate src/types/database.ts from the live schema
```

After the first push, add `academic` to **Project Settings -> Data API -> Exposed schemas** in the dashboard. Local projects pick this up from `config.jsonc`. Leave `private` unexposed.

Alternatively, run the migration files in order in the SQL Editor.

### Without Docker: automated tests

```bash
npm run db:test          # applies all migrations + seed to an in-memory Postgres and runs 25 RLS tests
npm run db:types:local   # regenerates src/types/database.ts from the migrations
```

These use PGlite (Postgres compiled to WebAssembly, with pgvector) and a small stand-in for Supabase's `auth` and `storage` schemas (`scripts/db/pglite-supabase.mjs`). CI runs `db:test` on every push. They are a fast safety net, not a replacement for one `db:reset` on the real stack before deploying.

### Changing the schema

1. `npm run db:new <name>` creates a timestamped file in `supabase/migrations/`.
2. Write the SQL. Never edit a migration that has already been pushed to a shared or hosted project.
3. Add RLS policies for any new table, and add tests in `scripts/db/rls.test.mjs`.
4. Run `npm run db:test`, then `npm run db:types:local` (or `db:types`).
5. Run `npm run db:reset` locally, then `npm run db:push` to the hosted project.

## Using the database from the app

| Need | Use |
| --- | --- |
| Server Components, Server Actions, Route Handlers (as the user) | `createClient()` from `src/lib/supabase/server.ts` |
| Client Components (as the user) | `createClient()` from `src/lib/supabase/client.ts` |
| Trusted jobs (ingestion, AI replies, grading, notifications) | `createAdminClient()` from `src/lib/supabase/admin.ts`. Bypasses RLS, server only. |
| Current user's family and children | `getFamilyContext()` in `src/features/family/server.ts` |
| Curriculum | `listGrades()`, `listSubjects()`, `getSyllabus()` in `src/features/academic/server.ts` |
| Creating a child login | `createChildLogin()` in `src/features/family/admin.ts` |

Typed helpers: `Tables<"child_profiles">`, `TablesInsert<"quizzes">`, `Enums<"activity_type">`, `AcademicTables<"topics">` from `@/types/database`.

## Content repository (migration 1100)

Adds `academic.boards`, `academic.content_versions`, `academic.ingestion_logs` and `public.platform_admins`, makes subjects board-scoped, and gives every content chunk its board/grade/subject/chapter/topic, page range and keyword index. Composite foreign keys keep chunks in their document's grade. `academic.match_content_chunks` is replaced by `academic.search_content` (grade required) and `academic.get_chapter_content`. Details: [content-repository.md](content-repository.md).

