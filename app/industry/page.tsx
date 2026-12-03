"use client";

import React, { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Building2,
  Users,
  BriefcaseBusiness,
  Plus,
  CheckCircle2,
  ArrowUpRight,
  RefreshCw,
  LogOut,
  Trash2,
  X,
} from "lucide-react";
import { supabase } from "../../lib/supabase";
import RoleGate from "../components/RoleGate";
import {
  displayStatus,
  isDecidedStatus,
  normalizeStatus,
  statusClassName,
} from "../../lib/pipeline";

type Opportunity = {
  id: string;
  title: string;
  company: string;
  location: string;
  opportunity_type: string;
  created_at?: string;
  posted_by?: string | null;
  application_deadline?: string | null;
};

type Application = {
  id?: string;
  opportunity_id: string;
  student_id: string;
  match_score: number | null;
  status: string | null;
  recruiter_note?: string | null;
  faculty_endorsed?: boolean | null;
  status_updated_at?: string | null;
};

type DecisionAction = "shortlisted" | "rejected" | "hired";

const APPLICANT_GROUPS = [
  { key: "pending", label: "Pending" },
  { key: "shortlisted", label: "Shortlisted" },
  { key: "decided", label: "Decided" },
  { key: "all", label: "All" },
] as const;

type ApplicantGroup = (typeof APPLICANT_GROUPS)[number]["key"];

type Student = {
  id: string;
  name: string;
  email: string;
  phone: string | null;
  degree: string;
  specialization: string;
  year_of_study: number | null;
};

type Applicant = Application & {
  student: Student | null;
};

