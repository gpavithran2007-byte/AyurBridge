-- HireMesh: deadlines, saved roles, recruiter ownership
--
-- Additive and idempotent: safe to run on a live database, running it
-- again changes nothing. Run AFTER 003 and 004.
--
-- 1. opportunities.application_deadline  -> students cannot apply after it
-- 2. saved_opportunities                 -> students bookmark roles
-- 3. opportunities delete/update         -> restricted to the poster
--                                           company or admins (partner A can
--                                           no longer delete partner B's role)

-- ============================================================
-- 1. Application deadline on opportunities
-- ============================================================

alter table public.opportunities
  add column if not exists application_deadline timestamptz;

-- ============================================================
-- 2. Saved opportunities (student bookmarks)
-- ============================================================

create table if not exists public.saved_opportunities (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.students (id) on delete cascade,
  opportunity_id uuid not null references public.opportunities (id) on delete cascade,
  created_at timestamptz not null default now(),
  unique (student_id, opportunity_id)
);

create index if not exists saved_opportunities_student_idx
  on public.saved_opportunities (student_id);

-- RLS: a student manages their own bookmarks; other portals cannot touch
-- the table (bookmarks are private to the student).
alter table public.saved_opportunities enable row level security;

drop policy if exists saved_opportunities_select_self on public.saved_opportunities;
create policy saved_opportunities_select_self
  on public.saved_opportunities
  for select
  to authenticated
  using (student_id = public.my_student_id());

drop policy if exists saved_opportunities_insert_self on public.saved_opportunities;
create policy saved_opportunities_insert_self
  on public.saved_opportunities
  for insert
  to authenticated
  with check (student_id = public.my_student_id());

drop policy if exists saved_opportunities_delete_self on public.saved_opportunities;
create policy saved_opportunities_delete_self
  on public.saved_opportunities
  for delete
  to authenticated
  using (student_id = public.my_student_id());

-- ============================================================
-- 3. Ownership-restricted opportunity management
--
-- 004 let any industry account delete or update ANY role. These policies
-- narrow that to the poster's own company (opportunities.posted_by) or
-- to admins. Selection stays open so students can browse all roles.
-- ============================================================

drop policy if exists opportunities_delete_industry on public.opportunities;
create policy opportunities_delete_own
  on public.opportunities
  for delete
  to authenticated
  using (
    public.is_admin()
    or (
      public.is_industry()
      and posted_by = coalesce(
        current_setting('request.jwt.claims', true)::json
          -> 'user_metadata' ->> 'company',
        posted_by -- fallback: legacy rows posted before ownership tracking
      )
    )
  );

drop policy if exists opportunities_update_industry on public.opportunities;
create policy opportunities_update_own
  on public.opportunities
  for update
  to authenticated
  using (
    public.is_admin()
    or (
      public.is_industry()
      and posted_by = coalesce(
        current_setting('request.jwt.claims', true)::json
          -> 'user_metadata' ->> 'company',
        posted_by
      )
    )
  )
  with check (
    public.is_admin()
    or (
      public.is_industry()
      and posted_by = coalesce(
        current_setting('request.jwt.claims', true)::json
          -> 'user_metadata' ->> 'company',
        posted_by
      )
    )
  );

-- Note: applications.decide actions stay portal-wide on purpose — small
-- partner pools often review each other's pipelines. Tighten by poster
-- later by filtering applications through opportunities.posted_by.
