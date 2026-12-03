# HireMesh architecture

HireMesh is a role-based campus hiring platform. The UI is a Next.js App Router
application; Supabase is the managed backend for authentication, data, row-level
authorization, and real-time events. Gemini is used only behind a server route.

```mermaid
flowchart LR
  Browser[Browser]
  UI[Next.js frontend\napp/]
  Guard[RoleGate\nUX access guard]
  API[Next.js route handler\n/api/generate-assessment]
  Auth[Supabase Auth]
  DB[(Supabase Postgres\nwith RLS)]
  Realtime[Supabase Realtime]
  AI[Gemini API]

  Browser --> UI
  UI --> Guard
  UI -->|publishable key + user JWT| Auth
  UI -->|publishable key + user JWT| DB
  UI --> Realtime
  UI -->|Bearer access token| API
  API -->|verify token + role| Auth
  API -->|server-only GEMINI_API_KEY| AI
  DB -->|RLS policies + triggers| DB
```

## Frontend layout

| Location | Responsibility |
| --- | --- |
| `app/page.tsx` | Unified sign-in and portal selection. |
| `app/student/` | Skill profile, matching, saved roles, applications, courses, and assessments. |
| `app/faculty/` | Student progress and application endorsement workflow. |
| `app/industry/` | Opportunity management, applicant review, and recruitment decisions. |
| `app/admin/` | Institution-wide analytics. |
| `app/components/RoleGate.tsx` | Client-side session and role UX guard. It is not the security boundary. |
| `lib/pipeline.ts` | Shared application statuses and display/interaction rules. |
| `lib/auth.ts` | Role resolution, bearer-token validation, and AI-route rate limiting. |

## Backend layout

| Layer | Responsibility |
| --- | --- |
| Supabase Auth | Issues the session JWT; user metadata holds non-student roles and industry company ownership. |
| Supabase Postgres | Holds students, skills, opportunities, applications, assessments, course content, and bookmarks. |
| Supabase RLS | Enforces data ownership in the database, including private bookmarks, applicant privacy, and company-owned role management. |
| Database triggers | Keep timestamps current and constrain student application transitions to withdraw/re-apply actions. |
| `app/api/generate-assessment` | Server-only Gemini proxy. It authenticates the bearer token, requires the student role, rate limits callers, validates input, and validates the model response before returning it. |

## Access boundary

The browser contains only Supabase's publishable key. It can call Supabase
directly, but every database call is evaluated with the caller's JWT and the
RLS policies. `GEMINI_API_KEY` is only read in the route handler and must never
be exposed through a `NEXT_PUBLIC_*` variable.

RoleGate improves navigation and messaging. RLS and route-handler token checks
are authoritative, so a user cannot gain access by typing a protected URL or
changing frontend code in their browser.

## Required deployment order

1. Copy `.env.example` to `.env.local` and set real values locally.
2. Apply Supabase migrations in numeric order, including
   `006_secure_data_boundaries.sql`.
3. Ensure each faculty, industry, and admin user has `user_metadata.role`.
   Industry users must also have `user_metadata.company`, exactly matching
   `opportunities.posted_by` for their roles.
4. Run `npm run lint` and `npm run build` from `app/`.

## Operational invariants

- A student can only read and update their own profile, skills, assessments,
  bookmarks, and applications.
- A student may withdraw an active application or re-apply after withdrawal.
- An industry account can update a role or an application only when its company
  owns the role.
- Faculty and administrators retain the institution-wide views needed for
  mentoring and analytics.
- AI assessment generation is authenticated, rate-limited, and output-checked.
