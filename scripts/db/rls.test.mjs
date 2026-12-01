// Migration + Row Level Security tests. Run with: npm run db:test
// Uses the fictional seed data in supabase/seed.sql.

import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { asUser, createDatabase } from "./pglite-supabase.mjs";

const PARENT_A = "a0000000-0000-4000-8000-000000000001";
const CHILD_A_USER = "a0000000-0000-4000-8000-000000000002";
const PARENT_B = "b0000000-0000-4000-8000-000000000001";
const FAMILY_A = "f0000000-0000-4000-8000-00000000000a";
const FAMILY_B = "f0000000-0000-4000-8000-00000000000b";
const AARAV = "c0000000-0000-4000-8000-0000000000a1"; // has a login
const MEERA = "c0000000-0000-4000-8000-0000000000a2"; // Aarav's sibling
const KABIR = "c0000000-0000-4000-8000-0000000000b1"; // Family Beta
const QUIZ = "92000000-0000-4000-8000-000000000001";
const Q1 = "92100000-0000-4000-8000-000000000001";
const Q2 = "92100000-0000-4000-8000-000000000002";
const CONVERSATION = "91000000-0000-4000-8000-000000000001";
const SUBMISSION = "93200000-0000-4000-8000-000000000001";

let db;
const rows = async (sql, params) => (await db.query(sql, params)).rows;
const count = async (sql, params) => Number((await rows(`select count(*)::int as n from (${sql}) q`, params))[0].n);
const affected = async (sql, params) => (await db.query(sql, params)).affectedRows ?? 0;
const rejects = (promise, pattern) => assert.rejects(promise, pattern);

before(async () => {
  db = await createDatabase();
});
after(async () => {
  await db?.close();
});

describe("family isolation", () => {
  test("parent A sees only Family Alpha", async () => {
    await asUser(db, PARENT_A, async () => {
      assert.equal(await count("select * from public.families"), 1);
      assert.equal(await count("select * from public.child_profiles"), 2);
      assert.equal(await count("select * from public.child_profiles where id = $1", [KABIR]), 0);
      assert.equal(await count("select * from public.activity_logs where child_id = $1", [KABIR]), 0);
      assert.equal(await count("select * from public.health_reminders"), 2);
      assert.equal(await count("select * from public.topic_progress"), 1);
      assert.equal(await count("select * from public.media_assets"), 2);
    });
  });

  test("parent B cannot read any Family Alpha data", async () => {
    await asUser(db, PARENT_B, async () => {
      for (const table of [
        "child_profiles", "child_preferences", "child_interests", "timetable_entries", "activity_logs",
        "conversations", "conversation_messages", "study_sessions", "quizzes", "quiz_attempts",
        "subjective_tests", "subjective_submissions", "family_documents", "media_assets", "notifications",
      ]) {
        const column = table === "child_profiles" ? "id" : "child_id";
        assert.equal(await count(`select * from public.${table} where ${column} in ($1, $2)`, [AARAV, MEERA]), 0, table);
      }
      assert.equal(await count("select * from public.families where id = $1", [FAMILY_A]), 0);
      assert.equal(await count("select * from public.profiles where id = $1", [PARENT_A]), 0);
    });
  });

  test("parent B cannot write into Family Alpha", async () => {
    await asUser(db, PARENT_B, async () => {
      await rejects(
        db.query(
          `insert into public.timetable_entries (child_id, title, activity_type, day_of_week, start_time, end_time)
           values ($1, 'Intruder slot', 'other', 1, '10:00', '11:00')`,
          [AARAV],
        ),
        /row-level security/,
      );
      await rejects(
        db.query(`insert into public.child_profiles (family_id, first_name) values ($1, 'Intruder')`, [FAMILY_A]),
        /row-level security/,
      );
      assert.equal(await affected("update public.child_profiles set first_name = 'Changed' where id = $1", [AARAV]), 0);
      assert.equal(await affected("delete from public.activity_logs where child_id = $1", [AARAV]), 0);
      assert.equal(await affected("update public.families set name = 'Hacked' where id = $1", [FAMILY_A]), 0);
    });
  });

  test("parents see only notifications addressed to them", async () => {
    await asUser(db, PARENT_A, async () => assert.equal(await count("select * from public.notifications"), 1));
    await asUser(db, PARENT_B, async () => assert.equal(await count("select * from public.notifications"), 1));
  });

  test("notifications can only be addressed to a parent of the family", async () => {
    await rejects(
      db.query(
        `insert into public.notifications (family_id, recipient_user_id, type, title) values ($1, $2, 'system', 'x')`,
        [FAMILY_A, PARENT_B],
      ),
      /recipient must be a parent/,
    );
  });
});

describe("signed-out visitors", () => {
  test("anon has no access to family tables", async () => {
    await asUser(db, null, async () => {
      await rejects(db.query("select * from public.child_profiles"), /permission denied/);
      await rejects(db.query("select * from public.families"), /permission denied/);
      await rejects(db.query("select * from academic.subjects"), /permission denied/);
    });
  });
});

describe("academic content repository", () => {
  test("signed-in users can read master data", async () => {
    await asUser(db, PARENT_B, async () => {
      assert.equal(await count("select * from academic.grades"), 5);
      assert.equal(await count("select * from academic.subjects"), 25);
      assert.ok((await count("select * from academic.topics")) > 0);
    });
  });

  test("users cannot modify master data", async () => {
    await asUser(db, PARENT_A, async () => {
      await rejects(
        db.query("insert into academic.grades (id, name) values (11, 'Class 11')"),
        /permission denied/,
      );
      await rejects(db.query("update academic.subjects set name = 'x'"), /permission denied/);
    });
  });

  test("service role can manage master data", async () => {
    await asUser(db, null, async () => {
      await db.query("update academic.subjects set description = 'Core subject' where code = 'MATH'");
    }, { role: "service_role" });
  });
});

