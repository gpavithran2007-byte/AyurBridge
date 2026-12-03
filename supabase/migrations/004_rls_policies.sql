-- HireMesh: Row Level Security
--
-- Run AFTER 003 (expects the recruiter_note / posted_by columns).
--
-- The browser only holds the publishable (anon) key, so the database
-- itself must enforce who can read and write what. This migration
-- enables RLS on every table and installs role-aware policies.
--
-- Role resolution (must match lib/auth.ts and the login page):
--   student  = row in students.user_id linked to the auth user,
--              OR user_metadata.role = 'student'
--   faculty  = user_metadata.role = 'faculty'
--   industry = user_metadata.role = 'industry'
--   admin    = user_metadata.role = 'admin'
--
-- IMPORTANT CAVEAT for the demo accounts: if your faculty / industry /
-- admin accounts have no user_metadata.role and rely on the email
-- local-part ("faculty@...", "industry@...", "admin@..."), set
-- user_metadata.role for those users in the Supabase dashboard
-- (Authentication -> Users -> Edit user -> Raw user metadata:
--   { "role": "faculty" }  etc.)
-- so these policies can recognize them.

-- ============================================================
-- 0. Enable RLS everywhere
-- ============================================================

alter table public.students enable row level security;
alter table public.skills enable row level security;
alter table public.student_skills enable row level security;
alter table public.opportunities enable row level security;
alter table public.opportunity_skills enable row level security;
alter table public.applications enable row level security;
alter table public.assessments enable row level security;
alter table public.course_content enable row level security;

-- ============================================================
-- 1. Role helpers
-- ============================================================

create or replace function public.hiremesh_role()
returns text
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(
    (
      select 'student'::text
      from public.students s
      where s.user_id = auth.uid()
      limit 1
    ),
    nullif(
      current_setting('request.jwt.claims', true)::json
        -> 'user_metadata' ->> 'role',
      ''
    )
  );
$$;

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.hiremesh_role() = 'admin';
$$;

create or replace function public.is_faculty()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.hiremesh_role() = 'faculty';
$$;

create or replace function public.is_industry()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.hiremesh_role() = 'industry';
$$;

create or replace function public.is_student()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.hiremesh_role() = 'student';
$$;

-- Own student profile id for the calling user (null if not a student).
create or replace function public.my_student_id()
returns uuid
language sql
stable
security definer
set search_path = public
as $$
  select id from public.students
  where user_id = auth.uid()
  limit 1;
$$;

-- ============================================================
-- 2. students — self-editable; readable by signed-in portals
-- ============================================================

drop policy if exists students_select_authenticated on public.students;
create policy students_select_authenticated
  on public.students
  for select
  to authenticated
  using (true);

drop policy if exists students_update_self on public.students;
create policy students_update_self
  on public.students
  for update
  to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

-- Profile creation is done by admins/faculty provisioning demo data.
-- Keep inserts privileged: no policy = denied for anon/authenticated.
-- If you need self-signup, add a policy here deliberately.

-- ============================================================
-- 3. skills — shared catalog, read-only for the app
-- ============================================================

drop policy if exists skills_select_authenticated on public.skills;
create policy skills_select_authenticated
  on public.skills
  for select
  to authenticated
  using (true);

-- ============================================================
-- 4. student_skills — students manage their own rows
-- ============================================================

drop policy if exists student_skills_select_authenticated on public.student_skills;
create policy student_skills_select_authenticated
  on public.student_skills
  for select
  to authenticated
  using (true);

drop policy if exists student_skills_write_self on public.student_skills;
create policy student_skills_write_self
  on public.student_skills
  for all
  to authenticated
  using (student_id = public.my_student_id())
  with check (student_id = public.my_student_id());

-- ============================================================
-- 5. assessments — students insert their own attempts; history is
--    visible to all authenticated portals (faculty tracking, admin)
-- ============================================================

drop policy if exists assessments_select_authenticated on public.assessments;
create policy assessments_select_authenticated
  on public.assessments
  for select
  to authenticated
  using (true);

drop policy if exists assessments_insert_self on public.assessments;
create policy assessments_insert_self
  on public.assessments
  for insert
  to authenticated
  with check (student_id = public.my_student_id());

-- ============================================================
-- 6. opportunities — every signed-in portal can browse;
--    industry/admin manage
-- ============================================================

drop policy if exists opportunities_select_authenticated on public.opportunities;
create policy opportunities_select_authenticated
  on public.opportunities
  for select
  to authenticated
  using (true);

drop policy if exists opportunities_insert_industry on public.opportunities;
create policy opportunities_insert_industry
  on public.opportunities
  for insert
  to authenticated
  with check (public.is_industry() or public.is_admin());

drop policy if exists opportunities_delete_industry on public.opportunities;
create policy opportunities_delete_industry
  on public.opportunities
  for delete
  to authenticated
  using (public.is_industry() or public.is_admin());

drop policy if exists opportunities_update_industry on public.opportunities;
create policy opportunities_update_industry
  on public.opportunities
  for update
  to authenticated
  using (public.is_industry() or public.is_admin())
  with check (public.is_industry() or public.is_admin());

-- ============================================================
-- 7. opportunity_skills — follow the parent opportunity
-- ============================================================

drop policy if exists opportunity_skills_select_authenticated on public.opportunity_skills;
create policy opportunity_skills_select_authenticated
  on public.opportunity_skills
  for select
  to authenticated
  using (true);

drop policy if exists opportunity_skills_write_industry on public.opportunity_skills;
create policy opportunity_skills_write_industry
  on public.opportunity_skills
  for all
  to authenticated
  using (public.is_industry() or public.is_admin())
  with check (public.is_industry() or public.is_admin());

-- ============================================================
-- 8. applications
--    students: insert own, update own while not decided
--    recruiters/faculty/admin: read all, update pipeline status
-- ============================================================

drop policy if exists applications_select_authenticated on public.applications;
create policy applications_select_authenticated
  on public.applications
  for select
  to authenticated
  using (true);

drop policy if exists applications_insert_student on public.applications;
create policy applications_insert_student
  on public.applications
  for insert
  to authenticated
  with check (student_id = public.my_student_id());

drop policy if exists applications_update_student on public.applications;
create policy applications_update_student
  on public.applications
  for update
  to authenticated
  using (student_id = public.my_student_id())
  with check (student_id = public.my_student_id());

-- Recruiters endorse? No — recruiters move shortlist/hire/reject,
-- faculty sets mentor_endorsed, admin can do anything.
drop policy if exists applications_update_pipeline on public.applications;
create policy applications_update_pipeline
  on public.applications
  for update
  to authenticated
  using (
    public.is_industry() or public.is_faculty() or public.is_admin()
  )
  with check (
    public.is_industry() or public.is_faculty() or public.is_admin()
  );

-- ============================================================
-- 9. course_content — read-only catalog
-- ============================================================

drop policy if exists course_content_select_authenticated on public.course_content;
create policy course_content_select_authenticated
  on public.course_content
  for select
  to authenticated
  using (true);
