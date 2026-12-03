import { supabase } from "./supabase";

export type Role = "student" | "faculty" | "industry" | "admin";

export type AuthGateResult =
  | { ok: true; userId: string; email: string; role: Role }
  | { ok: false; status: 401 | 403; message: string };

const ROLES: Role[] = ["student", "faculty", "industry", "admin"];

type UserMetadata = Record<string, unknown> | null | undefined;

function roleFromMetadata(metadata: UserMetadata): Role | null {
  const role = metadata?.role;

  return typeof role === "string" && ROLES.includes(role as Role)
    ? (role as Role)
    : null;
}

/**
 * Resolve the portal role of the current session.
 *
 * Order of precedence (mirrors the login page):
 *   1. students.user_id link  -> student
 *   2. user_metadata.role     -> that role
 *   3. demo email local-part  -> that role
 */
export async function resolveRole(
  userId: string,
  email: string,
  metadata?: UserMetadata
): Promise<Role | null> {
  const { data: student } = await supabase
    .from("students")
    .select("id")
    .eq("user_id", userId)
    .maybeSingle();

  if (student) return "student";

  // API routes authenticate a bearer token explicitly. Do not make a second
  // unauthenticated getUser() call there: server-side clients have no browser
  // session, so that used to discard the verified caller's role metadata.
  const resolvedMetadata =
    metadata ?? (await supabase.auth.getUser()).data.user?.user_metadata;
  const metadataRole = roleFromMetadata(resolvedMetadata);

  if (metadataRole) return metadataRole;

  const emailPrefix = email.split("@")[0].toLowerCase();

  if (ROLES.includes(emailPrefix as Role)) return emailPrefix as Role;

  return null;
}

/**
 * Guard for client pages: returns the session user with a resolved role,
 * or null when unauthenticated / wrong role. Callers decide whether to
 * render a blocked screen or redirect.
 */
export async function requireRole(allowed: Role[]): Promise<AuthGateResult> {
  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();

  if (error || !user) {
    return { ok: false, status: 401, message: "You are not logged in." };
  }

  const email = (user.email || "").toLowerCase();
  const role = await resolveRole(user.id, email, user.user_metadata);

  if (!role) {
    return {
      ok: false,
      status: 403,
      message:
        "Your account is not linked to a HireMesh portal. Contact your administrator.",
    };
  }

  if (!allowed.includes(role)) {
    return {
      ok: false,
      status: 403,
      message: `This portal requires ${allowed.join(" / ")} access.`,
    };
  }

  return { ok: true, userId: user.id, email, role };
}

/**
 * Guard for API routes: validates the Authorization header against
 * Supabase Auth (never trust cookies or "logged-in-looking" requests)
 * and optionally enforces the portal role.
 */
export async function requireApiUser(
  request: Request,
  allowed?: Role[]
): Promise<AuthGateResult> {
  const authHeader = request.headers.get("authorization") || "";
  const token = authHeader.startsWith("Bearer ")
    ? authHeader.slice(7).trim()
    : "";

  if (!token) {
    return {
      ok: false,
      status: 401,
      message: "Missing authentication token.",
    };
  }

  const {
    data: { user },
    error,
  } = await supabase.auth.getUser(token);

  if (error || !user) {
    return { ok: false, status: 401, message: "Invalid or expired session." };
  }

  const email = (user.email || "").toLowerCase();

  if (!allowed) {
    return { ok: true, userId: user.id, email, role: "student" };
  }

  const role = await resolveRole(user.id, email, user.user_metadata);

  if (!role || !allowed.includes(role)) {
    return {
      ok: false,
      status: 403,
      message: "You do not have access to this resource.",
    };
  }

  return { ok: true, userId: user.id, email, role };
}

/**
 * Simple in-memory sliding-window rate limiter. Good enough for a single
 * Next.js server instance to stop token-burning abuse of AI routes.
 */
const rateLimitBuckets = new Map<string, number[]>();

export function rateLimit(
  key: string,
  limit: number,
  windowMs: number
): { allowed: boolean; retryAfterSeconds: number } {
  const now = Date.now();
  const bucket = (rateLimitBuckets.get(key) || []).filter(
    (timestamp) => now - timestamp < windowMs
  );

  if (bucket.length >= limit) {
    const oldest = bucket[0];
    return {
      allowed: false,
      retryAfterSeconds: Math.max(1, Math.ceil((windowMs - (now - oldest)) / 1000)),
    };
  }

  bucket.push(now);
  rateLimitBuckets.set(key, bucket);

  // Opportunistic cleanup so the map cannot grow unbounded.
  if (rateLimitBuckets.size > 1000) {
    for (const [bucketKey, timestamps] of rateLimitBuckets) {
      if (timestamps.every((timestamp) => now - timestamp >= windowMs)) {
        rateLimitBuckets.delete(bucketKey);
      }
    }
  }

  return { allowed: true, retryAfterSeconds: 0 };
}
