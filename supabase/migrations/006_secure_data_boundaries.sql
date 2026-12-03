-- HireMesh: secure data boundaries and application workflow
--
-- Run after migrations 001-005. This migration replaces broad, portal-wide
-- access with ownership-aware policies. It is additive/idempotent and does
-- not delete production data.

-- ============================================================
-- 1. Request helpers
-- ============================================================

create or replace function public.hiremesh_company()
returns text
language sql
stable
security definer
set search_path = public
as $$
  select nullif(
    current_setting('request.jwt.claims', true)::json
      -> 'user_metadata' ->> 'company',
    ''
  );
$$;

create or replace function public.owns_opportunity(target_opportunity_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.is_admin() or exists (
    select 1
    from public.opportunities opportunity
    where opportunity.id = target_opportunity_id
      and public.is_industry()
      and public.hiremesh_company() is not null
      and opportunity.posted_by = public.hiremesh_company()
  );
$$;

-- ============================================================
-- 2. Opportunities: only the posting company can change its rows
-- ============================================================

drop policy if exists opportunities_insert_industry on public.opportunities;
drop policy if exists opportunities_delete_own on public.opportunities;
drop policy if exists opportunities_update_own on public.opportunities;

create policy opportunities_insert_owned
  on public.opportunities
  for insert
  to authenticated
  with check (
    public.is_admin()
    or (
      public.is_industry()
      and public.hiremesh_company() is not null
      and posted_by = public.hiremesh_company()
    )
  );

create policy opportunities_update_owned
  on public.opportunities
  for update
  to authenticated
  using (public.owns_opportunity(id))
  with check (
    public.is_admin()
    or (
      public.is_industry()
      and public.hiremesh_company() is not null
      and posted_by = public.hiremesh_company()
    )
  );

create policy opportunities_delete_owned
  on public.opportunities
  for delete
  to authenticated
  using (public.owns_opportunity(id));

-- ============================================================
-- 3. Applications: protect applicant privacy and recruiter ownership
-- ============================================================

drop policy if exists applications_select_authenticated on public.applications;
drop policy if exists applications_update_pipeline on public.applications;
drop policy if exists applications_update_student on public.applications;

create policy applications_select_relevant
  on public.applications
  for select
  to authenticated
  using (
    student_id = public.my_student_id()
    or public.is_faculty()
    or public.is_admin()
    or public.owns_opportunity(opportunity_id)
  );

create policy applications_update_student
  on public.applications
  for update
  to authenticated
  using (student_id = public.my_student_id())
  with check (student_id = public.my_student_id());

create policy applications_update_faculty
  on public.applications
  for update
  to authenticated
  using (public.is_faculty() or public.is_admin())
  with check (public.is_faculty() or public.is_admin());

create policy applications_update_recruiter
  on public.applications
  for update
  to authenticated
  using (public.owns_opportunity(opportunity_id))
  with check (public.owns_opportunity(opportunity_id));

-- Students may only withdraw an active application or re-apply after a
-- withdrawal. Recruiters and faculty retain their respective workflow actions.
create or replace function public.enforce_application_student_transition()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if public.is_student() and old.student_id = public.my_student_id() then
    if old.status in ('applied', 'mentor_endorsed')
       and new.status = 'withdrawn' then
      return new;
    end if;

    if old.status = 'withdrawn' and new.status = 'applied'
       and new.faculty_endorsed = false
       and new.faculty_note is null
       and new.recruiter_note is null then
      return new;
    end if;

    raise exception 'Students may only withdraw an active application or re-apply after withdrawal';
  end if;

  return new;
end;
$$;

drop trigger if exists applications_enforce_student_transition on public.applications;
create trigger applications_enforce_student_transition
before update on public.applications
for each row
execute function public.enforce_application_student_transition();

-- ============================================================
-- 4. Student records: do not expose a full cohort to every login
-- ============================================================

drop policy if exists students_select_authenticated on public.students;
create policy students_select_relevant
  on public.students
  for select
  to authenticated
  using (
    user_id = auth.uid()
    or public.is_faculty()
    or public.is_admin()
    or exists (
      select 1
      from public.applications application
      where application.student_id = students.id
        and public.owns_opportunity(application.opportunity_id)
    )
  );

drop policy if exists student_skills_select_authenticated on public.student_skills;
create policy student_skills_select_relevant
  on public.student_skills
  for select
  to authenticated
  using (
    student_id = public.my_student_id()
    or public.is_faculty()
    or public.is_admin()
    or exists (
      select 1
      from public.applications application
      where application.student_id = student_skills.student_id
        and public.owns_opportunity(application.opportunity_id)
    )
  );

drop policy if exists assessments_select_authenticated on public.assessments;
create policy assessments_select_relevant
  on public.assessments
  for select
  to authenticated
  using (
    student_id = public.my_student_id()
    or public.is_faculty()
    or public.is_admin()
  );
