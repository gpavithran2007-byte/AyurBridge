/*
 * Canonical application pipeline.
 *
 * applied          student submitted an application
 * mentor_endorsed  faculty endorsed the application
 * shortlisted      recruiter shortlisted the candidate
 * hired            recruiter selected the candidate
 * rejected         recruiter rejected the application
 * withdrawn        student withdrew the application
 *
 * Withdrawn applications can be re-applied to (the row flips back to
 * applied), so a student is never permanently locked out of a role.
 */
export const PIPELINE_STATUSES = [
  "applied",
  "mentor_endorsed",
  "shortlisted",
  "hired",
  "rejected",
  "withdrawn",
] as const;

export type PipelineStatus = (typeof PIPELINE_STATUSES)[number];

/*
 * Minimum match score required before a student can apply to an
 * opportunity. Shared by the student dashboard (apply gate) and the
 * industry dashboard (eligibility badge).
 */
export const APPLY_MATCH_THRESHOLD = 80;

/*
 * Statuses a student can withdraw from. Once a recruiter has made a
 * decision (shortlisted/hired/rejected) the application is closed.
 */
export const WITHDRAWABLE_STATUSES: PipelineStatus[] = [
  "applied",
  "mentor_endorsed",
];

export type ApplicationRecord = {
  opportunity_id: string;
  status?: string | null;
  faculty_endorsed?: boolean | null;
  faculty_note?: string | null;
  recruiter_note?: string | null;
  status_updated_at?: string | null;
};

export function normalizeStatus(status?: string | null): PipelineStatus {
  const value = (status || "applied").toLowerCase().trim();

  if ((PIPELINE_STATUSES as readonly string[]).includes(value)) {
    return value as PipelineStatus;
  }

  return "applied";
}

export function displayStatus(
  status?: string | null,
  facultyEndorsed?: boolean | null
) {
  const normalized = normalizeStatus(status);

  if (normalized === "rejected") return "Rejected";
  if (normalized === "shortlisted") return "Shortlisted";
  if (normalized === "hired") return "Hired";
  if (normalized === "withdrawn") return "Withdrawn";

  if (normalized === "mentor_endorsed" || facultyEndorsed) {
    return "Mentor endorsed";
  }

  return "Applied";
}

export function statusClassName(status?: string | null) {
  const normalized = normalizeStatus(status);

  if (normalized === "rejected") {
    return "text-red-400 bg-red-500/10 border-red-500/20";
  }

  if (normalized === "hired") {
    return "text-emerald-400 bg-emerald-500/15 border-emerald-500/40";
  }

  if (normalized === "shortlisted") {
    return "text-cyan-400 bg-cyan-500/10 border-cyan-500/20";
  }

  if (normalized === "withdrawn") {
    return "text-slate-400 bg-slate-800/60 border-slate-700";
  }

  if (normalized === "mentor_endorsed") {
    return "text-cyan-400 bg-cyan-500/10 border-cyan-500/20";
  }

  return "text-slate-300 bg-slate-800 border-slate-700";
}

export function canWithdraw(status?: string | null) {
  return WITHDRAWABLE_STATUSES.includes(normalizeStatus(status));
}

/*
 * A status is "decided" once a recruiter has taken a final action —
 * action buttons should hide and the decision is shown read-only.
 */
export function isDecidedStatus(status?: string | null) {
  const normalized = normalizeStatus(status);

  return (
    normalized === "hired" ||
    normalized === "rejected" ||
    normalized === "withdrawn"
  );
}