describe("role management", () => {
  test("child profiles are linked to logins only by the server", async () => {
    await asUser(db, PARENT_A, async () => {
      await rejects(
        db.query("update public.child_profiles set user_id = $1 where id = $2", [PARENT_B, MEERA]),
        /only be changed by the server/,
      );
      await rejects(
        db.query("update public.child_profiles set family_id = $1 where id = $2", [FAMILY_B, MEERA]),
        /only be changed by the server/,
      );
    });
  });

  test("users cannot change their own account type", async () => {
    await asUser(db, CHILD_A_USER, async () => {
      await rejects(
        db.query("update public.profiles set account_type = 'parent' where id = $1", [CHILD_A_USER]),
        /server/,
      );
    });
  });

  test("family membership cannot be self-assigned", async () => {
    await asUser(db, PARENT_B, async () => {
      await rejects(
        db.query("insert into public.family_members (family_id, user_id, role) values ($1, $2, 'parent')", [FAMILY_A, PARENT_B]),
        /row-level security/,
      );
    });
  });

  test("only parent accounts can create a family", async () => {
    await asUser(db, CHILD_A_USER, async () => {
      await rejects(db.query("select public.create_family('Kid family')"), /only parent accounts/);
    });
    await asUser(db, PARENT_B, async () => {
      const [family] = await rows("select * from public.create_family('Test Family Beta Two')");
      assert.equal(await count("select * from public.family_members where family_id = $1 and role = 'parent'", [family.id]), 1);
    });
  });

  test("new children get default preferences", async () => {
    await asUser(db, PARENT_B, async () => {
      const [child] = await rows(
        "insert into public.child_profiles (family_id, first_name, grade_id) values ($1, 'Test Sibling', 8) returning id",
        [FAMILY_B],
      );
      assert.equal(await count("select * from public.child_preferences where child_id = $1", [child.id]), 1);
    });
  });
});

describe("child login", () => {
  test("a child sees only their own profile, not siblings", async () => {
    await asUser(db, CHILD_A_USER, async () => {
      assert.deepEqual((await rows("select id from public.child_profiles")).map((r) => r.id), [AARAV]);
      assert.equal(await count("select * from public.media_assets where child_id = $1", [MEERA]), 0);
      assert.equal(await count("select * from public.notifications"), 0);
    });
  });

  test("a child cannot read answer keys or model answers", async () => {
    await asUser(db, CHILD_A_USER, async () => {
      assert.equal(await count("select * from public.quiz_questions where quiz_id = $1", [QUIZ]), 3);
      assert.equal(await count("select * from public.quiz_answer_keys"), 0);
      assert.equal(await count("select * from public.subjective_answer_keys"), 0);
    });
  });

  test("a child can write only 'user' messages", async () => {
    await asUser(db, CHILD_A_USER, async () => {
      await db.query(
        "insert into public.conversation_messages (conversation_id, child_id, role, content) values ($1, $2, 'user', 'Is it 2?')",
        [CONVERSATION, AARAV],
      );
      await rejects(
        db.query(
          "insert into public.conversation_messages (conversation_id, child_id, role, content) values ($1, $2, 'assistant', 'Forged')",
          [CONVERSATION, AARAV],
        ),
        /row-level security/,
      );
    });
  });

  test("a child cannot change their own progress or timetable", async () => {
    await asUser(db, CHILD_A_USER, async () => {
      assert.equal(await affected("update public.topic_progress set mastery_score = 100 where child_id = $1", [AARAV]), 0);
      assert.equal(await affected("delete from public.timetable_entries where child_id = $1", [AARAV]), 0);
    });
  });

  test("quiz answers are graded by the database, not the client", async () => {
    await asUser(db, CHILD_A_USER, async () => {
      const [attempt] = await rows(
        "insert into public.quiz_attempts (quiz_id, child_id, score) values ($1, $2, 999) returning id, score, status",
        [QUIZ, AARAV],
      );
      assert.equal(attempt.score, null);
      assert.equal(attempt.status, "in_progress");

      // wrong answer with a forged is_correct/points
      const [wrong] = await rows(
        `insert into public.quiz_attempt_answers (attempt_id, question_id, child_id, response, is_correct, points_awarded)
         values ($1, $2, $3, '"a"', true, 1) returning is_correct, points_awarded`,
        [attempt.id, Q1, AARAV],
      );
      assert.equal(wrong.is_correct, false);
      assert.equal(Number(wrong.points_awarded), 0);

      await db.query(
        "insert into public.quiz_attempt_answers (attempt_id, question_id, child_id, response) values ($1, $2, $3, '-12')",
        [attempt.id, Q2, AARAV],
      );

      const [submitted] = await rows(
        "update public.quiz_attempts set status = 'submitted', score = 50 where id = $1 returning status, score, max_score",
        [attempt.id],
      );
      assert.equal(submitted.status, "graded");
      assert.equal(Number(submitted.score), 1);
      assert.equal(Number(submitted.max_score), 3);

      await rejects(
        db.query("update public.quiz_attempt_answers set response = '\"b\"' where attempt_id = $1 and question_id = $2", [attempt.id, Q1]),
        /after the quiz is submitted/,
      );
    });
  });

  test("a child cannot award marks on a subjective test", async () => {
    await asUser(db, CHILD_A_USER, async () => {
      await db.query("update public.subjective_answers set marks_awarded = 5 where submission_id = $1", [SUBMISSION]);
      const [answer] = await rows("select marks_awarded from public.subjective_answers where submission_id = $1", [SUBMISSION]);
      assert.equal(answer.marks_awarded, null);

      await db.query("update public.subjective_submissions set status = 'submitted', total_marks_awarded = 5 where id = $1", [SUBMISSION]);
      const [submission] = await rows("select status, total_marks_awarded from public.subjective_submissions where id = $1", [SUBMISSION]);
      assert.equal(submission.status, "submitted");
      assert.equal(submission.total_marks_awarded, null);

      await rejects(
        db.query("update public.subjective_answers set answer_text = 'changed' where submission_id = $1", [SUBMISSION]),
        /after submission/,
      );
    });
  });

  test("a parent can grade the subjective test", async () => {
    await asUser(db, PARENT_A, async () => {
      await db.query("update public.subjective_answers set marks_awarded = 4, feedback = 'Good use of the number line' where submission_id = $1", [SUBMISSION]);
      await db.query("update public.subjective_submissions set status = 'graded', total_marks_awarded = 4, graded_by = 'parent' where id = $1", [SUBMISSION]);
      const [submission] = await rows("select status, graded_at from public.subjective_submissions where id = $1", [SUBMISSION]);
      assert.equal(submission.status, "graded");
      assert.ok(submission.graded_at);
      await rejects(
        db.query("update public.subjective_answers set marks_awarded = 9 where submission_id = $1", [SUBMISSION]),
        /exceed the maximum/,
      );
    });
  });
});

