-- HireMesh reference schema
-- Inferred from the Next.js queries. Do not run this as a reset on a live DB.

create table if not exists public.students (
  id uuid primary key default gen_random_uuid(),
  user_id uuid unique,
  name text not null,
  email text not null unique,
  phone text,
  degree text,
  specialization text,
  year_of_study integer,
  bio text,
  profile_image text,
  date_of_birth date,
  readiness_score integer
);

create table if not exists public.skills (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  category text,
  description text
);

create table if not exists public.student_skills (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.students (id) on delete cascade,
  skill_id uuid not null references public.skills (id) on delete cascade,
  proficiency integer not null default 0,
  skill_level text,
  verification_status text,
  evidence text,
  unique (student_id, skill_id)
);

create table if not exists public.opportunities (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  company text not null,
  location text,
  opportunity_type text,
  description text,
  posted_by text,
  application_deadline timestamptz,
  created_at timestamptz not null default now()
);

-- Student bookmarks: private "save for later" list per student.
create table if not exists public.saved_opportunities (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.students (id) on delete cascade,
  opportunity_id uuid not null references public.opportunities (id) on delete cascade,
  created_at timestamptz not null default now(),
  unique (student_id, opportunity_id)
);

create table if not exists public.opportunity_skills (
  id uuid primary key default gen_random_uuid(),
  opportunity_id uuid not null references public.opportunities (id) on delete cascade,
  skill_id uuid not null references public.skills (id) on delete cascade,
  required_proficiency integer not null default 0,
  importance integer not null default 1,
  minimum_level text,
  required_level text,
  accept_higher_levels boolean not null default true
);

create table if not exists public.applications (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.students (id) on delete cascade,
  opportunity_id uuid not null references public.opportunities (id) on delete cascade,
  match_score integer,
  status text not null default 'applied',
  faculty_endorsed boolean not null default false,
  faculty_note text,
  faculty_endorsed_at timestamptz,
  recruiter_note text,
  status_updated_at timestamptz,
  updated_at timestamptz not null default now(),
  unique (student_id, opportunity_id)
);

-- Application status vocabulary (see lib/pipeline.ts):
--   applied -> mentor_endorsed -> shortlisted -> hired
--   applied -> rejected
--   applied | mentor_endorsed -> withdrawn (by the student; re-apply allowed)

create table if not exists public.assessments (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.students (id) on delete cascade,
  skill_id uuid references public.skills (id) on delete set null,
  assessment_level text,
  overall_score integer,
  passed boolean,
  created_at timestamptz not null default now()
);

create table if not exists public.course_content (
  id uuid primary key default gen_random_uuid(),
  skill_id uuid not null references public.skills (id) on delete cascade,
  title text not null,
  description text,
  level text,
  content_type text,
  url text
);
