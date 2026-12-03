# HireMesh Supabase

This app talks to a hosted Supabase project. There was no `supabase/` folder in the repo before, so this directory is the schema source of truth going forward.

## Apply the pipeline migrations

1. Open the Supabase SQL editor for the project in `.env.local`.
2. Run [`migrations/001_hiremesh_pipeline.sql`](migrations/001_hiremesh_pipeline.sql) (pipeline columns + indexes).
3. Run [`migrations/002_normalize_skill_levels.sql`](migrations/002_normalize_skill_levels.sql) (translates legacy `level1..level5` values to `beginner/intermediate/advanced/expert`).
4. Run [`migrations/003_recruiter_pipeline.sql`](migrations/003_recruiter_pipeline.sql) (recruiter note + status timestamp on applications, `posted_by` on opportunities).
5. Run [`migrations/004_rls_policies.sql`](migrations/004_rls_policies.sql) (**Row Level Security — required before real users**).
6. Run [`migrations/005_deadlines_saved_ownership.sql`](migrations/005_deadlines_saved_ownership.sql) (application deadlines, saved-role bookmarks, per-partner ownership on edit/delete).
7. Keep existing tables. All migrations are additive: they do not drop data.

### RLS + role metadata

Migration 004 locks every table down at the database level. Its policies
recognize roles from `user_metadata.role` (or the `students.user_id` link
for students). If your faculty / industry / admin accounts rely only on
the demo email prefix (`faculty@...`, `industry@...`, `admin@...`), set
their raw user metadata in the Supabase dashboard
(Authentication → Users → Edit → Raw user metadata):

```json
{ "role": "faculty" }
```

otherwise those accounts will be blocked from recruiter/faculty actions
after RLS is enabled.

### Recruiter ownership (migration 005)

For an industry account to manage **only its own postings** (edit/delete,
"My posts" tab), set a `company` metadata value that matches the company
name used when posting:

```json
{ "role": "industry", "company": "TCS" }
```

Without it, the account can still post and browse all roles but ownership
matching falls back to the company name typed into the post form.

[`schema.sql`](schema.sql) documents the tables the Next.js app already uses, inferred from the current queries. Use it only as a reference, not as a wipe-and-recreate script on a database that already has data.