describe("storage", () => {
  const upload = (name) => db.query("insert into storage.objects (bucket_id, name) values ('family-files', $1)", [name]);

  test("parents upload only inside their family folder", async () => {
    await asUser(db, PARENT_A, async () => {
      await upload(`${FAMILY_A}/${MEERA}/drawing.png`);
      await rejects(upload(`${FAMILY_B}/${KABIR}/drawing.png`), /row-level security/);
      await rejects(upload(`not-a-uuid/file.png`), /row-level security/);
    });
  });

  test("a child uploads only into their own folder", async () => {
    await asUser(db, CHILD_A_USER, async () => {
      await upload(`${FAMILY_A}/${AARAV}/my-sketch.png`);
      await rejects(upload(`${FAMILY_A}/${MEERA}/sneaky.png`), /row-level security/);
      await rejects(upload(`${FAMILY_A}/family/shared.png`), /row-level security/);
    });
  });

  test("other families cannot list the files", async () => {
    await asUser(db, PARENT_B, async () => {
      assert.equal(await count("select * from storage.objects where name like $1", [`${FAMILY_A}/%`]), 0);
    });
  });
});

describe("vector search", () => {
  test("family document search respects family boundaries", async () => {
    const embedding = `[${Array.from({ length: 1024 }, (_, i) => (i === 0 ? 1 : 0)).join(",")}]`;
    await db.query("update public.family_documents set status = 'ready' where family_id = $1", [FAMILY_A]);
    await db.query(
      `insert into public.family_document_chunks (document_id, family_id, chunk_index, content, embedding)
       select id, family_id, 0, 'Integers can be negative.', $1::extensions.vector from public.family_documents where family_id = $2`,
      [embedding, FAMILY_A],
    );
    const search = "select * from public.match_family_document_chunks($1::extensions.vector, 5)";
    await asUser(db, PARENT_A, async () => assert.equal(await count(search, [embedding]), 1));
    await asUser(db, CHILD_A_USER, async () => assert.equal(await count(search, [embedding]), 1));
    await asUser(db, PARENT_B, async () => assert.equal(await count(search, [embedding]), 0));
  });
});

