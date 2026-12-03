"use client";

import React, { useEffect, useState } from "react";
import { ShieldAlert, LogOut } from "lucide-react";
import { useRouter } from "next/navigation";
import { supabase } from "../../lib/supabase";
import { requireRole, type Role } from "../../lib/auth";

type RoleGateProps = {
  allowed: Role[];
  portalLabel: string;
  /** Optional extra loader once access is granted. Pages usually load
   * their own data on mount, which only happens after the gate passes. */
  onAllowed?: (userId: string, email: string) => void | Promise<void>;
  children: React.ReactNode;
};

/**
 * Client-side route guard. Verifies the session and the portal role before
 * the page's data loader runs, and renders a blocked screen otherwise.
 *
 * Note: client guards shape the UX. The authoritative enforcement is the
 * database-level RLS (migration 004) — apply that migration on Supabase.
 */
export default function RoleGate({
  allowed,
  portalLabel,
  onAllowed,
  children,
}: RoleGateProps) {
  const router = useRouter();
  const [state, setState] = useState<"checking" | "allowed" | "blocked">(
    "checking"
  );
  const [message, setMessage] = useState("");

  useEffect(() => {
    let cancelled = false;

    (async () => {
      const result = await requireRole(allowed);

      if (cancelled) return;

      if (!result.ok) {
        setMessage(result.message);
        setState("blocked");
        return;
      }

      setState("allowed");

      if (onAllowed) {
        try {
          await onAllowed(result.userId, result.email);
        } catch (error: unknown) {
          console.error(`${portalLabel} loader failed:`, error);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function signOut() {
    await supabase.auth.signOut();
    // The unified login lives at "/"; /login just redirects there.
    router.replace("/");
  }

  if (state === "checking") {
    return (
      <main className="min-h-screen bg-slate-950 text-slate-100 flex items-center justify-center">
        <div className="flex items-center gap-3 text-emerald-400">
          <div className="h-5 w-5 border-2 border-emerald-400 border-t-transparent rounded-full animate-spin" />
          Verifying access...
        </div>
      </main>
    );
  }

  if (state === "blocked") {
    return (
      <main className="min-h-screen bg-slate-950 text-slate-100 flex items-center justify-center p-6">
        <div className="max-w-lg w-full bg-slate-900 border border-red-500/30 rounded-2xl p-8 text-center">
          <div className="h-14 w-14 rounded-2xl bg-red-500/10 border border-red-500/20 flex items-center justify-center mx-auto">
            <ShieldAlert className="h-7 w-7 text-red-400" />
          </div>

          <h1 className="text-xl font-bold mt-5">Access restricted</h1>
          <p className="text-sm text-slate-400 mt-2">{message}</p>

          <p className="text-xs text-slate-500 mt-4">
            Signed in as <span className="text-slate-300">{portalLabel}</span>{" "}
            portal account — this area requires{" "}
            <span className="text-slate-300">{allowed.join(" / ")}</span>{" "}
            access.
          </p>

          <div className="flex flex-col sm:flex-row gap-3 mt-7">
            <button
              type="button"
              onClick={signOut}
              className="flex-1 flex items-center justify-center gap-2 bg-emerald-500 hover:bg-emerald-400 text-slate-950 py-3 rounded-xl font-bold"
            >
              <LogOut className="h-4 w-4" />
              Switch Account
            </button>

            <button
              type="button"
              onClick={() => window.history.back()}
              className="flex-1 bg-slate-800 hover:bg-slate-700 py-3 rounded-xl font-semibold"
            >
              Go Back
            </button>
          </div>
        </div>
      </main>
    );
  }

  return <>{children}</>;
}
