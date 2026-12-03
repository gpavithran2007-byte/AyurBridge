"use client";
import { useRouter } from "next/navigation";
import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  GraduationCap,
  BriefcaseBusiness,
  CheckCircle2,
  AlertTriangle,
  BookOpen,
  ArrowRight,
  User,
  Mail,
  Phone,
  Building2,
  RefreshCw,
  LogOut,
  Target,
  Award,
  Bookmark,
  BookmarkCheck,
  Search,
  ChevronRight,
  Clock3,
  X,
  Menu,
  Sparkles,
  Send,
  Eye,
  PartyPopper,
  CircleX,
} from "lucide-react";

import { supabase } from "../../lib/supabase";
import RoleGate from "../components/RoleGate";
import {
  APPLY_MATCH_THRESHOLD,
  canWithdraw,
  displayStatus,
  normalizeStatus,
  statusClassName,
  type ApplicationRecord,
} from "../../lib/pipeline";

type Skill = {
  id: string;
  name: string;
  category: string;
  description?: string | null;
};

type StudentSkill = {
  id: string;
  student_id: string;
  skill_id: string;
  proficiency: number;
  verification_status: string;
  skill_level?: string | null;
  evidence?: string | null;
};

type Student = {
  id: string;
  user_id?: string | null;
  name: string;
  email: string;
  phone: string | null;
  degree: string;
  specialization: string;
  year_of_study: number | null;
  bio?: string | null;
  profile_image?: string | null;
  readiness_score?: number | null;
};

type RecentAssessment = {
  id: string;
  skill_id: string | null;
  assessment_level: string | null;
  overall_score: number | null;
  passed: boolean | null;
  created_at: string | null;
};

type OpportunitySkillRow = {
  id: string;
  opportunity_id: string;
  skill_id: string;
  required_proficiency: number;
  importance: number;
  minimum_level?: string | null;
  required_level?: string | null;
  accept_higher_levels?: boolean | null;
};

type Opportunity = {
  id: string;
  title: string;
  company: string;
  location: string;
  opportunity_type: string;
  description?: string | null;
  application_deadline: string | null;
  requirements: {
    skillId: string;
    skillName: string;
    required: number;
    importance: number;
    studentProficiency: number;
    studentSkillLevel: string;
    minimumLevel: string;
    acceptHigherLevels: boolean;
    gap: number;
    levelGap: number;
    levelMet: boolean;
    scoreMet: boolean;
    requirementMet: boolean;
    missingSkill: boolean;
  }[];
  matchScore: number;
  isQualified: boolean;
  upgradeRequired: boolean;
};

function getSkillLevel(score: number) {
  if (score >= 85) return "Expert";
  if (score >= 70) return "Advanced";
  if (score >= 50) return "Intermediate";
  return "Beginner";
}

// Skill level is a separate credential from the numeric proficiency score.
// A 75% Advanced student is NOT the same thing as a 75% Intermediate student.
function normalizeLevel(level?: string | null) {
  const value = (level || "beginner").trim().toLowerCase();

  if (value === "expert") return "expert";
  if (value === "advanced") return "advanced";
  if (value === "intermediate") return "intermediate";
  return "beginner";
}

function levelRank(level?: string | null) {
  const normalized = normalizeLevel(level);

  if (normalized === "expert") return 3;
  if (normalized === "advanced") return 2;
  if (normalized === "intermediate") return 1;
  return 0;
}

function displayLevel(level?: string | null) {
  const normalized = normalizeLevel(level);
  return normalized.charAt(0).toUpperCase() + normalized.slice(1);
}

/*
 * A role whose application_deadline has passed cannot be applied or
 * re-applied to — the industry partner controls the deadline.
 */
function deadlinePassed(
  opportunity: Pick<Opportunity, "application_deadline">
) {
  return Boolean(
    opportunity.application_deadline &&
      new Date(opportunity.application_deadline).getTime() < Date.now()
  );
}

function formatDeadline(iso: string | null) {
  if (!iso) return null;

  const date = new Date(iso);

  if (Number.isNaN(date.getTime())) return null;

  const diffMs = date.getTime() - Date.now();
  const formatted = date.toLocaleDateString(undefined, {
    day: "numeric",
    month: "short",
  });

  if (diffMs < 0) return `Closed ${formatted}`;

  const days = Math.ceil(diffMs / 86_400_000);

  if (days <= 1) return "Closes soon";

  return `Closes ${formatted}`;
}

function getLevelStyle(score: number) {
  if (score >= 85) {
    return "bg-emerald-500/10 text-emerald-400 border-emerald-500/20";
  }

  if (score >= 70) {
    return "bg-cyan-500/10 text-cyan-400 border-cyan-500/20";
  }

  if (score >= 50) {
    return "bg-amber-500/10 text-amber-400 border-amber-500/20";
  }

  return "bg-red-500/10 text-red-400 border-red-500/20";
}