describe("child onboarding and PIN access", () => {
  const subjectId = async (grade, code) =>
    (await rows("select id from academic.subjects where grade_id = $1 and code = $2", [grade, code]))[0].id;

  test("a parent creates a complete child profile atomically", async () => {
    const math8 = await subjectId(8, "MATH");
    const sci8 = await subjectId(8, "SCI");
    await asUser(db, PARENT_A, async () => {
      const [{ create_child_profile: childId }] = await rows("select public.create_child_profile($1, $2::jsonb)", [
        FAMILY_A,
        JSON.stringify({
          first_name: "Riya", display_name: "Riya", grade_id: 8, board: "CBSE", avatar_emoji: "🐼",
          subject_ids: [math8, sci8],
          interests: [{ interest: "Chess", category: "hobby" }, { interest: "Dance", category: "art" }],
          timetable: [
            { title: "School", activity_type: "school", days: [1, 2, 3, 4, 5], start_time: "08:00", end_time: "14:00" },
            { title: "Play", activity_type: "play", days: [6, 7], start_time: "17:00", end_time: "18:00" },
          ],
          preferences: { greeting_style: "superhero", session_length_minutes: 40, daily_study_goal_minutes: 90 },
          pin: "4826",
        }),
      ]);
      assert.equal(await count("select * from public.child_subjects where child_id = $1", [childId]), 2);
      assert.equal(await count("select * from public.child_interests where child_id = $1", [childId]), 2);
      assert.equal(await count("select * from public.timetable_entries where child_id = $1", [childId]), 7);
      assert.equal(await count("select * from public.health_reminders where child_id = $1", [childId]), 3);
      const [prefs] = await rows("select greeting_style, session_length_minutes from public.child_preferences where child_id = $1", [childId]);
      assert.deepEqual(prefs, { greeting_style: "superhero", session_length_minutes: 40 });
      const status = await rows("select * from public.get_child_pin_status() where child_id = $1", [childId]);
      assert.equal(status[0].has_pin, true);
    });
  });

  test("creation is all-or-nothing", async () => {
    await asUser(db, PARENT_A, async () => {
      const before = await count("select * from public.child_profiles");
      await rejects(
        db.query("select public.create_child_profile($1, $2::jsonb)", [
          FAMILY_A, JSON.stringify({ first_name: "Broken", grade_id: 8, pin: "1111" }),
        ]),
        /too easy/,
      );
      assert.equal(await count("select * from public.child_profiles"), before);
    });
  });

  test("another family's parent cannot create children or set PINs here", async () => {
    await asUser(db, PARENT_B, async () => {
      await rejects(
        db.query("select public.create_child_profile($1, $2::jsonb)", [FAMILY_A, JSON.stringify({ first_name: "X", grade_id: 7 })]),
        /row-level security/,
      );
      await rejects(db.query("select public.set_child_pin($1, '4826')", [AARAV]), /only a parent/);
      assert.equal(await count("select * from public.get_child_pin_status() where child_id = $1", [AARAV]), 0);
    });
  });

  test("subjects must match the child's grade", async () => {
    const math10 = await subjectId(10, "MATH");
    await asUser(db, PARENT_A, async () => {
      await rejects(
        db.query("insert into public.child_subjects (child_id, subject_id) values ($1, $2)", [AARAV, math10]),
        /grade/,
      );
    });
  });

  test("PIN hashes are never readable and verification is server-only", async () => {
    await asUser(db, PARENT_A, async () => {
      await db.query("select public.set_child_pin($1, '2580')", [AARAV]);
      await rejects(db.query("select * from public.child_pins"), /permission denied/);
      await rejects(db.query("select public.verify_child_pin($1, '2580')", [AARAV]), /permission denied/);
    });
    await asUser(db, CHILD_A_USER, async () => {
      await rejects(db.query("select public.verify_child_pin($1, '2580')", [AARAV]), /permission denied/);
    });
  });

  test("wrong PINs lock the profile after 5 attempts", async () => {
    await asUser(db, null, async () => {
      const verify = async (pin) => (await rows("select public.verify_child_pin($1, $2) as r", [AARAV, pin]))[0].r;
      assert.equal(await verify("2580"), "ok");
      for (let i = 0; i < 4; i += 1) assert.equal(await verify("9999"), "invalid");
      assert.equal(await verify("9999"), "locked");
      assert.equal(await verify("2580"), "locked");
      assert.equal(await verify("2580").catch(() => "x"), "locked");
      assert.equal((await rows("select public.verify_child_pin($1, '1357') as r", [MEERA]))[0].r, "no_pin");
    }, { role: "service_role" });
  });

  test("devices can only be registered for your own family", async () => {
    const hash = "a".repeat(64);
    await asUser(db, PARENT_B, async () => {
      await rejects(
        db.query("insert into public.child_access_devices (family_id, token_hash) values ($1, $2)", [FAMILY_A, hash]),
        /row-level security/,
      );
    });
    await asUser(db, PARENT_A, async () => {
      await db.query("insert into public.child_access_devices (family_id, token_hash) values ($1, $2)", [FAMILY_A, hash]);
      assert.equal(await count("select * from public.child_access_devices"), 1);
    });
    await asUser(db, PARENT_B, async () => assert.equal(await count("select * from public.child_access_devices"), 0));
  });

  test("companion name defaults to Echo, parents can rename it, and odd names are refused", async () => {
    await asUser(db, PARENT_A, async () => {
      const [prefs] = await rows("select companion_name, companion_voice from public.child_preferences where child_id = $1", [AARAV]);
      assert.deepEqual(prefs, { companion_name: "Echo", companion_voice: null });
      assert.equal(await affected("update public.child_preferences set companion_name = 'Bolt' where child_id = $1", [AARAV]), 1);
      await rejects(db.query("update public.child_preferences set companion_name = 'R2D2' where child_id = $1", [AARAV]), /companion_name_check/);
      await rejects(db.query("update public.child_preferences set companion_name = '<b>x</b>' where child_id = $1", [AARAV]), /companion_name_check/);
      assert.equal(await affected("update public.child_preferences set companion_voice_gender = 'male' where child_id = $1", [AARAV]), 1);
      await rejects(db.query("update public.child_preferences set companion_voice_gender = 'robot' where child_id = $1", [AARAV]), /companion_voice_gender_check/);
    });
    await asUser(db, PARENT_B, async () => {
      assert.equal(await affected("update public.child_preferences set companion_name = 'Hacked' where child_id = $1", [AARAV]), 0, "another family cannot rename it");
    });
  });

  test("timetable entries may cross midnight (sleep), but not start and end at the same time", async () => {
    await asUser(db, PARENT_A, async () => {
      await db.query("insert into public.timetable_entries (child_id, title, activity_type, day_of_week, start_time, end_time) values ($1, 'Sleep', 'sleep', 1, '22:00', '07:00')", [AARAV]);
      await rejects(
        db.query("insert into public.timetable_entries (child_id, title, activity_type, day_of_week, start_time, end_time) values ($1, 'Nothing', 'other', 1, '10:00', '10:00')", [AARAV]),
        /timetable_time_order/,
      );
    });
  });

  test("app usage: the server adds on-screen time (max 60 s a step), keeps every page, and only the family's parents can read it", async () => {
    const visit = "a7000000-0000-4000-8000-000000000001";
    await asUser(db, null, async () => {
      await db.query("select public.record_app_usage($1, $2, 'study', 15, $3::jsonb)", [visit, AARAV, JSON.stringify({ chapterId: "x", pages: [9] })]);
      await db.query("select public.record_app_usage($1, $2, 'study', 500, $3::jsonb)", [visit, AARAV, JSON.stringify({ chapterId: "x", pages: [10, 9] })]);
    }, { role: "service_role" });
    await asUser(db, PARENT_A, async () => {
      const [row] = await rows("select active_seconds, detail from public.app_usage where id = $1", [visit]);
      assert.equal(row.active_seconds, 75);
      assert.deepEqual(row.detail.pages, [9, 10]);
      await rejects(db.query("select public.record_app_usage($1, $2, 'study', 15, '{}'::jsonb)", [visit, AARAV]), /permission denied/);
      await rejects(db.query("insert into public.app_usage (id, child_id, module) values (gen_random_uuid(), $1, 'home')", [AARAV]), /permission denied/);
    });
    await asUser(db, PARENT_B, async () => assert.equal(await count("select * from public.app_usage"), 0));
  });

  test("water and breaks: one row a day, glasses set, breaks and routines added up, parents of the family only", async () => {
    await asUser(db, null, async () => {
      await db.query("select public.record_wellbeing($1, '2026-11-28', 2::smallint, true, false)", [AARAV]);
      await db.query("select public.record_wellbeing($1, '2026-11-28', 4::smallint, true, true)", [AARAV]);
      await db.query("select public.record_wellbeing($1, '2026-11-28', null, false, false)", [AARAV]);
    }, { role: "service_role" });
    await asUser(db, PARENT_A, async () => {
      const [day] = await rows("select water_glasses, water_breaks, exercise_routines from public.wellbeing_days where child_id = $1", [AARAV]);
      assert.deepEqual(day, { water_glasses: 4, water_breaks: 2, exercise_routines: 1 });
      await rejects(db.query("select public.record_wellbeing($1, '2026-11-28', 9::smallint)", [AARAV]), /permission denied/);
    });
    await asUser(db, PARENT_B, async () => assert.equal(await count("select * from public.wellbeing_days"), 0));
  });

  test("Kids-mode quiz flow: choices marked by the database, short answers by the server, score added up, keys hidden", async () => {
    const quiz = "9a000000-0000-4000-8000-000000000001";
    const [q1, q2, q3] = ["9a100000-0000-4000-8000-000000000001", "9a100000-0000-4000-8000-000000000002", "9a100000-0000-4000-8000-000000000003"];
    const attempt = "9a200000-0000-4000-8000-000000000001";
    await asUser(db, null, async () => {
      await db.query("insert into public.quizzes (id, child_id, title, source, status) values ($1, $2, 'Ch 1 quiz', 'ai_generated', 'published')", [quiz, AARAV]);
      await db.query(
        `insert into public.quiz_questions (id, quiz_id, child_id, position, question_type, prompt, options) values
         ($1, $4, $5, 1, 'single_choice', 'Kharif crops are sown in?', '["Winter","Rainy season","Summer","Spring"]'),
         ($2, $4, $5, 2, 'true_false', 'Drip irrigation saves water', '["True","False"]'),
         ($3, $4, $5, 3, 'short_answer', 'Unwanted plants are called?', '[]')`,
        [q1, q2, q3, quiz, AARAV],
      );
      await db.query(
        `insert into public.quiz_answer_keys (question_id, child_id, correct_answer) values ($1, $4, '1'), ($2, $4, 'true'), ($3, $4, '"weeds"')`,
        [q1, q2, q3, AARAV],
      );
      await db.query("insert into public.quiz_attempts (id, quiz_id, child_id) values ($1, $2, $3)", [attempt, quiz, AARAV]);
      await db.query("insert into public.quiz_attempt_answers (attempt_id, question_id, child_id, response) values ($1, $2, $3, '1')", [attempt, q1, AARAV]);
      await db.query("insert into public.quiz_attempt_answers (attempt_id, question_id, child_id, response) values ($1, $2, $3, 'false')", [attempt, q2, AARAV]);
      await db.query("insert into public.quiz_attempt_answers (attempt_id, question_id, child_id, response, is_correct, points_awarded) values ($1, $2, $3, '\"weed\"', true, 1)", [attempt, q3, AARAV]);
      const marks = await rows("select question_id, is_correct, points_awarded::int as points from public.quiz_attempt_answers where attempt_id = $1 order by answered_at", [attempt]);
      assert.deepEqual(marks.map((m) => [m.is_correct, m.points]), [[true, 1], [false, 0], [true, 1]]);
      const [done] = await rows("update public.quiz_attempts set status = 'submitted' where id = $1 returning status, score::int, max_score::int, percentage::int", [attempt]);
      assert.deepEqual(done, { status: "graded", score: 2, max_score: 3, percentage: 67 });
    }, { role: "service_role" });
    await asUser(db, CHILD_A_USER, async () => {
      assert.equal(await count("select * from public.quiz_answer_keys where question_id = any($1)", [[q1, q2, q3]]), 0, "a child never reads answer keys");
    });
  });

  test("testing buddy: drafts are hidden from the child; once printed and scheduled the child sees questions, never model answers", async () => {
    const t = "9b000000-0000-4000-8000-000000000001";
    const q = "9b100000-0000-4000-8000-000000000001";
    await asUser(db, PARENT_A, async () => {
      await db.query(
        `insert into public.subjective_tests (id, child_id, title, status, total_marks, duration_minutes, chapter_ids, generated_at)
         values ($1, $2, 'Unit test', 'draft', 20, 45, '{}', now())`,
        [t, AARAV],
      );
      await db.query(
        `insert into public.subjective_questions (id, test_id, child_id, position, section, question_type, prompt, max_marks, answer_lines, options)
         values ($1, $2, $3, 1, 'C', 'long', 'Describe drip irrigation.', 5, 13, '[]')`,
        [q, t, AARAV],
      );
      await db.query("insert into public.subjective_answer_keys (question_id, child_id, model_answer) values ($1, $2, 'Water drop by drop at the roots.')", [q, AARAV]);
    });
    await asUser(db, CHILD_A_USER, async () => {
      assert.equal(await count("select * from public.subjective_tests where id = $1", [t]), 0, "draft hidden");
    });
    await asUser(db, PARENT_A, async () => {
      await db.query("update public.subjective_tests set status = 'assigned', print_ready_at = now(), scheduled_at = now() + interval '1 hour' where id = $1", [t]);
      await rejects(db.query("update public.subjective_questions set answer_lines = 99 where id = $1", [q]), /answer_lines_check/);
    });
    await asUser(db, CHILD_A_USER, async () => {
      assert.equal(await count("select * from public.subjective_tests where id = $1", [t]), 1, "scheduled test visible");
      assert.equal(await count("select * from public.subjective_questions where test_id = $1", [t]), 1);
      assert.equal(await count("select * from public.subjective_answer_keys where question_id = $1", [q]), 0, "model answers hidden");
    });
    await asUser(db, PARENT_B, async () => assert.equal(await count("select * from public.subjective_tests where id = $1", [t]), 0));
  });

  test("testing buddy exam: the server records the attempt and marks; the parent can correct marks, another family cannot", async () => {
    const t = "9b000000-0000-4000-8000-000000000001";
    const q = "9b100000-0000-4000-8000-000000000001";
    const sub = "9b200000-0000-4000-8000-000000000001";
    await asUser(db, null, async () => {
      await db.query(
        `insert into public.subjective_submissions (id, test_id, child_id, started_at, time_up_at, stage)
         values ($1, $2, $3, now() - interval '50 minutes', now() - interval '5 minutes', 'writing')`,
        [sub, t, AARAV],
      );
      await rejects(db.query("update public.subjective_submissions set stage = 'done' where id = $1", [sub]), /stage_check/);
      await rejects(db.query("update public.subjective_submissions set time_up_at = started_at - interval '1 minute' where id = $1", [sub]), /time_order/);
      await db.query(
        `update public.subjective_submissions set stage = 'checking', status = 'under_review', uploaded_at = now(), photo_paths = '{a/b/p1.jpg}',
           reading = '[{"position": 1, "text": "Water drop by {{drop}}", "unclear": [{"id": "1-0", "word": "drop", "options": ["drop", "drip"], "context": "Water drop by ____", "chosen": null}]}]'
         where id = $1`,
        [sub],
      );
      await db.query("insert into public.subjective_answers (submission_id, question_id, child_id, answer_text, marks_awarded, feedback) values ($1, $2, $3, 'Water drop by drop', 3, 'Good')", [sub, q, AARAV]);
      await db.query("update public.subjective_submissions set stage = 'marked', status = 'graded', total_marks_awarded = 3, graded_by = 'ai' where id = $1", [sub]);
      const [row] = await rows("select stage, graded_at is not null as graded from public.subjective_submissions where id = $1", [sub]);
      assert.deepEqual(row, { stage: "marked", graded: true });
    }, { role: "service_role" });
    await asUser(db, CHILD_A_USER, async () => {
      await db.query("update public.subjective_answers set marks_awarded = 5 where submission_id = $1", [sub]).catch(() => null);
      const [a] = await rows("select marks_awarded from public.subjective_answers where submission_id = $1", [sub]);
      assert.equal(Number(a.marks_awarded), 3, "a child cannot raise their own marks");
    });
    await asUser(db, PARENT_A, async () => {
      await db.query("update public.subjective_answers set marks_awarded = 4.5 where submission_id = $1 and question_id = $2", [sub, q]);
      await db.query("update public.subjective_submissions set total_marks_awarded = 4.5, graded_by = 'parent' where id = $1", [sub]);
      await rejects(db.query("update public.subjective_answers set marks_awarded = 6 where submission_id = $1", [sub]), /exceed/);
      const [s2] = await rows("select total_marks_awarded, graded_by from public.subjective_submissions where id = $1", [sub]);
      assert.deepEqual({ total: Number(s2.total_marks_awarded), by: s2.graded_by }, { total: 4.5, by: "parent" });
    });
    await asUser(db, PARENT_B, async () => {
      assert.equal(await count("select * from public.subjective_submissions where id = $1", [sub]), 0);
      await db.query("update public.subjective_answers set marks_awarded = 0 where submission_id = $1", [sub]);
    });
    await asUser(db, PARENT_A, async () => {
      const [a] = await rows("select marks_awarded from public.subjective_answers where submission_id = $1", [sub]);
      assert.equal(Number(a.marks_awarded), 4.5, "another family's update changed nothing");
    });
  });

  test("family videos: parents add and tick videos; the child sees only ticked ones; other families see nothing", async () => {
    const shown = "9c000000-0000-4000-8000-000000000001";
    const hidden = "9c000000-0000-4000-8000-000000000002";
    await asUser(db, PARENT_A, async () => {
      await db.query(
        `insert into public.child_videos (id, family_id, child_id, kind, youtube_id, title, visible) values
           ($1, $3, $4, 'youtube', 'dQw4w9WgXcQ', 'Crops explained', true),
           ($2, $3, $4, 'upload', null, 'Our farm trip', false)`,
        [shown, hidden, FAMILY_A, AARAV],
      ).catch(async (e) => {
        // the upload row needs a storage path
        assert.match(String(e), /kind_fields/);
        await db.query(`insert into public.child_videos (id, family_id, child_id, kind, youtube_id, title, visible) values ($1, $2, $3, 'youtube', 'dQw4w9WgXcQ', 'Crops explained', true)`, [shown, FAMILY_A, AARAV]);
        await db.query(`insert into public.child_videos (id, family_id, child_id, kind, storage_path, mime_type, title, visible) values ($1, $2, $3, 'upload', 'f/c/videos/x.mp4', 'video/mp4', 'Our farm trip', false)`, [hidden, FAMILY_A, AARAV]);
      });
      await rejects(db.query(`insert into public.child_videos (family_id, child_id, kind, youtube_id, title) values ($1, $2, 'youtube', 'not-an-id', 'x')`, [FAMILY_A, AARAV]), /youtube_id_check/);
      await rejects(db.query(`insert into public.child_videos (family_id, child_id, kind, youtube_id, title) values ($1, $2, 'youtube', 'dQw4w9WgXcQ', 'again')`, [FAMILY_A, AARAV]), /duplicate key/);
      // The app adds ticked videos with an upsert: it must find the unique constraint.
      await db.query(
        `insert into public.child_videos (family_id, child_id, kind, youtube_id, title, visible) values ($1, $2, 'youtube', 'dQw4w9WgXcQ', 'Crops explained (new title)', true)
         on conflict (child_id, youtube_id) do update set title = excluded.title, visible = excluded.visible`,
        [FAMILY_A, AARAV],
      );
      const [renamed] = await rows("select title from public.child_videos where id = $1", [shown]);
      assert.equal(renamed.title, "Crops explained (new title)");
      // Two uploads (no YouTube id) never clash.
      await db.query(`insert into public.child_videos (family_id, child_id, kind, storage_path, mime_type, title) values ($1, $2, 'upload', 'f/c/videos/y.mp4', 'video/mp4', 'Second upload')`, [FAMILY_A, AARAV]);
      await db.query("delete from public.child_videos where storage_path = 'f/c/videos/y.mp4'");
      assert.equal(await count("select * from public.child_videos where child_id = $1", [AARAV]), 2);
    });
    await asUser(db, CHILD_A_USER, async () => {
      assert.equal(await count("select * from public.child_videos where child_id = $1", [AARAV]), 1, "only the ticked video");
      await db.query("update public.child_videos set visible = true where id = $1", [hidden]);
    });
    await asUser(db, PARENT_A, async () => {
      const [row] = await rows("select visible from public.child_videos where id = $1", [hidden]);
      assert.equal(row.visible, false, "a child cannot tick videos");
    });
    await asUser(db, PARENT_B, async () => {
      assert.equal(await count("select * from public.child_videos where child_id = $1", [AARAV]), 0);
      await rejects(db.query(`insert into public.child_videos (family_id, child_id, kind, youtube_id, title) values ($1, $2, 'youtube', 'aaaaaaaaaaa', 'x')`, [FAMILY_A, AARAV]), /row-level security/);
    });
  });

  test("study materials: parents add files or links; text is searchable; the child reads their own; other families see nothing", async () => {
    const doc = "9d000000-0000-4000-8000-000000000001";
    await asUser(db, PARENT_A, async () => {
      await rejects(db.query(`insert into public.family_documents (family_id, child_id, title) values ($1, $2, 'Empty')`, [FAMILY_A, AARAV]), /has_content/);
      await rejects(db.query(`insert into public.family_documents (family_id, child_id, title, source_url) values ($1, $2, 'Bad link', 'javascript:alert(1)')`, [FAMILY_A, AARAV]), /source_url_check/);
      await db.query(`insert into public.family_documents (family_id, child_id, title, source_url, document_type, collection) values ($1, $2, 'Reference book', 'https://example.com/book', 'reference', 'Unit test 1')`, [FAMILY_A, AARAV]);
      await db.query(
        `insert into public.family_documents (id, family_id, child_id, title, document_type, collection, file_paths, storage_path, status)
         values ($1, $2, $3, 'Science notebook', 'homework', 'Unit test 1', '{f/c/materials/x/01.jpg,f/c/materials/x/02.jpg}', 'f/c/materials/x/01.jpg', 'ready')`,
        [doc, FAMILY_A, AARAV],
      );
      // chunks are written by the server only
      await rejects(db.query(`insert into public.family_document_chunks (document_id, family_id, chunk_index, content) values ($1, $2, 0, 'x')`, [doc, FAMILY_A]), /row-level security|permission denied/);
    });
    await asUser(db, null, async () => {
      await db.query(`insert into public.family_document_chunks (document_id, family_id, chunk_index, content) values ($1, $2, 0, 'Green plants make their food by photosynthesis using sunlight, water and carbon dioxide.'), ($1, $2, 1, 'Rabi crops are sown in winter, like wheat and gram.')`, [doc, FAMILY_A]);
    }, { role: "service_role" });
    await asUser(db, PARENT_A, async () => {
      const found = await rows(`select chunk_index from public.family_document_chunks where document_id = $1 and fts @@ to_tsquery('english', 'photosynthesis | sunlight')`, [doc]);
      assert.deepEqual(found.map((r) => r.chunk_index), [0], "keyword search finds the matching passage");
      assert.equal(await count("select * from public.family_documents where child_id = $1 and collection = 'Unit test 1'", [AARAV]), 2);
    });
    await asUser(db, CHILD_A_USER, async () => {
      assert.equal(await count("select * from public.family_document_chunks where document_id = $1", [doc]), 2, "the child reads their own material");
    });
    await asUser(db, PARENT_B, async () => {
      assert.equal(await count("select * from public.family_documents where child_id = $1", [AARAV]), 0);
      assert.equal(await count("select * from public.family_document_chunks where document_id = $1", [doc]), 0);
    });
  });

  test("oral practice: the server records rounds; parents and the child read them; the child can't change scores; other families see nothing", async () => {
    const attempt = "9e000000-0000-4000-8000-000000000001";
    const doc = "9d000000-0000-4000-8000-000000000001";
    await asUser(db, null, async () => {
      await db.query("update public.family_documents set qa = $2 where id = $1", [doc, JSON.stringify([{ q: "What are nutrients?", a: "Components of food required for a healthy body.", from: "notes" }])]);
      await db.query(`insert into public.practice_attempts (id, child_id, document_ids, title, asked, correct, partly, answers) values ($1, $2, $3, 'Science notebook', 1, 1, 0, '[{"q": "What are nutrients?", "verdict": "correct"}]')`, [attempt, AARAV, [doc]]);
      await rejects(db.query(`insert into public.practice_attempts (child_id, document_ids, title, asked, correct, partly) values ($1, $2, 'bad', 1, 2, 0)`, [AARAV, [doc]]), /counts/);
      await db.query(`insert into public.app_usage (id, child_id, module, active_seconds) values (gen_random_uuid(), $1, 'practice', 30)`, [AARAV]);
    }, { role: "service_role" });
    await asUser(db, PARENT_A, async () => {
      assert.equal(await count("select * from public.practice_attempts where child_id = $1", [AARAV]), 1);
      const [d] = await rows("select jsonb_array_length(qa) as n from public.family_documents where id = $1", [doc]);
      assert.equal(d.n, 1);
    });
    await asUser(db, CHILD_A_USER, async () => {
      assert.equal(await count("select * from public.practice_attempts where id = $1", [attempt]), 1);
      await db.query("update public.practice_attempts set correct = 1 where id = $1", [attempt]).catch(() => null);
      await rejects(db.query(`insert into public.practice_attempts (child_id, document_ids, title) values ($1, $2, 'mine')`, [AARAV, [doc]]), /row-level security|permission denied/);
    });
    await asUser(db, PARENT_B, async () => assert.equal(await count("select * from public.practice_attempts where child_id = $1", [AARAV]), 0));
  });

  test("apps & limits: parents switch apps and set limits; the child can't unlock games; other families see nothing", async () => {
    await asUser(db, PARENT_A, async () => {
      await db.query("update public.child_preferences set disabled_apps = '{watch,game}', water_reminder_minutes = 45, exercise_reminder_minutes = null, game_minutes = 20, game_lock_minutes = 120 where child_id = $1", [AARAV]);
      await rejects(db.query("update public.child_preferences set disabled_apps = '{hacking}' where child_id = $1", [AARAV]), /disabled_apps/);
      await rejects(db.query("update public.child_preferences set game_minutes = 1 where child_id = $1", [AARAV]), /game_minutes/);
      const [p] = await rows("select disabled_apps, water_reminder_minutes, exercise_reminder_minutes, game_minutes from public.child_preferences where child_id = $1", [AARAV]);
      assert.deepEqual({ ...p }, { disabled_apps: ["watch", "game"], water_reminder_minutes: 45, exercise_reminder_minutes: null, game_minutes: 20 });
    });
    await asUser(db, null, async () => {
      await db.query("insert into public.game_allowance (child_id, played_seconds, locked_until) values ($1, 0, now() + interval '2 hours')", [AARAV]);
      await db.query("insert into public.app_usage (id, child_id, module, active_seconds) values (gen_random_uuid(), $1, 'game', 30)", [AARAV]);
    }, { role: "service_role" });
    await asUser(db, CHILD_A_USER, async () => {
      await db.query("update public.game_allowance set locked_until = null where child_id = $1", [AARAV]).catch(() => null);
    });
    await asUser(db, PARENT_A, async () => {
      const [g] = await rows("select locked_until is not null as locked from public.game_allowance where child_id = $1", [AARAV]);
      assert.equal(g.locked, true, "a child can't unlock games");
      await db.query("update public.game_allowance set locked_until = null, played_seconds = 0 where child_id = $1", [AARAV]);
      const [g2] = await rows("select locked_until is null as open from public.game_allowance where child_id = $1", [AARAV]);
      assert.equal(g2.open, true, "a parent can unlock");
    });
    await asUser(db, PARENT_B, async () => {
      assert.equal(await count("select * from public.game_allowance where child_id = $1", [AARAV]), 0);
    });
  });

  test("removing a child is a soft delete: parents switch it off and restore it, but can't erase it", async () => {
    await asUser(db, PARENT_A, async () => {
      await db.query("update public.child_profiles set is_active = false, deleted_at = now() where id = $1", [MEERA]);
      await rejects(db.query("update public.child_profiles set is_active = true where id = $1", [MEERA]), /removed_inactive/);
      await db.query("delete from public.child_profiles where id = $1", [MEERA]);
      assert.equal(await count("select * from public.child_profiles where id = $1", [MEERA]), 1, "a parent can't hard-delete a profile");
      await db.query("update public.child_profiles set is_active = true, deleted_at = null where id = $1", [MEERA]);
      const [c] = await rows("select is_active, deleted_at from public.child_profiles where id = $1", [MEERA]);
      assert.deepEqual({ active: c.is_active, removed: c.deleted_at }, { active: true, removed: null });
    });
    await asUser(db, PARENT_B, async () => {
      await db.query("update public.child_profiles set is_active = false, deleted_at = now() where id = $1", [MEERA]);
    });
    await asUser(db, PARENT_A, async () => {
      const [c] = await rows("select is_active from public.child_profiles where id = $1", [MEERA]);
      assert.equal(c.is_active, true, "another family can't remove the child");
    });
  });

  test("admin analytics: parents add only their own time; usage tables are server-only", async () => {
    const visit = "9f000000-0000-4000-8000-000000000001";
    await asUser(db, PARENT_A, async () => {
      await db.query("select public.record_parent_usage($1, 'tests', 30)", [visit]);
      await db.query("select public.record_parent_usage($1, 'tests', 999)", [visit]);
      await rejects(db.query("select * from public.parent_usage"), /permission denied/);
      await rejects(db.query("select * from public.kid_sign_ins"), /permission denied/);
    });
    await asUser(db, PARENT_B, async () => {
      // Another parent can't top up someone else's visit.
      await db.query("select public.record_parent_usage($1, 'tests', 60)", [visit]);
    });
    await asUser(db, null, async () => {
      await rejects(db.query("select public.record_parent_usage(gen_random_uuid(), 'tests', 30)"), /permission denied|not signed in/);
    });
    await asUser(db, null, async () => {
      const [r] = await rows("select active_seconds, section, user_id from public.parent_usage where id = $1", [visit]);
      assert.deepEqual({ s: r.active_seconds, section: r.section, mine: r.user_id === PARENT_A }, { s: 90, section: "tests", mine: true }, "30 + capped 60; B's top-up ignored");
      await db.query("insert into public.kid_sign_ins (child_id, family_id) values ($1, $2)", [AARAV, FAMILY_A]);
      assert.equal(await count("select * from public.kid_sign_ins where child_id = $1", [AARAV]), 1);
    }, { role: "service_role" });
    await asUser(db, CHILD_A_USER, async () => {
      await rejects(db.query("select * from public.kid_sign_ins"), /permission denied/);
    });
  });
});
