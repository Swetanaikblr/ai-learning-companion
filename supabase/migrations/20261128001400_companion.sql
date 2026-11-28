-- =============================================================================
-- 1400 Voice companion
--
-- Each child's companion in Kids mode has a name (default "Echo", which the
-- child or a parent can change) and a preferred voice: the name of a voice
-- built into the child's browser, chosen on their device. Conversations with
-- the companion are stored as mode 'free_chat'.
-- =============================================================================

alter table public.child_preferences
  add column companion_name text not null default 'Echo'
    constraint child_preferences_companion_name_check check (
      char_length(btrim(companion_name)) between 1 and 20
      and companion_name !~ '[<>{}\[\]\\/@#$%^*=+|~`"0-9]'
    ),
  add column companion_voice text
    constraint child_preferences_companion_voice_check check (char_length(companion_voice) <= 120);
