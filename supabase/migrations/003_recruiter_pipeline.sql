-- HireMesh: recruiter pipeline
--
-- Adds recruiter decision fields to applications. Additive and idempotent:
-- safe to run on a live database, running it again changes nothing.
--
-- New columns:
--   recruiter_note      optional note the student sees with the decision
--   status_updated_at   when the status last changed (set by trigger)
--
-- Status vocabulary (kept in lib/pipeline.ts):
--   applied -> mentor_endorsed -> shortlisted -> hired
--   applied -> rejected
--   applied | mentor_endorsed -> withdrawn (by the student)

alter table public.applications
  add column if not exists recruiter_note text;

-- Track which industry partner posted each opportunity (set by the
-- industry post form when Supabase Auth metadata provides a company).
alter table public.opportunities
  add column if not exists posted_by text;

alter table public.applications
  add column if not exists status_updated_at timestamptz;

-- Backfill: rows created before this migration keep their created moment.
update public.applications
set status_updated_at = updated_at
where status_updated_at is null;

-- Keep status_updated_at current whenever the status changes.
create or replace function public.set_applications_status_updated_at()
returns trigger
language plpgsql
as $$
begin
  if new.status is distinct from old.status then
    new.status_updated_at = now();
  end if;
  return new;
end;
$$;

drop trigger if exists applications_set_status_updated_at on public.applications;

create trigger applications_set_status_updated_at
before update on public.applications
for each row
execute function public.set_applications_status_updated_at();
