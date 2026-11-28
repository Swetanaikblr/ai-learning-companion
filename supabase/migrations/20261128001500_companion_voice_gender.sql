-- =============================================================================
-- 1500 Companion voice gender
--
-- Parents choose whether the Kids-mode companion speaks with a female or male
-- voice. The child may pick among the voices of that gender on their device.
-- =============================================================================

alter table public.child_preferences
  add column companion_voice_gender text not null default 'female'
    constraint child_preferences_companion_voice_gender_check check (companion_voice_gender in ('female', 'male'));
