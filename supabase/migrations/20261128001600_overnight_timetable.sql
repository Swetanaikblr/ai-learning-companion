-- =============================================================================
-- 1600 Overnight timetable entries
--
-- An activity can cross midnight (e.g. Sleep 22:00 -> 07:00): an end time
-- earlier than the start time means it ends the next day. Only identical
-- start and end times are refused.
-- =============================================================================

alter table public.timetable_entries drop constraint timetable_time_order;
alter table public.timetable_entries
  add constraint timetable_time_order check (end_time <> start_time);
