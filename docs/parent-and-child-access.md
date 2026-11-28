# Parent registration, child profiles and Kids mode

## User flows

### Parent registration
1. `/signup`: name, email, password (8+ characters, with a letter and a number), family name, and a guardian agreement.
2. Supabase Auth creates the user. A database trigger creates a `profiles` row with `account_type = parent`.
3. If a session is returned (email confirmation off, as on the local stack), the `create_family` RPC runs right away and the parent lands on `/children/new?welcome=1`.
4. If email confirmation is on (the default for hosted projects), the parent sees "check your email". The link goes to `/auth/callback`, which exchanges the code for a session, then `/onboarding` asks for the family name (pre-filled from sign-up).

`/login` accepts `?next=` (same-site paths only). The proxy sends signed-out visitors from parent pages to `/login`, and signed-in parents from `/login` and `/signup` to `/dashboard`.

### Child profile wizard (`/children/new`)
| Step | Captures | Stored in |
| --- | --- | --- |
| About | avatar, first/last name, nickname, date of birth, grade (6–10), board, school | `child_profiles` |
| Subjects | CBSE subjects for the chosen grade | `child_subjects` (trigger checks the grade) |
| Day plan | school, tuition, playtime, study, bedtime and custom activities, by day and time | `timetable_entries` (one row per day) |
| Interests | suggested and custom hobbies/interests, plus greeting style | `child_interests`, `child_preferences.greeting_style` |
| Study style | learning style, tone, difficulty, language, best study time, daily goal, session length, break interval, study and healthy-habit reminders | `child_preferences`, default `health_reminders` |
| PIN & review | 4–6 digit PIN (no repeated digits or simple sequences) | `child_pins` (bcrypt hash) |

Everything is saved in **one transaction** by the `create_child_profile` RPC (security invoker, so the database's row-level security rules still apply). Each step is validated in the browser with the same Zod schemas the server uses (`src/features/children/schema.ts`), and the server validates the whole submission again.

`/children/[id]` edits each section separately (Profile, Subjects, Timetable, Interests & greeting, Study & reminders, PIN).

## Kids mode: parent-controlled PIN access (MVP)

Children do not get Supabase accounts. Instead:

1. A signed-in parent clicks **Open Kids mode** on the dashboard. The server creates a random 256-bit device token, stores only its SHA-256 hash in `child_access_devices`, and sets it as an httpOnly cookie (`alc_kids_device`, 90 days). **The parent is then signed out**, so the child never holds the parent's session.
2. `/kids` shows the family's children for that device. The child taps their avatar and enters their PIN.
3. The server checks the PIN with `verify_child_pin`, which only the service role can call: bcrypt comparison, and **5 wrong attempts lock the profile for 15 minutes**. On success it issues an HMAC-SHA256-signed child session cookie (`alc_child_session`, 4 hours) containing child, family and device ids.
4. `/kids/home` (the child's home) is protected by the proxy (signature check) and re-validated on the server against the database: the device must still be active and the child must belong to it.
5. **Switch** ends the child session. **Parent: exit Kids mode** removes the device cookie. Parents can revoke devices in **Settings**, which takes effect on the next request.

Kids-mode pages read data with the server-only admin client, so every query in `src/features/kids/` is explicitly filtered by the verified child or family id.

| Secret | Where | Purpose |
| --- | --- | --- |
| `CHILD_SESSION_SECRET` | server env (32+ chars) | signs child sessions; rotating it signs every child out |
| `SUPABASE_SECRET_KEY` | server env | PIN verification and Kids-mode reads |

### Known MVP limits
- A child can only sign in on a device a parent has prepared. There is no remote child login yet.
- One family per parent in the UI. The schema already supports more parents per family; there is no invite flow yet.
- PIN lockout is per child, not per device.
- The Next.js **dev** server logs server-action arguments, including PINs typed in the wizard. Production builds don't log them.

## Tests
- `npm run db:test`: 32 database tests, including atomic child creation, PIN privacy, lockout, subject/grade checks and device isolation.
- The full browser flow was tested against the local Supabase stack: sign-up validation, registration, every wizard step and its validation, editing, cross-family access, Kids mode, PIN failure and success, child home, switching profile, login with `next`, and device revocation.
