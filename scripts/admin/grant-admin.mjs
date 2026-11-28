// Grants (or revokes) platform-admin rights, which allow managing the CBSE
// content repository at /admin/content.
//
//   npm run admin:grant -- someone@example.com
//   npm run admin:grant -- someone@example.com --revoke
//
// The user must already have signed up. Needs NEXT_PUBLIC_SUPABASE_URL and
// SUPABASE_SECRET_KEY in .env.local.

import nextEnv from "@next/env";
import { createClient } from "@supabase/supabase-js";

nextEnv.loadEnvConfig(process.cwd());

const email = process.argv[2]?.trim().toLowerCase();
const revoke = process.argv.includes("--revoke");
if (!email || !email.includes("@")) {
  console.error("Usage: npm run admin:grant -- <email> [--revoke]");
  process.exit(1);
}

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SECRET_KEY;
if (!url || !key) {
  console.error("Set NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SECRET_KEY in .env.local first.");
  process.exit(1);
}

const supabase = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });

let user = null;
for (let page = 1; !user; page++) {
  const { data, error } = await supabase.auth.admin.listUsers({ page, perPage: 1000 });
  if (error) {
    console.error(`Could not list users: ${error.message}`);
    process.exit(1);
  }
  user = data.users.find((u) => u.email?.toLowerCase() === email) ?? null;
  if (data.users.length < 1000) break;
}
if (!user) {
  console.error(`No user with email ${email}. Ask them to sign up first.`);
  process.exit(1);
}

const { error } = revoke
  ? await supabase.from("platform_admins").delete().eq("user_id", user.id)
  : await supabase.from("platform_admins").upsert({ user_id: user.id, note: `Granted via CLI on ${new Date().toISOString().slice(0, 10)}` });
if (error) {
  console.error(`Failed: ${error.message}`);
  process.exit(1);
}
console.log(revoke ? `Revoked admin rights from ${email}.` : `${email} is now a platform admin. Open /admin/content.`);
