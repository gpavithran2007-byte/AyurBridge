"use client";

import React, { useEffect, useMemo, useState } from "react";
import {
  ShieldCheck,
  Users,
  TrendingUp,
  AlertTriangle,
  Building2,
  BriefcaseBusiness,
  RefreshCw,
  LogOut,
  Award,
  User,
  Target,
} from "lucide-react";
import { supabase } from "../../lib/supabase";
import RoleGate from "../components/RoleGate";

type Skill = {
  id: string;
  name: string;
  category: string;
};

type StudentSkill = {
  student_id: string;
  skill_id: string;
  proficiency: number;
};

type Student = {
  id: string;
  name: string;
  degree: string;
  year_of_study: number | null;
};

type Opportunity = {
  id: string;
  title: string;
  company: string;
};

type Application = {
  opportunity_id: string;
  status: string | null;
};

type SkillStat = {
  id: string;
  name: string;
  category: string;
  average: number;
  studentCount: number;
};

const TARGET_PROFICIENCY = 70;

export default function AdminPage() {
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");

  const [students, setStudents] = useState<Student[]>([]);
  const [skills, setSkills] = useState<Skill[]>([]);
  const [studentSkills, setStudentSkills] = useState<StudentSkill[]>([]);
  const [opportunities, setOpportunities] = useState<Opportunity[]>([]);
  const [applications, setApplications] = useState<Application[]>([]);
  const [assessmentCount, setAssessmentCount] = useState(0);

  useEffect(() => {
    loadAdminData();
  }, []);

  async function loadAdminData() {
    setLoading(true);
    setLoadError("");

    try {
      const [
        studentsResult,
        skillsResult,
        studentSkillsResult,
        opportunitiesResult,
        applicationsResult,
        assessmentsResult,
      ] = await Promise.all([
        supabase
          .from("students")
          .select("id,name,degree,year_of_study")
          .order("name"),
        supabase.from("skills").select("id,name,category").order("name"),
        supabase
          .from("student_skills")
          .select("student_id,skill_id,proficiency"),
        supabase.from("opportunities").select("id,title,company"),
        supabase
          .from("applications")
          .select("opportunity_id,status")
          .limit(1000),
        supabase
          .from("assessments")
          .select("id", { count: "exact", head: true }),
      ]);

      if (studentsResult.error) throw studentsResult.error;
      if (skillsResult.error) throw skillsResult.error;
      if (studentSkillsResult.error) throw studentSkillsResult.error;
      if (opportunitiesResult.error) throw opportunitiesResult.error;

      if (applicationsResult.error) {
        console.warn(
          "Applications unavailable:",
          applicationsResult.error.message
        );
      }
      if (assessmentsResult.error) {
        console.warn(
          "Assessments unavailable:",
          assessmentsResult.error.message
        );
      }

      setStudents(studentsResult.data || []);
      setSkills(skillsResult.data || []);
      setStudentSkills(studentSkillsResult.data || []);
      setOpportunities(opportunitiesResult.data || []);
      setApplications(applicationsResult.data || []);
      setAssessmentCount(assessmentsResult.count ?? 0);
    } catch (err: any) {
      console.error("Admin dashboard error:", err);
      setLoadError(err?.message || "Could not load admin analytics.");
    } finally {
      setLoading(false);
    }
  }

  // Per-student readiness = average of that student's skill proficiencies.
  const readinessByStudent = useMemo(() => {
    const result: Record<string, number> = {};

    students.forEach((student) => {
      const currentSkills = studentSkills.filter(
        (item) => item.student_id === student.id
      );

      if (currentSkills.length === 0) {
        result[student.id] = 0;
        return;
      }

      result[student.id] = Math.round(
        currentSkills.reduce(
          (total, item) => total + (item.proficiency || 0),
          0
        ) / currentSkills.length
      );
    });

    return result;
  }, [students, studentSkills]);

  const averageReadiness = useMemo(() => {
    const values = students
      .map((student) => readinessByStudent[student.id])
      .filter((value) => value > 0);

    if (values.length === 0) return null;

    return Math.round(
      values.reduce((total, value) => total + value, 0) / values.length
    );
  }, [students, readinessByStudent]);

  const studentsNeedingAttention = useMemo(
    () =>
      students.filter(
        (student) => (readinessByStudent[student.id] || 0) < TARGET_PROFICIENCY
      ).length,
    [students, readinessByStudent]
  );

  // Average proficiency per skill across all students who have it.
  const skillStats = useMemo<SkillStat[]>(() => {
    return skills
      .map((skill) => {
        const rows = studentSkills.filter((item) => item.skill_id === skill.id);

        return {
          id: skill.id,
          name: skill.name,
          category: skill.category,
          studentCount: rows.length,
          average:
            rows.length === 0
              ? 0
              : Math.round(
                  rows.reduce(
                    (total, item) => total + (item.proficiency || 0),
                    0
                  ) / rows.length
                ),
        };
      })
      .filter((stat) => stat.studentCount > 0)
      .sort((a, b) => a.average - b.average);
  }, [skills, studentSkills]);

  const topSkillDeficit = skillStats[0];

  const applicationsByStatus = useMemo(() => {
    const counts: Record<string, number> = {};

    applications.forEach((application) => {
      const status = (application.status || "applied").toLowerCase();
      counts[status] = (counts[status] || 0) + 1;
    });

    return counts;
  }, [applications]);

  const opportunitiesWithApplicants = useMemo(
    () =>
      new Set(applications.map((application) => application.opportunity_id))
        .size,
    [applications]
  );

  function readinessStatus(average: number) {
    const gap = TARGET_PROFICIENCY - average;

    if (gap <= 0) {
      return {
        label: "Meets Target",
        className: "bg-emerald-500/10 text-emerald-400",
      };
    }

    if (gap >= 25) {
      return {
        label: "Critical Gap",
        className: "bg-red-500/10 text-red-400",
      };
    }

    return {
      label: "Gap",
      className: "bg-amber-500/10 text-amber-400",
    };
  }

  async function logout() {
    await supabase.auth.signOut();
    // The unified login lives at "/"; /login just redirects there.
    window.location.href = "/";
  }

  return (
    <RoleGate allowed={["admin"]} portalLabel="admin">
    <main className="min-h-screen bg-slate-950 text-slate-100">
      {/* Header */}
      <header className="border-b border-slate-800 bg-slate-950/95 sticky top-0 z-20">
        <div className="max-w-7xl mx-auto px-6 py-4 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="h-10 w-10 rounded-xl bg-emerald-500 flex items-center justify-center">
              <ShieldCheck className="h-5 w-5 text-slate-950" />
            </div>

            <div>
              <h1 className="font-bold text-xl">
                Hire<span className="text-emerald-400">Mesh</span>
              </h1>
              <p className="text-[10px] text-slate-500 uppercase tracking-widest">
                Institutional Admin
              </p>
            </div>
          </div>

          <div className="hidden sm:flex items-center gap-6 text-sm text-slate-400">
            <span className="text-emerald-400">TPO Analytics</span>
            <button
              type="button"
              onClick={logout}
              className="flex items-center gap-2 hover:text-red-400 transition"
            >
              <LogOut className="h-4 w-4" />
              Logout
            </button>
          </div>
        </div>
      </header>

      <div className="max-w-7xl mx-auto px-6 py-8">
        {/* Heading */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-8">
          <div>
            <p className="text-emerald-400 text-xs uppercase tracking-widest font-semibold">
              Institutional Analytics
            </p>

            <h2 className="text-3xl font-bold mt-2">
              Placement & Skills Overview
            </h2>

            <p className="text-slate-400 mt-2">
              Monitor cohort readiness, skill deficits and industry engagement.
            </p>
          </div>

          <button
            type="button"
            onClick={loadAdminData}
            disabled={loading}
            className="flex items-center justify-center gap-2 bg-slate-800 hover:bg-slate-700 disabled:opacity-50 px-5 py-3 rounded-xl text-sm font-semibold"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
            Refresh
          </button>
        </div>

        {loadError && (
          <div className="mb-6 bg-red-950/30 border border-red-500/30 text-red-300 rounded-xl p-4">
            {loadError}
          </div>
        )}

        {loading ? (
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-10 text-center text-slate-400">
            Loading institution analytics...
          </div>
        ) : (
          <>
            {/* Main Metrics */}
            <div className="grid md:grid-cols-4 gap-4 mb-8">
              <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5">
                <Users className="h-5 w-5 text-emerald-400 mb-3" />
                <p className="text-3xl font-bold">{students.length}</p>
                <p className="text-sm text-slate-500 mt-1">Enrolled Students</p>
              </div>

              <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5">
                <TrendingUp className="h-5 w-5 text-emerald-400 mb-3" />
                <p className="text-3xl font-bold">
                  {averageReadiness !== null ? `${averageReadiness}%` : "—"}
                </p>
                <p className="text-sm text-slate-500 mt-1">
                  Average Student Readiness
                </p>
              </div>

              <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5">
                <AlertTriangle className="h-5 w-5 text-amber-400 mb-3" />
                <p className="text-xl font-bold">
                  {topSkillDeficit ? topSkillDeficit.name : "—"}
                </p>
                <p className="text-sm text-slate-500 mt-1">Top Skill Deficit</p>
              </div>

              <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5">
                <Building2 className="h-5 w-5 text-emerald-400 mb-3" />
                <p className="text-3xl font-bold">{opportunities.length}</p>
                <p className="text-sm text-slate-500 mt-1">
                  Live Opportunities
                </p>
              </div>
            </div>

            {/* Cohort insight */}
            <div
              className={`mb-8 rounded-2xl border p-5 flex items-start gap-4 ${
                studentsNeedingAttention > 0
                  ? "border-amber-500/20 bg-amber-500/5"
                  : "border-emerald-500/20 bg-emerald-500/5"
              }`}
            >
              <div className="h-10 w-10 rounded-xl bg-amber-500/10 flex items-center justify-center shrink-0">
                {studentsNeedingAttention > 0 ? (
                  <AlertTriangle className="h-5 w-5 text-amber-400" />
                ) : (
                  <Target className="h-5 w-5 text-emerald-400" />
                )}
              </div>

              <div>
                <h3
                  className={`font-bold ${
                    studentsNeedingAttention > 0
                      ? "text-amber-300"
                      : "text-emerald-300"
                  }`}
                >
                  {studentsNeedingAttention > 0
                    ? `${studentsNeedingAttention} student${
                        studentsNeedingAttention === 1 ? "" : "s"
                      } below the ${TARGET_PROFICIENCY}% readiness benchmark`
                    : "All students meet the readiness benchmark"}
                </h3>
                <p className="text-sm text-slate-400 mt-1">
                  {assessmentCount} assessment attempt
                  {assessmentCount === 1 ? "" : "s"} recorded •{" "}
                  {applications.length} application
                  {applications.length === 1 ? "" : "s"} across{" "}
                  {opportunitiesWithApplicants} of {opportunities.length}{" "}
                  opportunities
                </p>
              </div>
            </div>

            {/* Skill gap analysis */}
            <section className="mb-10">
              <div className="mb-5">
                <h3 className="text-xl font-bold">
                  Cohort Skill Gap Analysis
                </h3>
                <p className="text-sm text-slate-500 mt-1">
                  Average proficiency per skill across all assessed students.
                </p>
              </div>

              {skillStats.length === 0 ? (
                <div className="bg-slate-900 border border-slate-800 rounded-2xl p-8 text-center">
                  <Award className="h-8 w-8 text-slate-600 mx-auto" />
                  <p className="font-semibold mt-3">No skill data yet</p>
                  <p className="text-sm text-slate-500 mt-1">
                    Skill averages appear once students take assessments.
                  </p>
                </div>
              ) : (
                <div className="bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden">
                  {/* Table header */}
                  <div className="hidden md:grid grid-cols-[2fr_1fr_1fr_1.2fr] gap-4 px-6 py-4 border-b border-slate-800 text-xs uppercase tracking-wider text-slate-500">
                    <span>Skill Domain</span>
                    <span>Average</span>
                    <span>Target</span>
                    <span>Status</span>
                  </div>

                  {skillStats.map((stat) => {
                    const status = readinessStatus(stat.average);
                    const gap = TARGET_PROFICIENCY - stat.average;

                    return (
                      <div
                        key={stat.id}
                        className="grid md:grid-cols-[2fr_1fr_1fr_1.2fr] gap-4 px-6 py-5 border-b border-slate-800 last:border-0"
                      >
                        <div>
                          <p className="font-semibold">{stat.name}</p>
                          <p className="text-xs text-slate-500 mt-1">
                            {stat.studentCount} student
                            {stat.studentCount === 1 ? "" : "s"} assessed
                          </p>
                          <div className="w-full max-w-md h-2 bg-slate-800 rounded-full mt-3 overflow-hidden">
                            <div
                              className={`h-full rounded-full ${
                                gap <= 0 ? "bg-emerald-500" : "bg-amber-400"
                              }`}
                              style={{
                                width: `${Math.min(100, stat.average)}%`,
                              }}
                            />
                          </div>
                        </div>

                        <div className="flex items-center font-bold">
                          {stat.average}%
                        </div>

                        <div className="flex items-center text-slate-400">
                          {TARGET_PROFICIENCY}%
                        </div>

                        <div className="flex items-center">
                          <span
                            className={`text-xs px-3 py-1.5 rounded-lg ${status.className}`}
                          >
                            {status.label}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            {/* Applications + Students overview */}
            <section className="grid lg:grid-cols-2 gap-6">
              <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6">
                <div className="flex items-center gap-2 mb-5">
                  <BriefcaseBusiness className="h-5 w-5 text-emerald-400" />
                  <h3 className="text-lg font-bold">Application Pipeline</h3>
                </div>

                {applications.length === 0 ? (
                  <p className="text-sm text-slate-500 py-6 text-center">
                    No applications have been submitted yet.
                  </p>
                ) : (
                  <div className="space-y-3">
                    {[
                      "applied",
                      "mentor_endorsed",
                      "shortlisted",
                      "hired",
                      "rejected",
                      "withdrawn",
                    ].map((status) => {
                      const count = applicationsByStatus[status] || 0;
                      const percent =
                        applications.length > 0
                          ? Math.round((count / applications.length) * 100)
                          : 0;

                      return (
                        <div key={status}>
                          <div className="flex items-center justify-between text-sm">
                            <span className="text-slate-300 capitalize">
                              {status.replace("_", " ")}
                            </span>
                            <span className="font-semibold">
                              {count} ({percent}%)
                            </span>
                          </div>
                          <div className="h-2 bg-slate-800 rounded-full mt-2 overflow-hidden">
                            <div
                              className="h-full bg-emerald-500 rounded-full"
                              style={{ width: `${percent}%` }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6">
                <div className="flex items-center gap-2 mb-5">
                  <User className="h-5 w-5 text-emerald-400" />
                  <h3 className="text-lg font-bold">
                    Students Needing Attention
                  </h3>
                </div>

                {studentsNeedingAttention === 0 ? (
                  <p className="text-sm text-slate-500 py-6 text-center">
                    Every student is at or above the readiness benchmark.
                  </p>
                ) : (
                  <div className="space-y-2 max-h-72 overflow-y-auto">
                    {students
                      .filter(
                        (student) =>
                          (readinessByStudent[student.id] || 0) <
                          TARGET_PROFICIENCY
                      )
                      .sort(
                        (a, b) =>
                          (readinessByStudent[a.id] || 0) -
                          (readinessByStudent[b.id] || 0)
                      )
                      .map((student) => (
                        <div
                          key={student.id}
                          className="flex items-center justify-between bg-slate-950 border border-slate-800 rounded-xl px-4 py-3"
                        >
                          <div className="min-w-0">
                            <p className="font-semibold truncate">
                              {student.name}
                            </p>
                            <p className="text-xs text-slate-500 truncate">
                              {student.degree || "Student"}
                              {student.year_of_study
                                ? ` • Year ${student.year_of_study}`
                                : ""}
                            </p>
                          </div>
                          <span className="font-bold text-amber-400 shrink-0 ml-3">
                            {readinessByStudent[student.id] || 0}%
                          </span>
                        </div>
                      ))}
                  </div>
                )}
              </div>
            </section>
          </>
        )}
      </div>
    </main>
    </RoleGate>
  );
}