export default function IndustryPage() {
  const router = useRouter();

  const [opportunities, setOpportunities] = useState<Opportunity[]>([]);
  const [applications, setApplications] = useState<Application[]>([]);
  const [students, setStudents] = useState<Student[]>([]);

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");

  const [selectedOpportunity, setSelectedOpportunity] =
    useState<Opportunity | null>(null);

  const [loggingOut, setLoggingOut] = useState(false);

  // Applicant decision state
  const [actionBusy, setActionBusy] = useState<string | null>(null);
  const [noteFor, setNoteFor] = useState<string | null>(null);
  const [pendingAction, setPendingAction] = useState<DecisionAction | null>(
    null
  );
  const [noteText, setNoteText] = useState("");
  const [actionError, setActionError] = useState("");

  // Role deletion state
  const [deletingRoleId, setDeletingRoleId] = useState<string | null>(null);

  // Ownership ("My posts" vs "All roles") and applicant modal filters.
  const [ownershipFilter, setOwnershipFilter] = useState<"mine" | "all">(
    "all"
  );
  const [myCompany, setMyCompany] = useState("");
  const [applicantFilter, setApplicantFilter] = useState<ApplicantGroup>(
    "pending"
  );

useEffect(() => {
  loadIndustryData();

  const channel = supabase
    .channel("industry-applications-realtime")
    .on(
      "postgres_changes",
      {
        event: "*",
        schema: "public",
        table: "applications",
      },
      () => {
        console.log("Application changed — refreshing industry dashboard");
        loadIndustryData();
      }
    )
    .subscribe();

  return () => {
    supabase.removeChannel(channel);
  };
}, []);

  async function loadIndustryData() {
    setLoading(true);
    setLoadError("");

    try {
      // ---------------------------------------------------------
      // 1. LOAD OPPORTUNITIES
      // ---------------------------------------------------------

      const {
        data: opportunityData,
        error: opportunityError,
      } = await supabase
        .from("opportunities")
        .select(
          "id, title, company, location, opportunity_type, created_at, posted_by, application_deadline"
        )
        .order("created_at", { ascending: false });

      if (opportunityError) {
        throw opportunityError;
      }

      // Who am I? Used to scope "My posts" (ownership via company).
      const { data: userData } = await supabase.auth.getUser();
      setMyCompany(
        (userData.user?.user_metadata?.company as string | undefined) || ""
      );

      const loadedOpportunities = opportunityData || [];
      setOpportunities(loadedOpportunities);

      // ---------------------------------------------------------
      // 2. LOAD APPLICATIONS
      // ---------------------------------------------------------

      const opportunityIds = loadedOpportunities.map(
        (opportunity) => opportunity.id
      );

      if (opportunityIds.length === 0) {
        setApplications([]);
        setStudents([]);
        setLoading(false);
        return;
      }

      const {
        data: applicationData,
        error: applicationError,
      } = await supabase
        .from("applications")
        .select(
          "id, opportunity_id, student_id, match_score, status, recruiter_note, faculty_endorsed, status_updated_at"
        )
        .in("opportunity_id", opportunityIds);

      if (applicationError) {
        throw applicationError;
      }

      const loadedApplications = applicationData || [];
      setApplications(loadedApplications);

      // ---------------------------------------------------------
      // 3. LOAD STUDENT DETAILS FOR APPLICANTS
      // ---------------------------------------------------------

      const studentIds = [
        ...new Set(
          loadedApplications.map(
            (application) => application.student_id
          )
        ),
      ];

      if (studentIds.length === 0) {
        setStudents([]);
        setLoading(false);
        return;
      }

      const {
        data: studentData,
        error: studentError,
      } = await supabase
        .from("students")
        .select(
          "id, name, email, phone, degree, specialization, year_of_study"
        )
        .in("id", studentIds);

      if (studentError) {
        throw studentError;
      }

      setStudents(studentData || []);
    } catch (error: any) {
      console.error("Industry dashboard error:", error);

      setLoadError(
        error?.message ||
          "Could not load industry dashboard data."
      );
    } finally {
      setLoading(false);
    }
  }

  /*
   * Applications a recruiter can act on: withdrawn ones are hidden —
   * a student who withdrew disappears from the pipeline entirely.
   */
  const visibleApplications = useMemo(
    () =>
      applications.filter(
        (application) =>
          normalizeStatus(application.status) !== "withdrawn"
      ),
    [applications]
  );

  /* Roles owned by this partner (matched on company metadata/name). */
  const myOpportunities = useMemo(() => {
    if (!myCompany) return [];

    return opportunities.filter(
      (opportunity) =>
        opportunity.posted_by === myCompany ||
        opportunity.company === myCompany
    );
  }, [opportunities, myCompany]);

  const scopedOpportunities = useMemo(
    () =>
      ownershipFilter === "mine"
        ? myOpportunities
        : opportunities,
    [ownershipFilter, myOpportunities, opportunities]
  );

  const scopedOpportunityIds = useMemo(
    () => new Set(scopedOpportunities.map((item) => item.id)),
    [scopedOpportunities]
  );

  const scopedApplications = useMemo(
    () =>
      visibleApplications.filter((application) =>
        scopedOpportunityIds.has(application.opportunity_id)
      ),
    [visibleApplications, scopedOpportunityIds]
  );

  // ---------------------------------------------------------
  // APPLICANTS WITH STUDENT DETAILS
  // ---------------------------------------------------------

  const applicants = useMemo<Applicant[]>(() => {
    return scopedApplications.map((application) => ({
      ...application,
      student:
        students.find(
          (student) => student.id === application.student_id
        ) || null,
    }));
  }, [scopedApplications, students]);

  // ---------------------------------------------------------
  // TOTAL APPLICANTS (scoped to the visible role tab)
  // ---------------------------------------------------------

  const totalApplicants = scopedApplications.length;

  // ---------------------------------------------------------
  // AVERAGE MATCH
  // ---------------------------------------------------------

  const averageMatch = useMemo(() => {
    const validScores = scopedApplications
      .map((application) => application.match_score)
      .filter(
        (score): score is number =>
          typeof score === "number"
      );

    if (validScores.length === 0) {
      return null;
    }

    return Math.round(
      validScores.reduce(
        (total, score) => total + score,
        0
      ) / validScores.length
    );
  }, [scopedApplications]);

  // ---------------------------------------------------------
  // APPLICANTS FOR A SPECIFIC ROLE (optionally by status group)
  // ---------------------------------------------------------

  function statusInGroup(
    status: string | null,
    group: ApplicantGroup
  ) {
    const normalized = normalizeStatus(status);

    if (group === "pending") {
      return (
        normalized === "applied" || normalized === "mentor_endorsed"
      );
    }

    if (group === "shortlisted") {
      return normalized === "shortlisted";
    }

    if (group === "decided") {
      return normalized === "hired" || normalized === "rejected";
    }

    return true;
  }

  function getApplicantsForOpportunity(
    opportunityId: string,
    group: ApplicantGroup = "all"
  ) {
    return applicants
      .filter(
        (application) =>
          application.opportunity_id === opportunityId &&
          statusInGroup(application.status, group)
      )
      .sort(
        (a, b) =>
          (b.match_score || 0) -
          (a.match_score || 0)
      );
  }

  // ---------------------------------------------------------
  // OPEN THE APPLICANTS MODAL (resets its status tab)
  // ---------------------------------------------------------

  function openApplicants(opportunity: Opportunity) {
    setSelectedOpportunity(opportunity);
    setApplicantFilter("pending");
  }

  // ---------------------------------------------------------
  // LOGOUT
  // ---------------------------------------------------------

  async function logout() {
    setLoggingOut(true);

    try {
      await supabase.auth.signOut();
    } finally {
      // The unified login lives at "/"; /login just redirects there.
      window.location.href = "/";
    }
  }

  // ---------------------------------------------------------
  // APPLICANT DECISIONS
  // ---------------------------------------------------------

  function applicationKey(application: Application) {
    return `${application.student_id}:${application.opportunity_id}`;
  }

  function openDecision(
    application: Application,
    action: DecisionAction
  ) {
    setNoteFor(applicationKey(application));
    setPendingAction(action);
    setNoteText(application.recruiter_note || "");
    setActionError("");
  }

  function cancelDecision() {
    setNoteFor(null);
    setPendingAction(null);
    setNoteText("");
    setActionError("");
  }

  async function confirmDecision(application: Application) {
    if (!pendingAction) return;

    const nextStatus = pendingAction;
    const note = noteText.trim().slice(0, 280) || null;
    const statusUpdatedAt = new Date().toISOString();

    setActionBusy(applicationKey(application));
    setActionError("");

    try {
      const { error: updateError } = await supabase
        .from("applications")
        .update({
          status: nextStatus,
          recruiter_note: note,
          status_updated_at: statusUpdatedAt,
        })
        .eq("student_id", application.student_id)
        .eq("opportunity_id", application.opportunity_id);

      if (updateError) {
        throw updateError;
      }

      setApplications((current) =>
        current.map((item) =>
          item.student_id === application.student_id &&
          item.opportunity_id === application.opportunity_id
            ? {
                ...item,
                status: nextStatus,
                recruiter_note: note,
                status_updated_at: statusUpdatedAt,
              }
            : item
        )
      );

      cancelDecision();
    } catch (err: any) {
      console.error(err);
      setActionError(err?.message || "Could not update the applicant.");
    } finally {
      setActionBusy(null);
    }
  }

  async function clearRecruiterNote(application: Application) {
    setActionBusy(applicationKey(application));
    setActionError("");

    try {
      const { error: updateError } = await supabase
        .from("applications")
        .update({ recruiter_note: null })
        .eq("student_id", application.student_id)
        .eq("opportunity_id", application.opportunity_id);

      if (updateError) {
        throw updateError;
      }

      setApplications((current) =>
        current.map((item) =>
          item.student_id === application.student_id &&
          item.opportunity_id === application.opportunity_id
            ? { ...item, recruiter_note: null }
            : item
        )
      );
      setNoteText("");
    } catch (err: any) {
      console.error(err);
      setActionError(err?.message || "Could not clear the recruiter note.");
    } finally {
      setActionBusy(null);
    }
  }

  async function resetDecision(application: Application) {
    setActionBusy(applicationKey(application));
    setActionError("");

    try {
      const { error: updateError } = await supabase
        .from("applications")
        .update({ status: "applied", recruiter_note: null })
        .eq("student_id", application.student_id)
        .eq("opportunity_id", application.opportunity_id);

      if (updateError) {
        throw updateError;
      }

      setApplications((current) =>
        current.map((item) =>
          item.student_id === application.student_id &&
          item.opportunity_id === application.opportunity_id
            ? { ...item, status: "applied", recruiter_note: null }
            : item
        )
      );
    } catch (err: any) {
      console.error(err);
      setActionError(err?.message || "Could not reset the applicant.");
    } finally {
      setActionBusy(null);
    }
  }

  // ---------------------------------------------------------
  // DELETE ROLE
  // ---------------------------------------------------------

  async function deleteOpportunity(opportunity: Opportunity) {
    const confirmed = window.confirm(
      `Delete "${opportunity.title}"? All of its applications will be removed. This cannot be undone.`
    );

    if (!confirmed) return;

    setDeletingRoleId(opportunity.id);
    setLoadError("");

    try {
      const { error: deleteError } = await supabase
        .from("opportunities")
        .delete()
        .eq("id", opportunity.id);

      if (deleteError) {
        throw deleteError;
      }

      setOpportunities((current) =>
        current.filter((item) => item.id !== opportunity.id)
      );
      setApplications((current) =>
        current.filter(
          (item) => item.opportunity_id !== opportunity.id
        )
      );

      if (selectedOpportunity?.id === opportunity.id) {
        setSelectedOpportunity(null);
      }
    } catch (err: any) {
      console.error(err);
      setLoadError(err?.message || "Could not delete the role.");
    } finally {
      setDeletingRoleId(null);
    }
  }

  function decisionButtons(application: Application) {
    const decided = isDecidedStatus(application.status);
    const busy = actionBusy === applicationKey(application);
    const noteOpen = noteFor === applicationKey(application);

    return (
      <div className="w-full mt-3">
        {decided ? (
          <button
            type="button"
            onClick={() => resetDecision(application)}
            disabled={busy}
            className="text-xs text-slate-400 hover:text-white border border-slate-700 hover:border-slate-500 px-3 py-1.5 rounded-lg transition disabled:opacity-50"
          >
            {busy ? "..." : "Undo decision"}
          </button>
        ) : (
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => openDecision(application, "shortlisted")}
              disabled={busy}
              className="text-xs px-3 py-1.5 rounded-lg bg-cyan-500/10 border border-cyan-500/30 text-cyan-300 hover:bg-cyan-500/20 transition disabled:opacity-50"
            >
              Shortlist
            </button>

            <button
              type="button"
              onClick={() => openDecision(application, "hired")}
              disabled={busy}
              className="text-xs px-3 py-1.5 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 hover:bg-emerald-500/20 transition disabled:opacity-50"
            >
              Hire
            </button>

            <button
              type="button"
              onClick={() => openDecision(application, "rejected")}
              disabled={busy}
              className="text-xs px-3 py-1.5 rounded-lg bg-red-500/10 border border-red-500/30 text-red-300 hover:bg-red-500/20 transition disabled:opacity-50"
            >
              Reject
            </button>
          </div>
        )}

        {noteOpen && pendingAction && (
          <div className="mt-3 bg-slate-900 border border-slate-700 rounded-xl p-3">
            <p className="text-xs font-semibold text-slate-300">
              {pendingAction === "shortlisted" &&
                "Shortlist with an optional note"}
              {pendingAction === "hired" && "Hire with an optional note"}
              {pendingAction === "rejected" &&
                "Reject with an optional note"}
            </p>

            <textarea
              value={noteText}
              onChange={(event) => setNoteText(event.target.value)}
              maxLength={280}
              rows={2}
              placeholder="Visible to the student (optional)"
              className="w-full mt-2 bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-xs outline-none focus:border-emerald-500/60 resize-none"
            />

            <div className="flex items-center justify-between mt-2">
              <span className="text-[10px] text-slate-500">
                {noteText.length}/280
              </span>

              {application.recruiter_note && (
                <button
                  type="button"
                  onClick={() => clearRecruiterNote(application)}
                  disabled={busy}
                  className="flex items-center gap-1 text-[10px] text-slate-500 hover:text-red-300 transition disabled:opacity-50"
                >
                  <Trash2 className="h-3 w-3" />
                  Clear note
                </button>
              )}

              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={cancelDecision}
                  className="text-xs px-3 py-1.5 rounded-lg text-slate-400 hover:text-white"
                >
                  Cancel
                </button>

                <button
                  type="button"
                  onClick={() => confirmDecision(application)}
                  disabled={busy}
                  className={`text-xs px-3 py-1.5 rounded-lg font-semibold disabled:opacity-50 ${
                    pendingAction === "rejected"
                      ? "bg-red-500 hover:bg-red-400 text-slate-950"
                      : "bg-emerald-500 hover:bg-emerald-400 text-slate-950"
                  }`}
                >
                  {busy
                    ? "Saving..."
                    : pendingAction === "shortlisted"
                      ? "Confirm shortlist"
                      : pendingAction === "hired"
                        ? "Confirm hire"
                        : "Confirm rejection"}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  return (
    <RoleGate allowed={["industry"]} portalLabel="industry">
    <main className="min-h-screen bg-slate-950 text-slate-100">

      {/* =====================================================
          HEADER
      ====================================================== */}

      <header className="border-b border-slate-800 bg-slate-950/95 sticky top-0 z-20 backdrop-blur">
        <div className="max-w-7xl mx-auto px-6 py-4 flex items-center justify-between">

          <div className="flex items-center gap-3">

            <div className="h-10 w-10 rounded-xl bg-emerald-500 flex items-center justify-center">
              <Building2 className="h-5 w-5 text-slate-950" />
            </div>

            <div>
              <h1 className="font-bold text-xl">
                Hire
                <span className="text-emerald-400">
                  Mesh
                </span>
              </h1>

              <p className="text-[10px] text-slate-500 uppercase tracking-widest">
                Industry Portal
              </p>
            </div>

          </div>

          <div className="hidden sm:flex items-center gap-6 text-sm text-slate-400">

            <button
              onClick={() => router.push("/industry")}
              className="text-emerald-400"
            >
              Recruiter Dashboard
            </button>

            <button
              onClick={() =>
                document
                  .getElementById("roles")
                  ?.scrollIntoView({
                    behavior: "smooth",
                  })
              }
              className="hover:text-white"
            >
              Roles
            </button>

            <button
              onClick={() =>
                document
                  .getElementById("applicants")
                  ?.scrollIntoView({
                    behavior: "smooth",
                  })
              }
              className="hover:text-white"
            >
              Candidates
            </button>

            <button
              onClick={logout}
              disabled={loggingOut}
              className="flex items-center gap-2 hover:text-red-400 transition"
            >
              <LogOut className="h-4 w-4" />
              {loggingOut ? "Logging out..." : "Logout"}
            </button>

          </div>

        </div>
      </header>

      <div className="max-w-7xl mx-auto px-6 py-8">

        {/* =====================================================
            HEADING
        ====================================================== */}

        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-8">

          <div>
            <p className="text-emerald-400 text-xs uppercase tracking-widest font-semibold">
              Industry Partner
            </p>

            <h2 className="text-3xl font-bold mt-2">
              Talent & Collaboration Console
            </h2>

            <p className="text-slate-400 mt-2">
              Discover verified talent using
              competency-based matching.
            </p>
          </div>

          <div className="flex gap-3">

            <button
              onClick={loadIndustryData}
              className="flex items-center justify-center gap-2 bg-slate-800 hover:bg-slate-700 text-slate-200 font-semibold px-4 py-3 rounded-xl"
            >
              <RefreshCw className="h-4 w-4" />
              Refresh
            </button>

            <button
              onClick={() => router.push("/industry/post")}
              className="flex items-center justify-center gap-2 bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold px-5 py-3 rounded-xl"
            >
              <Plus className="h-4 w-4" />
              Post New Role
            </button>

          </div>

        </div>

        {/* =====================================================
            ERROR
        ====================================================== */}

        {loadError && (
          <div className="mb-6 bg-red-500/5 border border-red-500/20 rounded-2xl p-5 text-red-300">
            <p className="font-semibold">
              Could not load industry data
            </p>

            <p className="text-sm mt-1">
              {loadError}
            </p>
          </div>
        )}

        {/* =====================================================
            STATS
        ====================================================== */}

        <div className="grid md:grid-cols-4 gap-4 mb-8">

          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5">
            <BriefcaseBusiness className="h-5 w-5 text-emerald-400 mb-3" />

            <p className="text-2xl font-bold">
              {opportunities.length}
            </p>

            <p className="text-sm text-slate-500">
              Posted Roles
            </p>
          </div>

          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5">
            <Users className="h-5 w-5 text-emerald-400 mb-3" />

            <p className="text-2xl font-bold">
              {totalApplicants}
            </p>

            <p className="text-sm text-slate-500">
              Applicants
            </p>
          </div>

          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5">
            <CheckCircle2 className="h-5 w-5 text-emerald-400 mb-3" />

            <p className="text-2xl font-bold">
              {averageMatch !== null
                ? `${averageMatch}%`
                : "—"}
            </p>

            <p className="text-sm text-slate-500">
              Average Match
            </p>
          </div>

          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5">
            <CheckCircle2 className="h-5 w-5 text-emerald-400 mb-3" />

            <p className="text-2xl font-bold">
              {
                scopedApplications.filter((application) => {
                  const normalized = normalizeStatus(
                    application.status
                  );

                  return (
                    normalized === "shortlisted" ||
                    normalized === "hired"
                  );
                }).length
              }
            </p>

            <p className="text-sm text-slate-500">
              Shortlisted / Hired
            </p>
          </div>

        </div>

        {/* =====================================================
            APPLICANTS SUMMARY
        ====================================================== */}

        <section id="applicants" className="mb-10">

          <div className="mb-5">
            <h3 className="text-xl font-bold">
              Recent Applicants
            </h3>

            <p className="text-sm text-slate-500 mt-1">
              Students who have applied to your opportunities.
            </p>
          </div>

          {loading ? (
            <div className="bg-slate-900 border border-slate-800 rounded-2xl p-8 text-center text-slate-400">
              Loading applicants...
            </div>
          ) : applicants.length === 0 ? (
            <div className="bg-slate-900 border border-slate-800 rounded-2xl p-8 text-center">

              <Users className="h-8 w-8 text-slate-600 mx-auto mb-3" />

              <p className="font-semibold">
                No applications yet
              </p>

              <p className="text-sm text-slate-500 mt-1">
                When a qualified student applies,
                they will appear here.
              </p>

            </div>
          ) : (
            <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-4">

              {applicants
                .slice()
                .sort(
                  (a, b) =>
                    (b.match_score || 0) -
                    (a.match_score || 0)
                )
                .slice(0, 6)
                .map((application) => {

                  const opportunity =
                    opportunities.find(
                      (item) =>
                        item.id ===
                        application.opportunity_id
                    );

                  return (
                    <div
                      key={`${application.opportunity_id}-${application.student_id}`}
                      className="bg-slate-900 border border-slate-800 rounded-2xl p-5"
                    >

                      <div className="flex items-start justify-between gap-3">

                        <div className="flex items-center gap-3">

                          <div className="h-11 w-11 rounded-xl bg-emerald-500/10 border border-emerald-500/20 flex items-center justify-center">
                            <Users className="h-5 w-5 text-emerald-400" />
                          </div>

                          <div>
                            <h4 className="font-bold">
                              {application.student?.name ||
                                "Unknown Student"}
                            </h4>

                            <p className="text-xs text-slate-500">
                              {application.student?.degree ||
                                "Student"}
                            </p>
                          </div>

                        </div>

                        <span className="text-lg font-bold text-emerald-400">
                          {application.match_score ?? 0}%
                        </span>

                      </div>

                      <div className="mt-4">

                        <p className="text-xs text-slate-500 uppercase tracking-wider">
                          Applied For
                        </p>

                        <p className="font-semibold mt-1">
                          {opportunity?.title ||
                            "Opportunity"}
                        </p>

                        <p className="text-xs text-slate-500 mt-1">
                          {opportunity?.company}
                        </p>

                      </div>

                      <div className="flex items-center justify-between mt-4 pt-4 border-t border-slate-800">

                        <span
                          className={`text-xs px-2 py-1 rounded-lg border ${statusClassName(
                            application.status
                          )}`}
                        >
                          {displayStatus(
                            application.status,
                            application.faculty_endorsed
                          )}
                        </span>

                        <button
                          onClick={() => {
                            if (opportunity) {
                              openApplicants(opportunity);
                            }
                          }}
                          className="text-xs text-emerald-400 hover:text-emerald-300 font-semibold"
                        >
                          View Role →
                        </button>

                      </div>

                    </div>
                  );
                })}

            </div>
          )}

        </section>

        {/* =====================================================
            POSTED ROLES
        ====================================================== */}

        <section id="roles">

          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 mb-5">
            <div>
              <h3 className="text-xl font-bold">
                Opportunities
              </h3>

              <p className="text-sm text-slate-500 mt-1">
                Live roles and their applicants.
              </p>
            </div>

            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setOwnershipFilter("mine")}
                className={`px-4 py-2 rounded-xl text-sm font-semibold border transition ${
                  ownershipFilter === "mine"
                    ? "bg-emerald-500/10 border-emerald-500/40 text-emerald-400"
                    : "bg-slate-950 border-slate-800 text-slate-400 hover:text-white"
                }`}
              >
                My posts ({myOpportunities.length})
              </button>

              <button
                type="button"
                onClick={() => setOwnershipFilter("all")}
                className={`px-4 py-2 rounded-xl text-sm font-semibold border transition ${
                  ownershipFilter === "all"
                    ? "bg-emerald-500/10 border-emerald-500/40 text-emerald-400"
                    : "bg-slate-950 border-slate-800 text-slate-400 hover:text-white"
                }`}
              >
                All roles ({opportunities.length})
              </button>
            </div>
          </div>

          {ownershipFilter === "mine" &&
            !loading &&
            opportunities.length > 0 &&
            myOpportunities.length === 0 && (
              <div className="mb-5 bg-amber-500/5 border border-amber-500/20 rounded-2xl p-4 text-sm text-amber-300">
                No roles matched your company account. Ownership is matched on
                your account's <code>company</code> metadata — set it in
                Supabase (Authentication → Users → Raw user metadata:{" "}
                {`{"company": "YourCompany"}`}) or make sure the company
                name matches your postings.
              </div>
            )}

          {loading && (
            <div className="bg-slate-900 border border-slate-800 rounded-2xl p-8 text-center text-slate-400">
              Loading opportunities...
            </div>
          )}

          {!loading &&
            !loadError &&
            scopedOpportunities.length === 0 && (
              <div className="bg-slate-900 border border-slate-800 rounded-2xl p-8 text-center">

                <BriefcaseBusiness className="h-8 w-8 text-slate-600 mx-auto mb-3" />

                <p className="font-semibold">
                  No opportunities posted yet
                </p>

                <p className="text-sm text-slate-500 mt-1">
                  Create your first job or internship
                  to start matching with students.
                </p>

              </div>
            )}

          {!loading &&
            scopedOpportunities.length > 0 && (

              <div className="grid lg:grid-cols-3 gap-5">

                {scopedOpportunities.map((opportunity) => {

                  const roleApplicants =
                    getApplicantsForOpportunity(
                      opportunity.id
                    );

                  return (
                    <div
                      key={opportunity.id}
                      className="bg-slate-900 border border-slate-800 rounded-2xl p-5"
                    >

                      <div className="flex justify-between items-start">

                        {opportunity.application_deadline &&
                        new Date(opportunity.application_deadline).getTime() <
                          Date.now() ? (
                          <span className="text-xs text-red-400 bg-red-500/10 px-2 py-1 rounded-lg">
                            Closed
                          </span>
                        ) : (
                          <span className="text-xs text-emerald-400 bg-emerald-500/10 px-2 py-1 rounded-lg">
                            Active
                          </span>
                        )}

                        <ArrowUpRight className="h-4 w-4 text-slate-500" />

                      </div>

                      <h4 className="font-bold text-lg mt-5">
                        {opportunity.title}
                      </h4>

                      <p className="text-sm text-slate-400 mt-1">
                        {opportunity.company}
                      </p>

                      <p className="text-sm text-slate-500 mt-1">
                        {opportunity.location}
                      </p>

                      <div className="flex gap-2 mt-4">

                        <span className="text-xs px-2 py-1 rounded-lg bg-slate-800 text-slate-300">
                          {opportunity.opportunity_type}
                        </span>

                      </div>

                      {/* APPLICANT COUNT */}

                      <div className="mt-5 bg-slate-950 border border-slate-800 rounded-xl p-4">

                        <div className="flex items-center justify-between">

                          <div className="flex items-center gap-2">
                            <Users className="h-4 w-4 text-emerald-400" />

                            <span className="text-sm font-semibold">
                              Applicants
                            </span>
                          </div>

                          <span className="text-lg font-bold text-emerald-400">
                            {roleApplicants.length}
                          </span>

                        </div>

                        {roleApplicants.length > 0 && (

                          <div className="mt-3 space-y-2">

                            {roleApplicants
                              .slice(0, 3)
                              .map((application) => (

                                <div
                                  key={`${application.student_id}-${application.opportunity_id}`}
                                  className="flex items-center justify-between text-xs"
                                >

                                  <span className="text-slate-300 truncate pr-2">
                                    {application.student?.name ||
                                      "Unknown Student"}
                                  </span>

                                  <span className="text-emerald-400 font-semibold">
                                    {application.match_score ?? 0}%
                                  </span>

                                </div>

                              ))}

                            {roleApplicants.length > 3 && (
                              <p className="text-[11px] text-slate-500 pt-1">
                                +{" "}
                                {roleApplicants.length - 3}{" "}
                                more applicants
                              </p>
                            )}

                          </div>

                        )}

                        {roleApplicants.length === 0 && (
                          <p className="text-xs text-slate-500 mt-2">
                            No students have applied yet.
                          </p>
                        )}

                      </div>

                      {/* ROLE ACTIONS */}

                      <button
                        onClick={() =>
                          openApplicants(opportunity)
                        }
                        className="w-full mt-4 bg-emerald-500/10 hover:bg-emerald-500/20 border border-emerald-500/20 text-emerald-400 py-2.5 rounded-xl text-sm font-semibold"
                      >
                        View Applicants
                      </button>

                      <button
                        onClick={() =>
                          router.push(
                            `/industry/post?id=${opportunity.id}`
                          )
                        }
                        className="w-full mt-2 bg-slate-800 hover:bg-slate-700 py-2.5 rounded-xl text-sm font-semibold"
                      >
                        Edit Role
                      </button>

                      <button
                        type="button"
                        onClick={() => deleteOpportunity(opportunity)}
                        disabled={deletingRoleId === opportunity.id}
                        className="w-full mt-2 bg-red-500/5 hover:bg-red-500/15 border border-red-500/20 text-red-300/80 hover:text-red-300 py-2.5 rounded-xl text-xs font-semibold transition disabled:opacity-50"
                      >
                        {deletingRoleId === opportunity.id ? (
                          "Deleting..."
                        ) : (
                          <span className="flex items-center justify-center gap-2">
                            <Trash2 className="h-3.5 w-3.5" />
                            Delete Role
                          </span>
                        )}
                      </button>

                    </div>
                  );
                })}

              </div>
            )}

        </section>

      </div>

      {/* =====================================================
          APPLICANTS MODAL
      ====================================================== */}

      {selectedOpportunity && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-5">

          <div className="w-full max-w-3xl max-h-[85vh] overflow-y-auto bg-slate-900 border border-slate-700 rounded-2xl">

            <div className="sticky top-0 bg-slate-900 border-b border-slate-800 p-5 flex items-start justify-between">

              <div>
                <p className="text-xs text-emerald-400 uppercase tracking-widest font-semibold">
                  Applicants
                </p>

                <h3 className="text-2xl font-bold mt-1">
                  {selectedOpportunity.title}
                </h3>

                <p className="text-sm text-slate-400 mt-1">
                  {selectedOpportunity.company}
                </p>
              </div>

              <button
                onClick={() =>
                  setSelectedOpportunity(null)
                }
                className="h-9 w-9 rounded-lg bg-slate-800 hover:bg-slate-700 flex items-center justify-center"
              >
                <X className="h-5 w-5" />
              </button>

            </div>

            <div className="p-5">

              {/* Applicant status tabs */}
              <div className="flex flex-wrap gap-2 mb-4">
                {APPLICANT_GROUPS.map((group) => {
                  const count = getApplicantsForOpportunity(
                    selectedOpportunity.id,
                    group.key
                  ).length;

                  return (
                    <button
                      key={group.key}
                      type="button"
                      onClick={() => setApplicantFilter(group.key)}
                      className={`text-xs px-3 py-1.5 rounded-lg border transition ${
                        applicantFilter === group.key
                          ? "bg-emerald-500/10 border-emerald-500/40 text-emerald-400"
                          : "bg-slate-950 border-slate-800 text-slate-400 hover:text-white"
                      }`}
                    >
                      {group.label} ({count})
                    </button>
                  );
                })}
              </div>

              {getApplicantsForOpportunity(
                selectedOpportunity.id,
                applicantFilter
              ).length === 0 ? (

                <div className="text-center py-10">

                  <Users className="h-9 w-9 text-slate-600 mx-auto" />

                  <p className="font-semibold mt-3">
                    No applications yet
                  </p>

                  <p className="text-sm text-slate-500 mt-1">
                    Qualified students will appear here
                    when they apply.
                  </p>

                </div>

              ) : (

                <div className="space-y-3">

                  {getApplicantsForOpportunity(
                    selectedOpportunity.id,
                    applicantFilter
                  ).map((application) => (

                    <div
                      key={`${application.student_id}-${application.opportunity_id}`}
                      className="bg-slate-950 border border-slate-800 rounded-xl p-4"
                    >

                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">

                        <div className="flex items-center gap-3">

                          <div className="h-12 w-12 rounded-xl bg-emerald-500/10 border border-emerald-500/20 flex items-center justify-center">
                            <Users className="h-5 w-5 text-emerald-400" />
                          </div>

                          <div>
                            <h4 className="font-bold">
                              {application.student?.name ||
                                "Unknown Student"}
                            </h4>

                            <p className="text-sm text-slate-400">
                              {application.student?.degree}
                              {application.student?.specialization
                                ? ` • ${application.student.specialization}`
                                : ""}
                            </p>

                            <p className="text-xs text-slate-500 mt-1">
                              {application.student?.email}
                            </p>
                          </div>

                        </div>

                        <div className="sm:text-right">

                          <p className="text-2xl font-bold text-emerald-400">
                            {application.match_score ?? 0}%
                          </p>

                          <p className="text-[10px] text-slate-500 uppercase tracking-widest">
                            Skill Match
                          </p>

                          <span
                            className={`inline-block mt-2 text-xs px-2 py-1 rounded-lg border ${statusClassName(
                              application.status
                            )}`}
                          >
                            {displayStatus(
                              application.status,
                              application.faculty_endorsed
                            )}
                          </span>

                        </div>

                      </div>

                      {decisionButtons(application)}

                      {actionError && (
                        <p className="mt-2 text-xs text-red-300 bg-red-500/10 border border-red-500/20 rounded-lg px-3 py-2">
                          {actionError}
                        </p>
                      )}

                    </div>

                  ))}

                </div>

              )}

            </div>

          </div>

        </div>
      )}

    </main>
    </RoleGate>
  );
}