export default function StudentPage() {
    const router = useRouter();
  const [student, setStudent] = useState<Student | null>(null);
  const [skills, setSkills] = useState<Skill[]>([]);
  const [studentSkills, setStudentSkills] = useState<StudentSkill[]>([]);
  const [opportunities, setOpportunities] = useState<Opportunity[]>([]);
  const [applications, setApplications] = useState<ApplicationRecord[]>([]);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [applying, setApplying] = useState<string | null>(null);
  const [withdrawing, setWithdrawing] = useState<string | null>(null);

  // Saved (bookmarked) opportunities + browse filters.
  const [savedIds, setSavedIds] = useState<string[]>([]);
  const [savingOpportunity, setSavingOpportunity] = useState<string | null>(
    null
  );
  const [search, setSearch] = useState("");
  const [typeFilter, setTypeFilter] = useState("all");
  const [openOnly, setOpenOnly] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [recentAssessments, setRecentAssessments] = useState<
    RecentAssessment[]
  >([]);

  // Tracks the loaded student id so realtime events can be filtered to
  // this student's applications only.
  const studentIdRef = useRef<string | null>(null);

  useEffect(() => {
    loadStudentData();

    // Recruiter/faculty decisions should appear without a manual refresh.
    const channel = supabase
      .channel("student-applications-realtime")
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "applications",
        },
        (payload: any) => {
          const row = payload?.new?.student_id
            ? payload.new
            : payload?.old;

          if (
            row?.student_id &&
            studentIdRef.current &&
            row.student_id === studentIdRef.current
          ) {
            loadStudentData();
          }
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, []);

  async function loadStudentData() {
    setLoading(true);
    setError("");

    try {
      // ---------------------------------------------------------
      // 1. GET AUTHENTICATED USER
      // ---------------------------------------------------------

      const {
        data: { user },
        error: authError,
      } = await supabase.auth.getUser();

      if (authError) {
        throw authError;
      }

      if (!user) {
        throw new Error(
          "You are not logged in. Please log in with a student account."
        );
      }

      // ---------------------------------------------------------
      // 2. FIND THE EXACT STUDENT
      //    PRIMARY MATCH = students.user_id
      // ---------------------------------------------------------

      let studentData: Student | null = null;

      const { data: userStudent, error: userStudentError } =
        await supabase
          .from("students")
          .select(
            "id,user_id,name,email,phone,degree,specialization,year_of_study,bio,profile_image,readiness_score"
          )
          .eq("user_id", user.id)
          .maybeSingle();

      if (userStudentError) {
        throw userStudentError;
      }

      studentData = userStudent;

      // ---------------------------------------------------------
      // 3. EMAIL FALLBACK
      //    Only used if user_id isn't connected yet.
      //    This still prevents the "first student" problem.
      // ---------------------------------------------------------

      if (!studentData && user.email) {
        const { data: emailStudent, error: emailStudentError } =
          await supabase
            .from("students")
            .select(
              "id,user_id,name,email,phone,degree,specialization,year_of_study,bio,profile_image,readiness_score"
            )
            .eq("email", user.email)
            .maybeSingle();

        if (emailStudentError) {
          throw emailStudentError;
        }

        studentData = emailStudent;
      }

      if (!studentData) {
        throw new Error(
          `No student profile is connected to ${user.email}. Please connect this auth account to a row in the students table.`
        );
      }

      setStudent(studentData);
      studentIdRef.current = studentData.id;

      // ---------------------------------------------------------
      // 4. LOAD ALL SKILLS
      // ---------------------------------------------------------

      const { data: skillsData, error: skillsError } = await supabase
        .from("skills")
        .select("id,name,category,description")
        .order("name");

      if (skillsError) {
        throw skillsError;
      }

      setSkills(skillsData || []);

      // ---------------------------------------------------------
      // 5. LOAD THIS STUDENT'S SKILLS ONLY
      // ---------------------------------------------------------

      const { data: studentSkillsData, error: studentSkillsError } =
        await supabase
          .from("student_skills")
          .select(
            "id,student_id,skill_id,proficiency,skill_level,verification_status,evidence"
          )
          .eq("student_id", studentData.id);

      if (studentSkillsError) {
        throw studentSkillsError;
      }

      setStudentSkills(studentSkillsData || []);

      // ---------------------------------------------------------
      // 6. LOAD INDUSTRY OPPORTUNITIES
      // ---------------------------------------------------------

      const { data: opportunityData, error: opportunityError } =
        await supabase
          .from("opportunities")
          .select(
            "id,title,company,location,opportunity_type,description,application_deadline"
          )
          .order("created_at", { ascending: false });

      if (opportunityError) {
        throw opportunityError;
      }

      // ---------------------------------------------------------
      // 7. LOAD JOB SKILL REQUIREMENTS
      // ---------------------------------------------------------

      const opportunityIds =
        opportunityData?.map((item) => item.id) || [];

      let opportunitySkillsData: OpportunitySkillRow[] = [];

      if (opportunityIds.length > 0) {
        const { data, error: opportunitySkillsError } =
          await supabase
            .from("opportunity_skills")
            .select(
              "id,opportunity_id,skill_id,required_proficiency,importance,minimum_level,required_level,accept_higher_levels"
            )
            .in("opportunity_id", opportunityIds);

        if (opportunitySkillsError) {
          throw opportunitySkillsError;
        }

        opportunitySkillsData = data || [];
      }

      // ---------------------------------------------------------
      // 8. CALCULATE PERSONALIZED JOB MATCH
      //
      // IMPORTANT:
      // - proficiency % and skill_level are separate.
      // - A student must satisfy BOTH the minimum score and level.
      // - Higher levels are accepted when accept_higher_levels=true.
      // - A one-level-lower student can still SEE the job, but cannot
      //   apply until they pass the required-level assessment.
      // ---------------------------------------------------------

      const calculatedOpportunities: Opportunity[] = (
        opportunityData || []
      ).map((opportunity) => {
        const requirements = opportunitySkillsData
          .filter(
            (requirement) =>
              requirement.opportunity_id === opportunity.id
          )
          .map((requirement) => {
            const skill = (skillsData || []).find(
              (item) => item.id === requirement.skill_id
            );

            const studentSkill = (studentSkillsData || []).find(
              (item) => item.skill_id === requirement.skill_id
            );

            const studentProficiency = studentSkill?.proficiency || 0;
            const required = requirement.required_proficiency || 0;

            // Support both column names because the database currently has
            // required_level as the canonical field and older rows may have
            // minimum_level populated.
            const minimumLevel =
              requirement.required_level ||
              requirement.minimum_level ||
              "beginner";

            const acceptHigherLevels =
              requirement.accept_higher_levels ?? true;

            const studentSkillLevel =
              studentSkill?.skill_level ||
              getSkillLevel(studentProficiency);

            const requiredRank = levelRank(minimumLevel);
            const studentRank = levelRank(studentSkillLevel);

            const levelMet = acceptHigherLevels
              ? studentRank >= requiredRank
              : studentRank === requiredRank;

            const scoreMet = studentProficiency >= required;
            const requirementMet = levelMet && scoreMet;

            const gap = Math.max(
              0,
              required - studentProficiency
            );

            const levelGap = Math.max(
              0,
              requiredRank - studentRank
            );

            return {
              skillId: requirement.skill_id,
              skillName: skill?.name || "Unknown Skill",
              required,
              importance: requirement.importance || 1,
              studentProficiency,
              studentSkillLevel,
              minimumLevel,
              acceptHigherLevels,
              gap,
              levelGap,
              levelMet,
              scoreMet,
              requirementMet,
              missingSkill: !studentSkill,
            };
          });

        let weightedTotal = 0;
        let weightTotal = 0;

        requirements.forEach((requirement) => {
          const required = requirement.required;

          // Keep the percentage match useful for ranking, but do NOT use it
          // by itself to decide whether the student is qualified.
          let scoreMatch = 0;

          if (required <= 0) {
            scoreMatch = 100;
          } else {
            scoreMatch = Math.min(
              100,
              Math.round(
                (requirement.studentProficiency / required) * 100
              )
            );
          }

          // Level contributes to the match too. A missing/lower level should
          // visibly reduce the match instead of looking fully qualified.
          let levelMatch = 100;

          if (requirement.levelGap > 0) {
            levelMatch =
              requirement.levelGap === 1
                ? 70
                : requirement.levelGap === 2
                  ? 40
                  : 20;
          }

          const combinedMatch = Math.round(
            scoreMatch * 0.6 + levelMatch * 0.4
          );

          weightedTotal +=
            combinedMatch * requirement.importance;
          weightTotal += requirement.importance;
        });

        const matchScore =
          weightTotal > 0
            ? Math.round(weightedTotal / weightTotal)
            : 0;

        const isQualified =
          requirements.length > 0 &&
          requirements.every(
            (requirement) => requirement.requirementMet
          );

        const upgradeRequired =
          requirements.some(
            (requirement) =>
              !requirement.levelMet &&
              requirement.levelGap > 0
          );

        return {
          id: opportunity.id,
          title: opportunity.title,
          company: opportunity.company,
          location: opportunity.location,
          opportunity_type: opportunity.opportunity_type,
          description: opportunity.description,
          application_deadline:
            (opportunity as any).application_deadline || null,
          requirements,
          matchScore,
          isQualified,
          upgradeRequired,
        };
      });

      setOpportunities(calculatedOpportunities);

      // ---------------------------------------------------------
      // 9. LOAD APPLICATIONS FOR THIS STUDENT
      // ---------------------------------------------------------

      let applicationData: ApplicationRecord[] | null = null;
      const { data: pipelineApplications, error: applicationError } =
        await supabase
          .from("applications")
          .select(
            "opportunity_id,status,faculty_endorsed,faculty_note,recruiter_note,status_updated_at"
          )
          .eq("student_id", studentData.id);

      if (applicationError) {
        const { data: basicApplications, error: basicError } =
          await supabase
            .from("applications")
            .select("opportunity_id,status")
            .eq("student_id", studentData.id);

        if (basicError) {
          throw basicError;
        }

        applicationData = basicApplications || [];
      } else {
        applicationData = pipelineApplications || [];
      }

      setApplications(applicationData);

      // ---------------------------------------------------------
      // 10. RECENT ASSESSMENT ATTEMPTS (dashboard widget)
      //     The full history lives on /student/assessments.
      // ---------------------------------------------------------

      const { data: recentAssessmentData, error: recentAssessmentError } =
        await supabase
          .from("assessments")
          .select(
            "id,skill_id,assessment_level,overall_score,passed,created_at"
          )
          .eq("student_id", studentData.id)
          .order("created_at", { ascending: false })
          .limit(5);

      if (recentAssessmentError) {
        console.warn(
          "Recent assessments could not be loaded:",
          recentAssessmentError.message
        );
      }

      setRecentAssessments(recentAssessmentData || []);

      // ---------------------------------------------------------
      // 10. SAVED (BOOKMARKED) OPPORTUNITIES
      // ---------------------------------------------------------

      const { data: savedData, error: savedError } = await supabase
        .from("saved_opportunities")
        .select("opportunity_id")
        .eq("student_id", studentData.id);

      // Bookmarks are a convenience feature — never block the dashboard
      // if the table is missing (migration 005 not run yet).
      if (savedError) {
        console.warn("Could not load saved opportunities:", savedError);
        setSavedIds([]);
      } else {
        setSavedIds(
          (savedData || []).map((row) => row.opportunity_id)
        );
      }
    } catch (err: any) {
      console.error(err);

      setError(
        err?.message ||
          "Something went wrong while loading your dashboard."
      );
    } finally {
      setLoading(false);
    }
  }

  // ---------------------------------------------------------
  // STUDENT SKILLS WITH SKILL DETAILS
  // ---------------------------------------------------------

  const mySkills = useMemo(() => {
    return studentSkills
      .map((studentSkill) => {
        const skill = skills.find(
          (item) => item.id === studentSkill.skill_id
        );

        if (!skill) return null;

        return {
          ...skill,
          proficiency: studentSkill.proficiency,
          verification_status:
            studentSkill.verification_status,
          skill_level: studentSkill.skill_level,
        };
      })
      .filter(Boolean) as Array<
      Skill & {
        proficiency: number;
        verification_status: string;
        skill_level?: string | null;
      }
    >;
  }, [studentSkills, skills]);

  // ---------------------------------------------------------
  // READINESS = AVERAGE OF CURRENT SKILLS
  // ---------------------------------------------------------

  const readinessScore = useMemo(() => {
    if (mySkills.length === 0) return 0;

    const total = mySkills.reduce(
      (sum, skill) => sum + skill.proficiency,
      0
    );

    return Math.round(total / mySkills.length);
  }, [mySkills]);

  // ---------------------------------------------------------
  // SKILLS BELOW 70
  // ---------------------------------------------------------

  const skillGaps = useMemo(() => {
    return [...mySkills]
      .filter((skill) => skill.proficiency < 70)
      .sort((a, b) => a.proficiency - b.proficiency);
  }, [mySkills]);

  // ---------------------------------------------------------
  // JOBS: HIGHEST MATCH FIRST
  // ---------------------------------------------------------

  /*
   * Search + type filter + open-only toggle, then rank by match score.
   * Deadline-closed roles stay visible (greyed badge) unless "Open only"
   * hides them, so students can still see what they saved or applied to.
   */
  const sortedOpportunities = useMemo(() => {
    const query = search.trim().toLowerCase();

    return opportunities
      .filter((opportunity) => {
        if (
          query &&
          !opportunity.title.toLowerCase().includes(query) &&
          !opportunity.company.toLowerCase().includes(query) &&
          !(opportunity.location || "").toLowerCase().includes(query)
        ) {
          return false;
        }

        if (
          typeFilter !== "all" &&
          opportunity.opportunity_type !== typeFilter
        ) {
          return false;
        }

        if (openOnly && deadlinePassed(opportunity)) {
          return false;
        }

        return true;
      })
      .sort((a, b) => b.matchScore - a.matchScore);
  }, [opportunities, search, typeFilter, openOnly]);

  const savedOpportunities = useMemo(
    () => opportunities.filter((item) => savedIds.includes(item.id)),
    [opportunities, savedIds]
  );

  function applicationForOpportunity(opportunityId: string) {
    return applications.find(
      (item) => item.opportunity_id === opportunityId
    );
  }

  // ---------------------------------------------------------
  // MY APPLICATIONS PANEL
  // ---------------------------------------------------------

  const myApplications = useMemo(() => {
    return applications
      .map((application) => {
        const opportunity = opportunities.find(
          (item) => item.id === application.opportunity_id
        );

        return { application, opportunity };
      })
      .sort((a, b) => {
        const aTime = a.application.status_updated_at || "";
        const bTime = b.application.status_updated_at || "";
        return bTime.localeCompare(aTime);
      });
  }, [applications, opportunities]);

  // ---------------------------------------------------------
  // APPLY / RE-APPLY / WITHDRAW
  // ---------------------------------------------------------

  /*
 * Students can apply once their match score reaches the shared
 * the shared overall-match threshold and every role requirement. An active
 * application can be withdrawn.
 * A withdrawn application can be applied to again while the role is open.
   */
async function applyToOpportunity(opportunity: Opportunity) {
  if (!student) return;

  if (
    opportunity.matchScore < APPLY_MATCH_THRESHOLD ||
    !opportunity.isQualified
  ) {
    setError(
      `Reach a ${APPLY_MATCH_THRESHOLD}% overall match and satisfy every role requirement to apply.`
    );
    return;
  }

  if (deadlinePassed(opportunity)) {
    setError("The application deadline for this role has passed.");
    return;
  }

  setApplying(opportunity.id);
  setError("");

  try {
    const existingApplication = applications.find(
      (item) => item.opportunity_id === opportunity.id
    );

    let error;

    if (existingApplication) {
      // Re-apply to an existing withdrawn application
      const result = await supabase
        .from("applications")
        .update({
          status: "applied",
          match_score: opportunity.matchScore,
          recruiter_note: null,
          faculty_endorsed: false,
          faculty_note: null,
          status_updated_at: new Date().toISOString(),
        })
        .eq("student_id", student.id)
        .eq("opportunity_id", opportunity.id);

      error = result.error;
    } else {
      // First-time application
      const result = await supabase
        .from("applications")
        .insert({
          student_id: student.id,
          opportunity_id: opportunity.id,
          match_score: opportunity.matchScore,
          status: "applied",
          faculty_endorsed: false,
          faculty_note: null,
          recruiter_note: null,
        });

      error = result.error;
    }

    if (error) {
      console.warn("Application error:", error);

      setError(
        error.message ||
        error.details ||
        error.hint ||
        "Could not submit application."
      );

      return;
    }

    // Update the UI immediately
    setApplications((current) => {
      const existing = current.find(
        (item) => item.opportunity_id === opportunity.id
      );

      if (existing) {
        return current.map((item) =>
          item.opportunity_id === opportunity.id
            ? {
                ...item,
                status: "applied",
                recruiter_note: null,
                faculty_endorsed: false,
                faculty_note: null,
              }
            : item
        );
      }

      return [
        ...current,
        {
          opportunity_id: opportunity.id,
          status: "applied",
          faculty_endorsed: false,
          faculty_note: null,
        },
      ];
    });

  } catch (err: any) {
    console.warn("Unexpected application error:", err);

    setError(
      err?.message ||
      err?.details ||
      err?.hint ||
      "Something went wrong while submitting your application."
    );
  } finally {
    setApplying(null);
  }
}

  async function withdrawApplication(opportunityId: string) {
    if (!student) return;

    const confirmed = window.confirm(
      "Withdraw this application? You can apply again later while the role is open."
    );

    if (!confirmed) return;

    setWithdrawing(opportunityId);
    setError("");
    const withdrawnAt = new Date().toISOString();

    try {
      const { error: updateError } = await supabase
        .from("applications")
        .update({
          status: "withdrawn",
          status_updated_at: withdrawnAt,
        })
        .eq("student_id", student.id)
        .eq("opportunity_id", opportunityId);

      if (updateError) {
        throw updateError;
      }

      setApplications((current) =>
        current.map((item) =>
          item.opportunity_id === opportunityId
            ? {
                ...item,
                status: "withdrawn",
                recruiter_note: null,
                status_updated_at: withdrawnAt,
              }
            : item
        )
      );
    } catch (err: any) {
      console.error(err);

      setError(err?.message || "Could not withdraw the application.");
    } finally {
      setWithdrawing(null);
    }
  }

  /*
   * Bookmark a role (or remove the bookmark). Saved roles show in their
   * own panel so students can shortlist before applying.
   */
  async function toggleSaveRole(opportunityId: string) {
    if (!student) return;

    const isSaved = savedIds.includes(opportunityId);

    setSavingOpportunity(opportunityId);

    try {
      if (isSaved) {
        const { error: deleteError } = await supabase
          .from("saved_opportunities")
          .delete()
          .eq("student_id", student.id)
          .eq("opportunity_id", opportunityId);

        if (deleteError) throw deleteError;

        setSavedIds((current) =>
          current.filter((id) => id !== opportunityId)
        );
      } else {
        const { error: insertError } = await supabase
          .from("saved_opportunities")
          .insert({
            student_id: student.id,
            opportunity_id: opportunityId,
          });

        if (insertError) throw insertError;

        setSavedIds((current) => [...current, opportunityId]);
      }
    } catch (err: any) {
      console.error(err);
      setError(err?.message || "Could not update your saved roles.");
    } finally {
      setSavingOpportunity(null);
    }
  }

  // ---------------------------------------------------------
  // ASSESSMENT NAVIGATION
  // ---------------------------------------------------------

  function goToAssessments(skillName?: string) {
    if (skillName) {
      router.push(
        `/student/assessments?skill=${encodeURIComponent(skillName)}`
      );
      return;
    }

    router.push("/student/assessments");
  }

  // ---------------------------------------------------------
  // LOGOUT
  // ---------------------------------------------------------

  async function logout() {
    await supabase.auth.signOut();
    // The unified login lives at "/"; /login just redirects there.
    window.location.href = "/";
  }

  // ---------------------------------------------------------
  // LOADING
  // ---------------------------------------------------------

  if (loading) {
    return (
      <main className="min-h-screen bg-slate-950 text-slate-100 flex items-center justify-center">
        <div className="flex items-center gap-3 text-emerald-400">
          <RefreshCw className="h-5 w-5 animate-spin" />
          Loading your Student Portal...
        </div>
      </main>
    );
  }

  // ---------------------------------------------------------
  // ERROR
  // ---------------------------------------------------------

  if (error && !student) {
    return (
      <main className="min-h-screen bg-slate-950 text-slate-100 p-8">
        <div className="max-w-3xl mx-auto bg-red-950/30 border border-red-500/30 rounded-2xl p-6">
          <h1 className="text-xl font-bold text-red-400">
            Could not load Student Portal
          </h1>

          <p className="text-slate-300 mt-2">
            {error}
          </p>

          <button
            onClick={loadStudentData}
            className="mt-5 px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700"
          >
            Try Again
          </button>
        </div>
      </main>
    );
  }

  const level = getSkillLevel(readinessScore);

  return (
    <RoleGate allowed={["student"]} portalLabel="student">
    <main className="min-h-screen bg-slate-950 text-slate-100">

      {/* =====================================================
          HEADER
      ====================================================== */}

      <header className="sticky top-0 z-30 border-b border-slate-800/80 bg-slate-950/90 backdrop-blur-xl">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-3.5 flex items-center justify-between">

          <div className="flex items-center gap-3">
            <div className="h-10 w-10 rounded-xl bg-emerald-500 flex items-center justify-center">
              <GraduationCap className="h-5 w-5 text-slate-950" />
            </div>

            <div>
              <h1 className="font-bold text-xl">
                Hire<span className="text-emerald-400">Mesh</span>
              </h1>

              <p className="text-[10px] text-slate-500 uppercase tracking-widest">
                Student Portal
              </p>
            </div>
          </div>

          <div className="hidden md:flex items-center gap-6 text-sm text-slate-400">
            <button
              type="button"
              onClick={() => router.push("/student")}
              className="text-emerald-400 hover:text-emerald-300 transition"
            >
              Student Dashboard
            </button>

            <button
              type="button"
              onClick={() => document.getElementById("my-skills")?.scrollIntoView({ behavior: "smooth" })}
              className="hover:text-white transition"
            >
              Skills
            </button>

            <button
              type="button"
              onClick={() => goToAssessments()}
              className="hover:text-white transition"
            >
              Assessments
            </button>

            <button
              type="button"
              onClick={() => router.push("/student/courses")}
              className="hover:text-white transition"
            >
              Courses
            </button>

            <button
              type="button"
              onClick={() => document.getElementById("jobs")?.scrollIntoView({ behavior: "smooth" })}
              className="hover:text-white transition"
            >
              Jobs
            </button>

            <button
              type="button"
              onClick={() => router.push("/student/profile")}
              className="hover:text-white transition"
            >
              Profile
            </button>

            <button
              onClick={logout}
              className="flex items-center gap-2 text-slate-400 hover:text-red-400"
            >
              <LogOut className="h-4 w-4" />
              Logout
            </button>
          </div>

          <button
            type="button"
            onClick={() => setMobileNavOpen((value) => !value)}
            className="md:hidden p-2.5 rounded-xl border border-slate-800 bg-slate-900 text-slate-300"
            aria-label="Toggle navigation"
            aria-expanded={mobileNavOpen}
          >
            {mobileNavOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
        </div>

        {mobileNavOpen && (
          <div className="md:hidden border-t border-slate-800 bg-slate-950 px-4 py-3">
            <div className="grid grid-cols-2 gap-2 text-sm">
              <button type="button" onClick={() => { setMobileNavOpen(false); router.push("/student"); }} className="text-left px-3 py-2.5 rounded-xl bg-emerald-500/10 text-emerald-400">Dashboard</button>
              <button type="button" onClick={() => { setMobileNavOpen(false); document.getElementById("my-skills")?.scrollIntoView({ behavior: "smooth" }); }} className="text-left px-3 py-2.5 rounded-xl bg-slate-900 text-slate-300">Skills</button>
              <button type="button" onClick={() => { setMobileNavOpen(false); goToAssessments(); }} className="text-left px-3 py-2.5 rounded-xl bg-slate-900 text-slate-300">Assessments</button>
              <button type="button" onClick={() => { setMobileNavOpen(false); router.push("/student/courses"); }} className="text-left px-3 py-2.5 rounded-xl bg-slate-900 text-slate-300">Courses</button>
              <button type="button" onClick={() => { setMobileNavOpen(false); document.getElementById("jobs")?.scrollIntoView({ behavior: "smooth" }); }} className="text-left px-3 py-2.5 rounded-xl bg-slate-900 text-slate-300">Jobs</button>
              <button type="button" onClick={() => { setMobileNavOpen(false); document.getElementById("my-applications")?.scrollIntoView({ behavior: "smooth" }); }} className="text-left px-3 py-2.5 rounded-xl bg-slate-900 text-slate-300">Applications</button>
              <button type="button" onClick={() => { setMobileNavOpen(false); router.push("/student/profile"); }} className="text-left px-3 py-2.5 rounded-xl bg-slate-900 text-slate-300">Profile</button>
              <button type="button" onClick={logout} className="text-left px-3 py-2.5 rounded-xl bg-red-500/5 text-red-300">Logout</button>
            </div>
          </div>
        )}
      </header>

      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-6 sm:py-8">

        {/* =====================================================
            ERROR
        ====================================================== */}

        {error && (
          <div className="mb-6 bg-red-950/30 border border-red-500/30 text-red-300 rounded-xl p-4">
            {error}
          </div>
        )}

        {/* =====================================================
            WELCOME / QUICK ACTIONS
        ====================================================== */}

        <section className="mb-7">
          <div className="relative overflow-hidden rounded-3xl border border-slate-800 bg-gradient-to-br from-slate-900 via-slate-900 to-emerald-950/20 p-5 sm:p-7">
            <div className="absolute -right-16 -top-20 h-48 w-48 rounded-full bg-emerald-500/10 blur-3xl" />
            <div className="relative flex flex-col lg:flex-row lg:items-center lg:justify-between gap-5">
              <div>
                <div className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.18em] text-emerald-400">
                  <Sparkles className="h-4 w-4" />
                  Your career dashboard
                </div>
                <h2 className="text-2xl sm:text-3xl font-bold mt-2">
                  Welcome back, {student?.name?.split(" ")[0] || "Student"} 👋
                </h2>
                <p className="text-slate-400 mt-2 max-w-2xl">
                  Track your skills, discover matched opportunities, and follow every application from one place.
                </p>
              </div>

              <div className="grid grid-cols-3 gap-2 sm:gap-3 lg:min-w-[330px]">
                <button type="button" onClick={() => document.getElementById("jobs")?.scrollIntoView({ behavior: "smooth" })} className="rounded-2xl border border-slate-800 bg-slate-950/70 p-3 text-left hover:border-emerald-500/30 transition">
                  <BriefcaseBusiness className="h-4 w-4 text-emerald-400" />
                  <p className="text-lg font-bold mt-2">{opportunities.length}</p>
                  <p className="text-[10px] text-slate-500 uppercase tracking-wider">Roles</p>
                </button>
                <button type="button" onClick={() => document.getElementById("my-applications")?.scrollIntoView({ behavior: "smooth" })} className="rounded-2xl border border-slate-800 bg-slate-950/70 p-3 text-left hover:border-cyan-500/30 transition">
                  <Send className="h-4 w-4 text-cyan-400" />
                  <p className="text-lg font-bold mt-2">{applications.length}</p>
                  <p className="text-[10px] text-slate-500 uppercase tracking-wider">Applications</p>
                </button>
                <button type="button" onClick={() => goToAssessments()} className="rounded-2xl border border-slate-800 bg-slate-950/70 p-3 text-left hover:border-amber-500/30 transition">
                  <Award className="h-4 w-4 text-amber-400" />
                  <p className="text-lg font-bold mt-2">{recentAssessments.length}</p>
                  <p className="text-[10px] text-slate-500 uppercase tracking-wider">Assessments</p>
                </button>
              </div>
            </div>
          </div>
        </section>

        {/* =====================================================
            PROFILE + READINESS
        ====================================================== */}

        <section className="grid lg:grid-cols-3 gap-5 mb-10">

          {/* PROFILE */}

          <div className="lg:col-span-2 bg-slate-900 border border-slate-800 rounded-2xl p-6">

            <div className="flex flex-col sm:flex-row gap-5">

              <div className="h-20 w-20 rounded-2xl bg-emerald-500/10 border border-emerald-500/20 flex items-center justify-center shrink-0">
                <User className="h-9 w-9 text-emerald-400" />
              </div>

              <div className="flex-1">

                <p className="text-emerald-400 text-xs uppercase tracking-widest font-semibold">
                  Student Profile
                </p>

                <h2 className="text-3xl font-bold mt-1">
                  {student?.name}
                </h2>

                <p className="text-slate-400 mt-1">
                  {student?.degree}
                  {student?.specialization
                    ? ` • ${student.specialization}`
                    : ""}
                </p>

                <div className="flex flex-wrap gap-4 mt-4 text-sm text-slate-400">

                  <span className="flex items-center gap-2">
                    <Mail className="h-4 w-4 text-emerald-400" />
                    {student?.email}
                  </span>

                  <span className="flex items-center gap-2">
                    <Phone className="h-4 w-4 text-emerald-400" />
                    {student?.phone || "Not added"}
                  </span>

                  <span className="flex items-center gap-2">
                    <Building2 className="h-4 w-4 text-emerald-400" />
                    Year {student?.year_of_study ?? "—"}
                  </span>

                </div>

              </div>

            </div>
          </div>

          {/* READINESS */}

          <div className="group bg-slate-900 border border-slate-800 hover:border-slate-700 rounded-2xl p-5 sm:p-6 shadow-sm hover:shadow-xl hover:shadow-black/10 transition-all duration-200">

            <div className="flex items-center justify-between">
              <p className="text-sm text-slate-500">
                Industry Readiness
              </p>

              <Target className="h-5 w-5 text-emerald-400" />
            </div>

            <p className="text-4xl font-bold text-emerald-400 mt-2">
              {readinessScore}%
            </p>

            <div className="flex items-center gap-2 mt-2">
              <span
                className={`text-xs px-2.5 py-1 rounded-lg border ${getLevelStyle(
                  readinessScore
                )}`}
              >
                {level}
              </span>
            </div>

            <div className="h-2 bg-slate-800 rounded-full mt-4 overflow-hidden">
              <div
                className="h-full bg-emerald-500 rounded-full transition-all"
                style={{
                  width: `${readinessScore}%`,
                }}
              />
            </div>

            <button
              type="button"
              onClick={() => goToAssessments()}
              className="w-full mt-5 bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold py-3 rounded-xl flex items-center justify-center gap-2 transition"
            >
              <Award className="h-4 w-4" />
              Take Assessment
            </button>

          </div>
        </section>

        {/* =====================================================
            MY SKILLS
        ====================================================== */}

        <section id="my-skills" className="mb-10">

          <div className="flex items-end justify-between mb-5">
            <div>
              <h3 className="text-2xl font-bold">
                My Skills
              </h3>

              <p className="text-sm text-slate-500 mt-1">
                Your current competency profile from Supabase.
              </p>
            </div>

            <span className="text-sm text-slate-500">
              {mySkills.length} skills
            </span>
          </div>

          {mySkills.length === 0 ? (
            <div className="bg-slate-900 border border-slate-800 rounded-2xl p-8 text-center">
              <p className="text-slate-400">
                No skills have been added to your profile yet.
              </p>
            </div>
          ) : (
            <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-4">

              {mySkills.map((skill) => {

                const skillLevel =
                  skill.skill_level ||
                  getSkillLevel(skill.proficiency);

                return (
                  <div
                    key={skill.id}
                    className="bg-slate-900 border border-slate-800 rounded-2xl p-5 hover:border-emerald-500/40 transition"
                  >

                    <div className="flex justify-between gap-3">

                      <div>
                        <h4 className="font-bold">
                          {skill.name}
                        </h4>

                        <p className="text-xs text-slate-500 mt-1">
                          {skill.category}
                        </p>
                      </div>

                      <span className="text-xl font-bold text-emerald-400">
                        {skill.proficiency}%
                      </span>

                    </div>

                    <div className="h-2 bg-slate-800 rounded-full mt-4 overflow-hidden">
                      <div
                        className={`h-full rounded-full ${
                          skill.proficiency >= 70
                            ? "bg-emerald-500"
                            : skill.proficiency >= 50
                            ? "bg-amber-400"
                            : "bg-red-500"
                        }`}
                        style={{
                          width: `${Math.min(
                            100,
                            Math.max(0, skill.proficiency)
                          )}%`,
                        }}
                      />
                    </div>

                    <div className="flex items-center justify-between mt-3">

                      <span
                        className={`text-[11px] px-2 py-1 rounded-md border ${getLevelStyle(
                          skill.proficiency
                        )}`}
                      >
                        {skillLevel}
                      </span>

                      <span className="text-[11px] text-slate-500">
                        {skill.verification_status ||
                          "Not verified"}
                      </span>

                    </div>

                    <button
                      type="button"
                      onClick={() => goToAssessments(skill.name)}
                      className="w-full mt-4 bg-slate-800 hover:bg-emerald-500/10 hover:text-emerald-300 hover:border-emerald-500/30 border border-slate-700 text-slate-200 py-2.5 rounded-xl text-sm font-semibold flex items-center justify-center gap-2 transition"
                    >
                      Assess {skill.name}
                      <ArrowRight className="h-4 w-4" />
                    </button>

                  </div>
                );
              })}

              {/* ADD SKILL */}

              <button
                type="button"
                onClick={() => goToAssessments()}
                className="min-h-[160px] border border-dashed border-slate-700 hover:border-emerald-500/50 bg-slate-950 rounded-2xl p-5 flex flex-col items-center justify-center text-center transition"
              >
                <div className="h-11 w-11 rounded-full bg-emerald-500/10 flex items-center justify-center">
                  <Target className="h-5 w-5 text-emerald-400" />
                </div>

                <p className="font-bold mt-3">
                  + Add / Assess Skill
                </p>

                <p className="text-xs text-slate-500 mt-1">
                  Take an assessment to update your score
                </p>
              </button>

            </div>
          )}

        </section>

        {/* =====================================================
            SKILL GAPS
        ====================================================== */}

        <section className="mb-10">

          <div className="mb-5">
            <h3 className="text-2xl font-bold">
              Skills To Improve
            </h3>

            <p className="text-sm text-slate-500 mt-1">
              Skills below 70% are highlighted as improvement areas.
            </p>
          </div>

          <div className="grid md:grid-cols-3 gap-4">

            {skillGaps.slice(0, 3).map((skill) => (
              <div
                key={skill.id}
                className="bg-slate-900 border border-amber-500/20 rounded-2xl p-5"
              >

                <div className="flex items-center gap-2 text-amber-400">
                  <AlertTriangle className="h-4 w-4" />

                  <span className="text-xs font-semibold uppercase">
                    Skill Gap
                  </span>
                </div>

                <h4 className="font-bold text-lg mt-4">
                  {skill.name}
                </h4>

                <p className="text-sm text-slate-500 mt-1">
                  Current proficiency: {skill.proficiency}%
                </p>

                <button
                  type="button"
                  onClick={() => goToAssessments(skill.name)}
                  className="w-full mt-5 bg-slate-800 hover:bg-emerald-500/10 hover:text-emerald-300 hover:border-emerald-500/30 border border-slate-700 py-2.5 rounded-xl text-sm font-semibold flex items-center justify-center gap-2 transition"
                >
                  Take Assessment
                  <ArrowRight className="h-4 w-4" />
                </button>

              </div>
            ))}

            {skillGaps.length === 0 && (
              <div className="md:col-span-3 bg-slate-900 border border-emerald-500/20 rounded-2xl p-6 text-center">
                <CheckCircle2 className="h-7 w-7 text-emerald-400 mx-auto" />

                <p className="font-semibold mt-3">
                  No major skill gaps detected.
                </p>
              </div>
            )}

          </div>
        </section>

        {/* =====================================================
            INDUSTRY JOBS
        ====================================================== */}

        <section id="jobs" className="mb-10">

          <div className="flex flex-col md:flex-row md:items-end justify-between gap-3 mb-5">

            <div>
              <h3 className="text-2xl font-bold">
                Jobs & Internships
              </h3>

              <p className="text-sm text-slate-500 mt-1">
                Live opportunities posted by Industry partners.
              </p>
            </div>

            <button
              onClick={loadStudentData}
              className="flex items-center justify-center gap-2 px-4 py-2 bg-slate-800 hover:bg-slate-700 rounded-xl text-sm"
            >
              <RefreshCw className="h-4 w-4" />
              Refresh
            </button>

          </div>

          {/* Browse filters */}
          <div className="flex flex-col sm:flex-row gap-3 mb-6">
            <div className="relative flex-1 sm:max-w-xs">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-500" />

              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search role, company, location..."
                className="w-full rounded-xl border border-slate-800 bg-slate-950 pl-9 pr-4 py-2.5 text-sm outline-none focus:border-emerald-500"
              />
            </div>

            <select
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value)}
              className="rounded-xl border border-slate-800 bg-slate-950 px-3 py-2.5 text-sm outline-none focus:border-emerald-500"
            >
              <option value="all">All types</option>
              <option value="internship">Internships</option>
              <option value="job">Full-time jobs</option>
              <option value="research">Research</option>
            </select>

            <button
              type="button"
              onClick={() => setOpenOnly((value) => !value)}
              className={`px-4 py-2.5 rounded-xl text-sm font-semibold border transition ${
                openOnly
                  ? "bg-emerald-500/10 border-emerald-500/40 text-emerald-400"
                  : "bg-slate-950 border-slate-800 text-slate-400 hover:text-white"
              }`
              }
            >
              Open only
            </button>
          </div>

          {sortedOpportunities.length === 0 ? (
            <div className="bg-slate-900 border border-slate-800 rounded-2xl p-8 text-center">

              <BriefcaseBusiness className="h-8 w-8 text-slate-600 mx-auto" />

              <p className="font-semibold mt-3">
                {search.trim() || typeFilter !== "all" || openOnly
                  ? "No roles match your search or filters."
                  : "No opportunities available yet."}
              </p>

              <p className="text-sm text-slate-500 mt-1">
                {search.trim() || typeFilter !== "all" || openOnly
                  ? "Try widening your filters."
                  : "Industry jobs will appear here automatically when recruiters post them."}
              </p>

            </div>
          ) : (

            <div className="space-y-4">

              {sortedOpportunities.map((opportunity) => (

                <div
                  key={opportunity.id}
                  className="bg-slate-900 border border-slate-800 rounded-2xl p-6"
                >

                  <div className="flex flex-col lg:flex-row lg:items-start gap-6">

                    {/* JOB */}

                    <div className="flex-1">

                      <div className="flex flex-wrap items-center gap-2">

                        <span className="text-xs px-2.5 py-1 rounded-lg bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
                          {opportunity.opportunity_type}
                        </span>

                        <span className="text-xs px-2.5 py-1 rounded-lg bg-slate-800 text-slate-400">
                          {opportunity.location}
                        </span>

                        {opportunity.application_deadline && (
                          <span
                            className={`text-xs px-2.5 py-1 rounded-lg border ${
                              deadlinePassed(opportunity)
                                ? "bg-red-500/10 text-red-400 border-red-500/20"
                                : "bg-amber-500/10 text-amber-400 border-amber-500/20"
                            }`}
                          >
                            {formatDeadline(opportunity.application_deadline)}
                          </span>
                        )}

                      </div>

                      <h4 className="text-xl font-bold mt-4">
                        {opportunity.title}
                      </h4>

                      <p className="text-slate-400 mt-1">
                        {opportunity.company}
                      </p>

                      {opportunity.description && (
                        <p className="text-sm text-slate-500 mt-4">
                          {opportunity.description}
                        </p>
                      )}

                      {/* REQUIRED SKILLS */}

                      {opportunity.requirements.length > 0 && (
                        <div className="mt-5">

                          <p className="text-xs uppercase tracking-widest text-slate-500 font-semibold">
                            Required Skills
                          </p>

                          <div className="grid sm:grid-cols-2 gap-3 mt-3">

                            {opportunity.requirements.map(
                              (requirement) => (
                                <div
                                  key={requirement.skillId}
                                  className="bg-slate-950 border border-slate-800 rounded-xl p-3"
                                >

                                  <div className="flex justify-between gap-3">

                                    <div>
                                      <span className="text-sm font-semibold">
                                        {requirement.skillName}
                                      </span>
                                      <p className="text-[10px] text-slate-500 mt-1">
                                        {displayLevel(requirement.minimumLevel)} level • Required {requirement.required}%
                                      </p>
                                      <p className="text-[10px] mt-1">
                                        Your level:{" "}
                                        <span
                                          className={
                                            requirement.levelMet
                                              ? "text-emerald-400"
                                              : "text-amber-400"
                                          }
                                        >
                                          {displayLevel(requirement.studentSkillLevel)}
                                        </span>
                                        {" • "}
                                        {requirement.acceptHigherLevels
                                          ? "Higher levels accepted"
                                          : "Exact level required"}
                                      </p>
                                    </div>

                                    <span
                                      className={
                                        requirement.studentProficiency >=
                                        requirement.required
                                          ? "text-emerald-400 text-xs font-bold"
                                          : "text-amber-400 text-xs font-bold"
                                      }
                                    >
                                      {requirement.studentProficiency}%
                                    </span>

                                  </div>

                                  <div className="flex justify-between mt-2 text-[11px]">

                                    <span className="text-slate-500">
                                      Required {requirement.required}%
                                    </span>

                                    {!requirement.levelMet ? (
                                      <span className="text-amber-400">
                                        Upgrade to {displayLevel(requirement.minimumLevel)}
                                      </span>
                                    ) : requirement.gap > 0 ? (
                                      <span className="text-amber-400">
                                        Gap {requirement.gap}%
                                      </span>
                                    ) : (
                                      <span className="text-emerald-400">
                                        Requirement met
                                      </span>
                                    )}

                                  </div>

                                </div>
                              )
                            )}

                          </div>
                        </div>
                      )}

                    </div>

                    {/* MATCH */}

                    <div className="lg:w-48 flex flex-col items-center lg:border-l lg:border-slate-800 lg:pl-6">

                      <button
                        type="button"
                        onClick={() => toggleSaveRole(opportunity.id)}
                        disabled={savingOpportunity === opportunity.id}
                        title={
                          savedIds.includes(opportunity.id)
                            ? "Remove from saved"
                            : "Save for later"
                        }
                        className={`self-end p-2 rounded-xl border transition disabled:opacity-50 ${
                          savedIds.includes(opportunity.id)
                            ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-400"
                            : "border-slate-800 bg-slate-950 text-slate-500 hover:text-emerald-400"
                        }`}
                      >
                        {savedIds.includes(opportunity.id) ? (
                          <BookmarkCheck className="h-4 w-4" />
                        ) : (
                          <Bookmark className="h-4 w-4" />
                        )}
                      </button>

                      <p className="text-4xl font-bold text-emerald-400">
                        {opportunity.matchScore}%
                      </p>

                      <p className="text-[11px] uppercase tracking-widest text-slate-500 mt-1">
                        Skill Match
                      </p>
                      <p className="text-[11px] text-slate-600 mt-1">
                        Based on your current skills
                      </p>

                      <p
                        className={`text-xs font-semibold mt-3 ${
                          opportunity.isQualified
                            ? "text-emerald-400"
                            : opportunity.upgradeRequired
                              ? "text-amber-400"
                              : "text-slate-400"
                        }`}
                      >
                        {opportunity.isQualified
                          ? "✓ Qualified"
                          : opportunity.upgradeRequired
                            ? "⚠ Skill level upgrade needed"
                            : "Skill score below requirement"}
                      </p>

                      <div className="w-full h-2 bg-slate-800 rounded-full mt-4 overflow-hidden">
                        <div
                          className="h-full bg-emerald-500 rounded-full"
                          style={{
                            width: `${Math.min(
                              100,
                              opportunity.matchScore
                            )}%`,
                          }}
                        />
                      </div>

                     {(() => {
  const application = applicationForOpportunity(opportunity.id);
  const status = normalizeStatus(application?.status);

  // No application yet
  if (!application) {
    if (deadlinePassed(opportunity)) {
      return (
        <div className="w-full mt-5 py-3 rounded-xl text-center text-sm font-semibold text-slate-500 bg-slate-950 border border-slate-800">
          Applications closed
        </div>
      );
    }

    if (
      opportunity.matchScore >= APPLY_MATCH_THRESHOLD &&
      opportunity.isQualified
    ) {
      return (
        <button
          type="button"
          onClick={() => applyToOpportunity(opportunity)}
          disabled={applying === opportunity.id}
          className="w-full mt-5 bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-slate-950 py-3 rounded-xl font-bold transition"
        >
          {applying === opportunity.id ? "Applying..." : "Apply"}
        </button>
      );
    }

    if (opportunity.upgradeRequired) {
      return (
        <button
          type="button"
          onClick={() => {
            const upgradeRequirement = opportunity.requirements.find(
              (requirement) =>
                !requirement.levelMet && requirement.levelGap > 0
            );

            goToAssessments(upgradeRequirement?.skillName);
          }}
          className="w-full mt-5 bg-amber-500/10 hover:bg-amber-500/20 border border-amber-500/30 text-amber-300 py-3 rounded-xl font-bold"
        >
          Upgrade Skill
          <span className="block text-[10px] font-normal mt-1 opacity-80">
            Take the required-level assessment
          </span>
        </button>
      );
    }

    return (
      <button
        type="button"
        onClick={() => {
          const gapRequirement = opportunity.requirements.find(
            (requirement) => !requirement.scoreMet
          );

          goToAssessments(gapRequirement?.skillName);
        }}
        className="w-full mt-5 bg-slate-800 hover:bg-emerald-500/10 hover:text-emerald-300 border border-slate-700 py-3 rounded-xl font-bold"
      >
        Improve Skill
      </button>
    );
  }

  // Withdrawn → can apply again
  if (status === "withdrawn") {
    return (
      <div className="w-full mt-5">
        <div className="w-full py-2.5 rounded-xl text-xs font-semibold text-slate-400 bg-slate-950 border border-slate-800 text-center mb-2">
          Application withdrawn
        </div>

        {!deadlinePassed(opportunity) &&
        opportunity.matchScore >= APPLY_MATCH_THRESHOLD &&
        opportunity.isQualified ? (
          <button
            type="button"
            onClick={() => applyToOpportunity(opportunity)}
            disabled={applying === opportunity.id}
            className="w-full bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-slate-950 py-3 rounded-xl font-bold transition"
          >
            {applying === opportunity.id ? "Applying..." : "Apply"}
          </button>
        ) : (
          <p className="text-[11px] text-amber-400 bg-amber-500/5 border border-amber-500/20 rounded-xl px-3 py-2 text-center">
            {deadlinePassed(opportunity)
              ? "Applications closed — the deadline has passed"
                : `Reach a ${APPLY_MATCH_THRESHOLD}% overall match and satisfy every role requirement to apply.`}
          </p>
        )}
      </div>
    );
  }

  // Active application
  if (status === "applied" || status === "mentor_endorsed") {
    return (
      <div className="w-full mt-5">
        <div
          className={`w-full py-3 rounded-xl font-bold text-center border ${statusClassName(
            application.status
          )}`}
        >
          {status === "mentor_endorsed" ? "✓ Faculty Endorsed" : "✓ Application submitted"}
        </div>
        <div className="flex items-center justify-center gap-2 mt-2 text-[11px] text-slate-500">
          <Clock3 className="h-3.5 w-3.5" />
          Waiting for the industry partner's decision
        </div>

        <button
          type="button"
          onClick={() => withdrawApplication(opportunity.id)}
          disabled={withdrawing === opportunity.id}
          className="w-full mt-2 bg-slate-800/60 hover:bg-red-500/10 hover:text-red-300 border border-slate-700 text-slate-400 py-2.5 rounded-xl text-xs font-semibold transition disabled:opacity-50"
        >
          {withdrawing === opportunity.id ? "Withdrawing..." : "Withdraw"}
        </button>
      </div>
    );
  }    // Recruiter decision
return (
  <div className="w-full mt-5">
    <div
      className={`w-full rounded-2xl border p-4 ${
        status === "hired"
          ? "bg-emerald-500/10 text-emerald-300 border-emerald-500/30"
          : status === "shortlisted"
            ? "bg-cyan-500/10 text-cyan-300 border-cyan-500/30"
            : "bg-red-500/10 text-red-300 border-red-500/30"
      }`}
    >
      <div className="flex items-start gap-3">
        <div className={`h-9 w-9 shrink-0 rounded-xl flex items-center justify-center ${
          status === "hired"
            ? "bg-emerald-500/15"
            : status === "shortlisted"
              ? "bg-cyan-500/15"
              : "bg-red-500/15"
        }`}>
          {status === "hired" ? (
            <PartyPopper className="h-5 w-5" />
          ) : status === "shortlisted" ? (
            <Eye className="h-5 w-5" />
          ) : (
            <CircleX className="h-5 w-5" />
          )}
        </div>
        <div className="min-w-0">
          <p className="font-bold">
            {status === "hired"
              ? "🎉 Congratulations — you got the role!"
              : status === "shortlisted"
                ? "🥳 You’ve been shortlisted!"
                : "Application update"}
          </p>
          <p className="text-[11px] opacity-75 mt-1">
            {status === "hired"
              ? "The industry partner has selected you for this opportunity."
              : status === "shortlisted"
                ? "Great news — the industry partner has shortlisted your application."
                : "The industry partner has completed their review of your application."}
          </p>
        </div>
      </div>

      {application.recruiter_note &&
        (status === "shortlisted" ||
          status === "hired" ||
          status === "rejected") && (
        <div className="mt-3 rounded-xl bg-slate-950/60 border border-white/5 px-3 py-2.5 text-[11px] leading-relaxed">
          <span className="text-slate-500 font-semibold">Recruiter note:</span>{" "}
          <span className="text-slate-300">{application.recruiter_note}</span>
        </div>
      )}

      {application.status_updated_at && (
        <p className="mt-2 text-[10px] opacity-60">
          Decision updated {new Date(application.status_updated_at).toLocaleString()}
        </p>
      )}
    </div>
  </div>
);
})()}

                        </div>

                      

                  </div>

                </div>
              ))}

            </div>
          )}

        </section>

        {/* =====================================================
            SAVED ROLES
        ====================================================== */}

        <section id="saved-roles" className="mb-10">

          <div className="flex items-end justify-between mb-5">
            <div>
              <h3 className="text-2xl font-bold">
                Saved Roles
              </h3>

              <p className="text-sm text-slate-500 mt-1">
                Bookmarked opportunities you can come back to.
              </p>
            </div>

            <span className="text-sm text-slate-500">
              {savedOpportunities.length} saved
            </span>
          </div>

          {savedOpportunities.length === 0 ? (
            <div className="bg-slate-900 border border-slate-800 rounded-2xl p-8 text-center">
              <Bookmark className="h-8 w-8 text-slate-600 mx-auto" />

              <p className="font-semibold mt-3">
                No saved roles yet.
              </p>

              <p className="text-sm text-slate-500 mt-1">
                Tap the bookmark icon on any role to save it for later.
              </p>
            </div>
          ) : (
            <div className="grid md:grid-cols-2 gap-3">
              {savedOpportunities.map((opportunity) => (
                <div
                  key={opportunity.id}
                  className="bg-slate-900 border border-slate-800 rounded-2xl p-4 flex items-center justify-between gap-4"
                >
                  <div className="min-w-0">
                    <p className="font-semibold truncate">
                      {opportunity.title}
                    </p>

                    <p className="text-xs text-slate-500 mt-1 truncate">
                      {opportunity.company} • {opportunity.matchScore}% match
                      {deadlinePassed(opportunity) ? " • Closed" : ""}
                    </p>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() =>
                        document
                          .getElementById("jobs")
                          ?.scrollIntoView({ behavior: "smooth" })
                      }
                      className="text-xs bg-slate-800 hover:bg-slate-700 px-3 py-2 rounded-xl font-semibold"
                    >
                      View
                    </button>

                    <button
                      type="button"
                      onClick={() => toggleSaveRole(opportunity.id)}
                      disabled={savingOpportunity === opportunity.id}
                      title="Remove from saved"
                      className="p-2 rounded-xl text-slate-500 hover:text-red-300 hover:bg-red-500/10 disabled:opacity-50"
                    >
                      <BookmarkCheck className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

        </section>

        {/* =====================================================
            MY APPLICATIONS
        ====================================================== */}

        <section id="my-applications" className="mb-10">

          <div className="flex items-end justify-between mb-5">
            <div>
              <h3 className="text-2xl font-bold">
                My Applications
              </h3>

              <p className="text-sm text-slate-500 mt-1">
                Live pipeline status for every role you applied to.
              </p>
              <div className="flex flex-wrap items-center gap-2 mt-3 text-[10px] uppercase tracking-wider">
                <span className="px-2 py-1 rounded-md bg-slate-950 border border-slate-800 text-slate-500">Applied</span>
                <ChevronRight className="h-3 w-3 text-slate-700" />
                <span className="px-2 py-1 rounded-md bg-slate-950 border border-slate-800 text-slate-500">Review</span>
                <ChevronRight className="h-3 w-3 text-slate-700" />
                <span className="px-2 py-1 rounded-md bg-slate-950 border border-slate-800 text-slate-500">Shortlist</span>
                <ChevronRight className="h-3 w-3 text-slate-700" />
                <span className="px-2 py-1 rounded-md bg-slate-950 border border-slate-800 text-slate-500">Hire</span>
              </div>
            </div>

            <span className="text-sm text-slate-500">
              {myApplications.length} application
              {myApplications.length === 1 ? "" : "s"}
            </span>
          </div>

          {myApplications.length === 0 ? (
            <div className="bg-slate-900 border border-slate-800 rounded-2xl p-8 text-center">
              <BriefcaseBusiness className="h-8 w-8 text-slate-600 mx-auto" />

              <p className="font-semibold mt-3">
                No applications yet.
              </p>

              <p className="text-sm text-slate-500 mt-1">
                Reach an 80% match on a role and apply —
                it will show up here.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {myApplications.map(({ application, opportunity }) => (
                <div
                  key={application.opportunity_id}
                  className={`bg-slate-900 border rounded-2xl p-5 flex flex-col md:flex-row md:items-center justify-between gap-4 transition ${
                    normalizeStatus(application.status) === "hired"
                      ? "border-emerald-500/30 shadow-lg shadow-emerald-950/20"
                      : normalizeStatus(application.status) === "shortlisted"
                        ? "border-cyan-500/25"
                        : normalizeStatus(application.status) === "rejected"
                          ? "border-red-500/20"
                          : "border-slate-800 hover:border-slate-700"
                  }`}
                >
                  <div className="min-w-0">
                    <h4 className="font-bold truncate">
                      {opportunity?.title || "Opportunity"}
                    </h4>
                    <p className="text-sm text-slate-500 mt-1 truncate">
                      {opportunity?.company || "Company"}
                      {opportunity
                        ? ` • ${opportunity.location}`
                        : ""}
                    </p>

                    {application.recruiter_note &&
                      (normalizeStatus(application.status) === "shortlisted" ||
                        normalizeStatus(application.status) === "hired" ||
                        normalizeStatus(application.status) === "rejected") && (
                        <p className="mt-2 text-xs text-slate-400 bg-slate-950 border border-slate-800 rounded-lg px-3 py-2">
                          <span className="text-slate-500">
                            Recruiter note:{" "}
                          </span>
                          {application.recruiter_note}
                        </p>
                      )}
                  </div>

                  <div className="flex items-center gap-3 shrink-0">
                    <div className="text-right">
                      <p className="text-lg font-bold text-emerald-400">
                        {opportunity?.matchScore ?? "—"}%
                      </p>
                      <p className="text-[10px] text-slate-500 uppercase tracking-widest">
                        Match
                      </p>
                    </div>

                    <span
                      className={`text-xs px-3 py-1.5 rounded-lg border font-semibold ${statusClassName(
                        application.status
                      )}`}
                    >
                      {displayStatus(
                        application.status,
                        application.faculty_endorsed
                      )}
                    </span>

                    {canWithdraw(application.status) && (
                      <button
                        type="button"
                        onClick={() =>
                          withdrawApplication(application.opportunity_id)
                        }
                        disabled={
                          withdrawing === application.opportunity_id
                        }
                        className="text-xs text-slate-400 hover:text-red-300 border border-slate-700 hover:border-red-500/30 px-3 py-2 rounded-lg transition disabled:opacity-50"
                      >
                        {withdrawing === application.opportunity_id
                          ? "..."
                          : "Withdraw"}
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}

        </section>

        {/* =====================================================
            RECENT ASSESSMENTS
        ====================================================== */}

        <section className="mb-10">

          <div className="flex items-end justify-between mb-5">
            <div>
              <h3 className="text-2xl font-bold">
                Recent Assessments
              </h3>

              <p className="text-sm text-slate-500 mt-1">
                Your latest skill verification attempts.
              </p>
            </div>

            <button
              type="button"
              onClick={() => router.push("/student/assessments")}
              className="text-sm text-emerald-400 hover:text-emerald-300 font-semibold"
            >
              View all →
            </button>
          </div>

          {recentAssessments.length === 0 ? (
            <div className="bg-slate-900 border border-slate-800 rounded-2xl p-8 text-center">
              <Award className="h-8 w-8 text-slate-600 mx-auto" />

              <p className="font-semibold mt-3">
                No assessments taken yet.
              </p>

              <button
                type="button"
                onClick={() => goToAssessments()}
                className="mt-4 px-5 py-2.5 bg-emerald-500 hover:bg-emerald-400 text-slate-950 rounded-xl font-bold text-sm"
              >
                Take your first assessment
              </button>
            </div>
          ) : (
            <div className="grid md:grid-cols-2 lg:grid-cols-5 gap-4">
              {recentAssessments.map((assessment) => {
                const skill = skills.find(
                  (item) => item.id === assessment.skill_id
                );

                return (
                  <div
                    key={assessment.id}
                    className="bg-slate-900 border border-slate-800 rounded-2xl p-4"
                  >
                    <div className="flex items-center justify-between">
                      <span
                        className={`text-[10px] px-2 py-1 rounded-md border font-semibold ${
                          assessment.passed
                            ? "bg-emerald-500/10 text-emerald-400 border-emerald-500/20"
                            : "bg-red-500/10 text-red-400 border-red-500/20"
                        }`}
                      >
                        {assessment.passed ? "Passed" : "Failed"}
                      </span>

                      <span className="text-lg font-bold">
                        {assessment.overall_score ?? 0}%
                      </span>
                    </div>

                    <p className="font-semibold text-sm mt-3 truncate">
                      {skill?.name || "Skill"}
                    </p>

                    <p className="text-[11px] text-slate-500 mt-1">
                      {assessment.assessment_level
                        ? assessment.assessment_level.charAt(0).toUpperCase() +
                          assessment.assessment_level.slice(1)
                        : ""}
                      {assessment.created_at
                        ? ` • ${new Date(
                            assessment.created_at
                          ).toLocaleDateString()}`
                        : ""}
                    </p>
                  </div>
                );
              })}
            </div>
          )}

        </section>

        {/* =====================================================
            LEARNING
        ====================================================== */}

        <section id="learning" className="pb-8">

          <div className="mb-5">
            <h3 className="text-2xl font-bold">
              Recommended Learning
            </h3>

            <p className="text-sm text-slate-500 mt-1">
              Build the CSE skills you need for industry.
            </p>
          </div>

          <div className="grid md:grid-cols-3 gap-4">

            {skillGaps.slice(0, 3).map((skill) => (

              <div
                key={skill.id}
                className="bg-slate-900 border border-slate-800 rounded-2xl p-5"
              >

                <BookOpen className="h-5 w-5 text-emerald-400" />

                <h4 className="font-bold mt-4">
                  Improve {skill.name}
                </h4>

                <p className="text-sm text-slate-500 mt-2">
                  Current score: {skill.proficiency}%
                </p>

                <button
                  type="button"
                  onClick={() => router.push("/student/courses")}
                  className="mt-5 text-sm text-emerald-400 font-semibold flex items-center gap-2 hover:text-emerald-300 transition"
                >
                  Start Learning
                  <ArrowRight className="h-4 w-4" />
                </button>

              </div>

            ))}

            {skillGaps.length === 0 && (
              <div className="md:col-span-3 bg-slate-900 border border-slate-800 rounded-2xl p-6 text-center">
                <BookOpen className="h-7 w-7 text-emerald-400 mx-auto" />

                <p className="font-semibold mt-3">
                  You're doing well across your current skills.
                </p>
              </div>
            )}

          </div>

        </section>

      </div>
    </main>
    </RoleGate>
  );
}
