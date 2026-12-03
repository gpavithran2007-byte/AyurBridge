-- HireMesh recruitment pipeline
-- Additive only: safe to run on the existing AyurBridge/HireMesh tables.

alter table public.applications
  add column if not exists faculty_endorsed boolean not null default false;

alter table public.applications
  add column if not exists faculty_note text;

alter table public.applications
  add column if not exists faculty_endorsed_at timestamptz;

alter table public.applications
  add column if not exists updated_at timestamptz not null default now();

update public.applications
set status = 'applied'
where status is null
   or btrim(status) = '';

create index if not exists applications_status_idx
  on public.applications (status);

create index if not exists applications_opportunity_id_idx
  on public.applications (opportunity_id);

create index if not exists applications_student_id_idx
  on public.applications (student_id);

-- Optional: keep updated_at current on status / endorsement changes.
create or replace function public.set_applications_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists applications_set_updated_at on public.applications;

create trigger applications_set_updated_at
before update on public.applications
for each row
execute function public.set_applications_updated_at();
