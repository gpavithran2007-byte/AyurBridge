"use client";

import React, { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  CheckCircle2,
  Clock3,
  GraduationCap,
  Lock,
  RotateCcw,
  Target,
  Trophy,
  XCircle,
} from "lucide-react";
import { supabase } from "../../../lib/supabase";

/*
 * Canonical skill levels. These match the values written by the industry
 * post form (opportunity_skills.required_level) and understood by the
 * student dashboard's job-match engine.
 */
type Level = "beginner" | "intermediate" | "advanced" | "expert";

type Question = {
  id: number;
  question: string;
  options: string[];
  answer: number;
  explanation: string;
};

type Skill = {
  id: string;
  name: string;
  category: string;
};

type StudentSkill = {
  skill_id: string;
  proficiency: number;
  skill_level: Level | null;
};

type AssessmentHistory = {
  skill_id: string;
  assessment_level: Level;
  overall_score: number;
  passed: boolean;
};

const PASS_MARK = 70;
const QUESTION_COUNT = 10;

const LEVEL_ORDER: Level[] = [
  "beginner",
  "intermediate",
  "advanced",
  "expert",
];

const LEVEL_RANK: Record<Level, number> = {
  beginner: 1,
  intermediate: 2,
  advanced: 3,
  expert: 4,
};

const ASSESSMENT_SKILLS = [
  "Data Structures & Algorithms",
  "DBMS / SQL",
  "Java",
  "Python",
  "Web Development",
  "C++",
  "HTML/CSS",
] as const;

const LEVEL_INFO: Record<
  Level,
  { title: string; subtitle: string }
> = {
  beginner: {
    title: "Beginner",
    subtitle: "Build your foundations",
  },
  intermediate: {
    title: "Intermediate",
    subtitle: "Master core concepts",
  },
  advanced: {
    title: "Advanced",
    subtitle: "Apply your knowledge",
  },
  expert: {
    title: "Expert",
    subtitle: "Handle complex challenges",
  },
};

/*
 * Normalize any level value stored in the database to the canonical
 * vocabulary.
 *
 * Accepts the canonical names directly, plus legacy numeric levels
 * (level1–level5) written by earlier versions of the assessment system:
 *   level1 -> beginner, level2 -> intermediate, level3 -> advanced,
 *   level4/level5 -> expert.
 */
function normalizeLevel(value: unknown): Level | null {
  if (typeof value !== "string") return null;

  const normalized = value.trim().toLowerCase();

  if ((LEVEL_ORDER as string[]).includes(normalized)) {
    return normalized as Level;
  }

  // Legacy numeric levels from the 5-level prototype.
  if (normalized === "level1") return "beginner";
  if (normalized === "level2") return "intermediate";
  if (normalized === "level3") return "advanced";
  if (normalized === "level4" || normalized === "level5") return "expert";

  return null;
}

function getNextLevel(level: Level | null): Level {
  if (!level) return "beginner";

  const index = LEVEL_ORDER.indexOf(level);
  return LEVEL_ORDER[Math.min(index + 1, LEVEL_ORDER.length - 1)];
}

export default function AssessmentsPage() {
  const router = useRouter();

  const [studentId, setStudentId] = useState<string | null>(null);
  const [skills, setSkills] = useState<Skill[]>([]);
  const [studentSkills, setStudentSkills] = useState<StudentSkill[]>([]);
  const [assessmentHistory, setAssessmentHistory] = useState<
    AssessmentHistory[]
  >([]);

  const [selectedSkill, setSelectedSkill] = useState("");
  const [selectedLevel, setSelectedLevel] = useState<Level>("beginner");

  const [questions, setQuestions] = useState<Question[]>([]);
  const [currentQuestion, setCurrentQuestion] = useState(0);
  const [answers, setAnswers] = useState<Record<number, number>>({});

  const [started, setStarted] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [saving, setSaving] = useState(false);
  const [score, setScore] = useState(0);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    loadStudent();
  }, []);

  async function loadStudent() {
    setLoading(true);
    setError("");

    try {
      const {
        data: { user },
        error: authError,
      } = await supabase.auth.getUser();

      if (authError) throw authError;

      if (!user) {
        router.push("/");
        return;
      }

      const email = user.email?.toLowerCase() || "";

      const { data: student, error: studentError } = await supabase
        .from("students")
        .select("id,email,user_id")
        // Quote the email so commas/parentheses in an address cannot
    // break the .or() filter expression.
    .or(`user_id.eq.${user.id},email.eq."${email}"`)
        .maybeSingle();

      if (studentError) throw studentError;
      if (!student) {
        throw new Error("No student profile is connected to this account.");
      }

      setStudentId(student.id);

      const { data: skillData, error: skillError } = await supabase
        .from("skills")
        .select("id,name,category")
        .order("name");

      if (skillError) throw skillError;

      const availableSkills = (skillData || []).filter((skill) =>
        (ASSESSMENT_SKILLS as readonly string[]).includes(skill.name)
      );

      setSkills(availableSkills);

      const requestedSkill =
        typeof window !== "undefined"
          ? new URLSearchParams(window.location.search).get("skill")
          : null;

      const matchingSkill = requestedSkill
        ? availableSkills.find(
            (skill) => skill.name.toLowerCase() === requestedSkill.toLowerCase()
          )
        : null;

      if (availableSkills.length) {
        setSelectedSkill(matchingSkill?.name || availableSkills[0].name);
      }

      const { data: studentSkillData, error: studentSkillError } = await supabase
        .from("student_skills")
        .select("skill_id,proficiency,skill_level")
        .eq("student_id", student.id);

      if (studentSkillError) {
        console.error("Could not load student skills:", studentSkillError);
      }

      const loadedStudentSkills: StudentSkill[] = (studentSkillData || []).map(
        (item) => ({
          skill_id: item.skill_id,
          proficiency: Number(item.proficiency) || 0,
          skill_level: normalizeLevel(item.skill_level),
        })
      );

      setStudentSkills(loadedStudentSkills);

      const { data: assessmentData, error: assessmentError } = await supabase
        .from("assessments")
        .select("skill_id,assessment_level,overall_score,passed")
        .eq("student_id", student.id);

      if (assessmentError) {
        console.error("Could not load assessment history:", assessmentError);
      }

      const loadedHistory: AssessmentHistory[] = (assessmentData || [])
        .map((item) => {
          const level = normalizeLevel(item.assessment_level);
          if (!level) return null;

          return {
            skill_id: item.skill_id,
            assessment_level: level,
            overall_score: Number(item.overall_score) || 0,
            passed: Boolean(item.passed),
          };
        })
        .filter((item): item is AssessmentHistory => item !== null);

      setAssessmentHistory(loadedHistory);

      if (matchingSkill) {
        const highestPassed = getHighestPassedFromHistory(
          matchingSkill.id,
          loadedHistory
        );
        const seededLevel = normalizeLevel(
          loadedStudentSkills.find((item) => item.skill_id === matchingSkill.id)
            ?.skill_level
        );
        setSelectedLevel(getNextLevel(highestPassed || seededLevel));
      }
    } catch (err: any) {
      console.error(err);
      setError(err?.message || "Unable to load assessment system.");
    } finally {
      setLoading(false);
    }
  }

  function getHighestPassedFromHistory(
    skillId: string,
    history = assessmentHistory
  ): Level | null {
    const passed = history.filter(
      (item) => item.skill_id === skillId && item.passed
    );

    if (!passed.length) return null;

    return passed.reduce<Level>((highest, item) =>
      LEVEL_RANK[item.assessment_level] > LEVEL_RANK[highest]
        ? item.assessment_level
        : highest
    , "beginner");
  }

  const selectedSkillRecord = useMemo(() => {
    const skill = skills.find((item) => item.name === selectedSkill);
    if (!skill) return null;

    return (
      studentSkills.find((item) => item.skill_id === skill.id) || null
    );
  }, [selectedSkill, skills, studentSkills]);

  function levelIsUnlocked(level: Level) {
    if (!selectedSkill) return false;
    if (LEVEL_RANK[level] === 1) return true;

    const skill = skills.find((item) => item.name === selectedSkill);
    if (!skill) return false;

    const highestPassed = getHighestPassedFromHistory(skill.id);
    const seededLevel = normalizeLevel(selectedSkillRecord?.skill_level);
    const highestKnownRank = Math.max(
      highestPassed ? LEVEL_RANK[highestPassed] : 0,
      seededLevel ? LEVEL_RANK[seededLevel] : 0
    );

    return highestKnownRank >= LEVEL_RANK[level] - 1;
  }

  function selectSkill(skill: Skill) {
    setSelectedSkill(skill.name);

    const highestPassed = getHighestPassedFromHistory(skill.id);
    const seededLevel = normalizeLevel(
      studentSkills.find((item) => item.skill_id === skill.id)?.skill_level
    );

    setSelectedLevel(getNextLevel(highestPassed || seededLevel));
    setError("");
  }

  async function startAssessment() {
    setError("");

    if (!selectedSkill) {
      setError("Please select a skill.");
      return;
    }

    if (!levelIsUnlocked(selectedLevel)) {
      setError(
        `${LEVEL_INFO[selectedLevel].title} is locked. Pass the previous level first.`
      );
      return;
    }

    setGenerating(true);
    setStarted(false);
    setSubmitted(false);
    setQuestions([]);
    setAnswers({});
    setCurrentQuestion(0);
    setScore(0);

    try {
      /*
       * The generate route validates the session, so send the access
       * token explicitly instead of relying on ambient state.
       */
      const session = (await supabase.auth.getSession()).data.session;

      if (!session) {
        setError("Your session expired. Refresh the page and sign in again.");
        return;
      }

      const response = await fetch("/api/generate-assessment", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${session.access_token}`,
        },
        body: JSON.stringify({
          skill: selectedSkill,
          level: selectedLevel,
        }),
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data?.error || "Unable to generate assessment.");
      }

      if (!Array.isArray(data.questions) || data.questions.length !== QUESTION_COUNT) {
        throw new Error("AI did not return exactly 10 questions.");
      }

      const valid = data.questions.every(
        (item: any) =>
          item &&
          typeof item.question === "string" &&
          item.question.trim() &&
          Array.isArray(item.options) &&
          item.options.length === 4 &&
          item.options.every(
            (option: any) => typeof option === "string" && option.trim()
          ) &&
          Number.isInteger(item.answer) &&
          item.answer >= 0 &&
          item.answer <= 3
      );

      if (!valid) {
        throw new Error("AI returned an invalid question format.");
      }

      const normalizedQuestions: Question[] = data.questions.map(
        (item: any, index: number) => ({
          id: index + 1,
          question: item.question.trim(),
          options: item.options.map((option: string) => option.trim()),
          answer: item.answer,
          explanation:
            typeof item.explanation === "string" && item.explanation.trim()
              ? item.explanation.trim()
              : "Explanation not provided for this question.",
        })
      );

      setQuestions(normalizedQuestions);
      setStarted(true);
    } catch (err: any) {
      console.error("Assessment generation error:", err);
      setError(err?.message || "Unable to generate the assessment.");
    } finally {
      setGenerating(false);
    }
  }

  function chooseAnswer(answerIndex: number) {
    if (submitted) return;

    setAnswers((current) => ({
      ...current,
      [currentQuestion]: answerIndex,
    }));
  }

  async function submitAssessment() {
    if (submitted || saving) return;

    if (questions.length !== QUESTION_COUNT) {
      setError("This assessment is not ready to submit.");
      return;
    }

    const unanswered = questions.filter(
      (_, index) => answers[index] === undefined
    ).length;

    if (unanswered > 0) {
      const confirmed = window.confirm(
        `You have ${unanswered} unanswered question${unanswered === 1 ? "" : "s"}. Unanswered questions will be marked incorrect. Submit anyway?`
      );

      if (!confirmed) return;
    }

    setSaving(true);
    setError("");

    const correct = questions.reduce(
      (total, question, index) =>
        total + (answers[index] === question.answer ? 1 : 0),
      0
    );

    const finalScore = Math.round((correct / questions.length) * 100);
    const passed = finalScore >= PASS_MARK;

    setScore(finalScore);
    setSubmitted(true);

    try {
      const skillRecord = skills.find((skill) => skill.name === selectedSkill);

      if (studentId && skillRecord) {
        const { error: assessmentError } = await supabase
          .from("assessments")
          .insert({
            student_id: studentId,
            skill_id: skillRecord.id,
            assessment_level: selectedLevel,
            overall_score: finalScore,
            passed,
          });

        if (assessmentError) {
          console.error("Assessment save error:", assessmentError);
          setError(
            "Result calculated successfully, but it could not be saved to your profile."
          );
        } else {
          setAssessmentHistory((current) => [
            ...current,
            {
              skill_id: skillRecord.id,
              assessment_level: selectedLevel,
              overall_score: finalScore,
              passed,
            },
          ]);
        }

        if (passed) {
          const existingLevel = normalizeLevel(selectedSkillRecord?.skill_level);
          const existingRank = existingLevel ? LEVEL_RANK[existingLevel] : 0;
          const newRank = LEVEL_RANK[selectedLevel];
          const shouldUpdate =
            newRank > existingRank ||
            (newRank === existingRank &&
              finalScore > (selectedSkillRecord?.proficiency || 0));

          if (shouldUpdate) {
            /*
             * Upsert instead of update: if this is the student's first
             * assessment for the skill there is no student_skills row yet,
             * and a plain update would silently match zero rows.
             */
            const { error: updateError } = await supabase
              .from("student_skills")
              .upsert(
                {
                  student_id: studentId,
                  skill_id: skillRecord.id,
                  proficiency: finalScore,
                  skill_level: selectedLevel,
                  verification_status: "verified",
                },
                { onConflict: "student_id,skill_id" }
              );

            if (updateError) {
              console.error("Student skill update error:", updateError);
            } else {
              /*
               * Refresh local state immediately: the level-unlock logic and
               * the selected-skill record derive from studentSkills, so the
               * next level must be selectable without a page reload.
               */
              setStudentSkills((current) => {
                const existing = current.find(
                  (item) => item.skill_id === skillRecord.id
                );

                if (existing) {
                  return current.map((item) =>
                    item.skill_id === skillRecord.id
                      ? {
                          ...item,
                          proficiency: finalScore,
                          skill_level: selectedLevel,
                        }
                      : item
                  );
                }

                return [
                  ...current,
                  {
                    skill_id: skillRecord.id,
                    proficiency: finalScore,
                    skill_level: selectedLevel,
                  },
                ];
              });
            }
          }
        }
      }
    } catch (err) {
      console.error("Assessment save error:", err);
      setError(
        "Result calculated successfully, but there was a problem saving it."
      );
    } finally {
      setSaving(false);
    }
  }

  function resetAssessment() {
    setStarted(false);
    setSubmitted(false);
    setQuestions([]);
    setCurrentQuestion(0);
    setAnswers({});
    setScore(0);
    setError("");
  }

  function goToQuestion(index: number) {
    if (index < 0 || index >= questions.length) return;
    setCurrentQuestion(index);
    setError("");
  }

  if (loading) {
    return (
      <main className="min-h-screen bg-slate-950 text-white flex items-center justify-center">
        <div className="flex items-center gap-3 text-emerald-400">
          <div className="h-5 w-5 border-2 border-emerald-400 border-t-transparent rounded-full animate-spin" />
          Loading assessments...
        </div>
      </main>
    );
  }

  if (error && !studentId) {
    return (
      <main className="min-h-screen bg-slate-950 text-white p-8">
        <div className="max-w-xl mx-auto bg-red-950/30 border border-red-500/30 rounded-2xl p-6">
          <h1 className="text-xl font-bold text-red-400">Assessment unavailable</h1>
          <p className="text-slate-400 mt-2">{error}</p>
          <button
            onClick={() => router.push("/student")}
            className="mt-5 px-4 py-2 bg-slate-800 rounded-xl"
          >
            Back to Student Portal
          </button>
        </div>
      </main>
    );
  }

  if (submitted) {
    const passed = score >= PASS_MARK;
    const correctCount = Math.round((score / 100) * questions.length);

    return (
      <main className="min-h-screen bg-slate-950 text-white">
        <header className="border-b border-slate-800 bg-slate-950">
          <div className="max-w-6xl mx-auto px-6 py-4 flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="h-10 w-10 rounded-xl bg-emerald-500 flex items-center justify-center">
                <GraduationCap className="h-5 w-5 text-slate-950" />
              </div>
              <div>
                <p className="font-bold">Assessment Result</p>
                <p className="text-xs text-slate-500">{selectedSkill}</p>
              </div>
            </div>
            <button
              onClick={() => router.push("/student")}
              className="text-sm text-slate-400 hover:text-white"
            >
              Back to Dashboard
            </button>
          </div>
        </header>

        <div className="max-w-4xl mx-auto px-6 py-10">
          <section className="bg-slate-900 border border-slate-800 rounded-3xl p-8 text-center">
            {passed ? (
              <div className="h-20 w-20 rounded-full bg-emerald-500/10 border border-emerald-500/30 mx-auto flex items-center justify-center">
                <Trophy className="h-10 w-10 text-emerald-400" />
              </div>
            ) : (
              <div className="h-20 w-20 rounded-full bg-red-500/10 border border-red-500/30 mx-auto flex items-center justify-center">
                <XCircle className="h-10 w-10 text-red-400" />
              </div>
            )}

            <p className="text-xs uppercase tracking-widest text-slate-500 mt-6">
              {LEVEL_INFO[selectedLevel].title}
            </p>
            <h1 className="text-3xl font-bold mt-2">Assessment Complete</h1>
            <div
              className={`text-6xl font-bold mt-8 ${
                passed ? "text-emerald-400" : "text-red-400"
              }`}
            >
              {score}%
            </div>
            <p className="text-slate-400 mt-3">
              {passed
                ? `You passed ${LEVEL_INFO[selectedLevel].title}.`
                : `You need ${PASS_MARK}% to pass this level.`}
            </p>

            <div className="grid sm:grid-cols-3 gap-3 mt-8">
              <div className="bg-slate-950 border border-slate-800 rounded-xl p-4">
                <p className="text-xl font-bold">{questions.length}</p>
                <p className="text-xs text-slate-500 mt-1">Questions</p>
              </div>
              <div className="bg-slate-950 border border-slate-800 rounded-xl p-4">
                <p className="text-xl font-bold">{correctCount}</p>
                <p className="text-xs text-slate-500 mt-1">Correct</p>
              </div>
              <div className="bg-slate-950 border border-slate-800 rounded-xl p-4">
                <p
                  className={`text-xl font-bold ${
                    passed ? "text-emerald-400" : "text-red-400"
                  }`}
                >
                  {passed ? "PASSED" : "FAILED"}
                </p>
                <p className="text-xs text-slate-500 mt-1">Result</p>
              </div>
            </div>

            {error && (
              <div className="mt-5 text-sm text-amber-300 bg-amber-500/10 border border-amber-500/20 rounded-xl p-3 text-left">
                {error}
              </div>
            )}

            <div className="flex flex-col sm:flex-row gap-3 mt-8">
              <button
                onClick={resetAssessment}
                className="flex-1 flex items-center justify-center gap-2 bg-slate-800 hover:bg-slate-700 py-3 rounded-xl font-semibold"
              >
                <RotateCcw className="h-4 w-4" />
                Retake
              </button>
              <button
                onClick={() => router.push("/student")}
                className="flex-1 flex items-center justify-center gap-2 bg-emerald-500 hover:bg-emerald-400 text-slate-950 py-3 rounded-xl font-bold"
              >
                <CheckCircle2 className="h-4 w-4" />
                Return to Skills
              </button>
            </div>
          </section>

          <section className="mt-8">
            <h2 className="text-xl font-bold mb-4">Answer Review</h2>
            <div className="space-y-3">
              {questions.map((item, index) => {
                const selected = answers[index];
                const isCorrect = selected === item.answer;

                return (
                  <article
                    key={item.id}
                    className="bg-slate-900 border border-slate-800 rounded-xl p-4"
                  >
                    <div className="flex gap-3">
                      {isCorrect ? (
                        <CheckCircle2 className="h-5 w-5 text-emerald-400 shrink-0" />
                      ) : (
                        <XCircle className="h-5 w-5 text-red-400 shrink-0" />
                      )}
                      <div className="min-w-0">
                        <p className="font-semibold">
                          {index + 1}. {item.question}
                        </p>
                        <p className="text-xs text-slate-500 mt-2">
                          Your answer: {selected !== undefined ? item.options[selected] : "Not answered"}
                        </p>
                        <p className="text-xs text-slate-500 mt-1">
                          Correct answer: <span className="text-emerald-400">{item.options[item.answer]}</span>
                        </p>
                        <p className="text-sm text-slate-400 mt-3 leading-relaxed">
                          {item.explanation}
                        </p>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          </section>
        </div>
      </main>
    );
  }

  if (started && questions[currentQuestion]) {
    const question = questions[currentQuestion];
    const selectedAnswer = answers[currentQuestion];
    const answeredCount = Object.keys(answers).length;
    const progress = Math.round(((answeredCount / questions.length) * 100));

    return (
      <main className="min-h-screen bg-slate-950 text-white">
        {/* Dedicated assessment page */}
        <header className="border-b border-slate-800 bg-slate-950">
          <div className="max-w-7xl mx-auto px-5 sm:px-8 py-4 flex items-center justify-between gap-4">
            <div className="flex items-center gap-3 min-w-0">
              <div className="h-10 w-10 rounded-xl bg-emerald-500 flex items-center justify-center shrink-0">
                <Target className="h-5 w-5 text-slate-950" />
              </div>
              <div className="min-w-0">
                <p className="font-bold truncate">{selectedSkill}</p>
                <p className="text-xs text-slate-500">
                  {LEVEL_INFO[selectedLevel].title} Assessment
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 text-xs text-slate-500 shrink-0">
              <Clock3 className="h-4 w-4" />
              {questions.length} Questions
            </div>
          </div>
        </header>

        <div className="max-w-7xl mx-auto px-5 sm:px-8 py-6 lg:py-8">
          <div className="grid lg:grid-cols-[minmax(0,1fr)_280px] gap-6 items-start">
            {/* Main question area */}
            <section className="min-w-0">
              <div className="flex items-center justify-between text-xs text-slate-500 mb-2">
                <span>
                  Question {currentQuestion + 1} of {questions.length}
                </span>
                <span>{answeredCount}/{questions.length} answered</span>
              </div>

              <div className="h-2 bg-slate-800 rounded-full overflow-hidden mb-6">
                <div
                  className="h-full bg-emerald-500 rounded-full transition-all"
                  style={{ width: `${progress}%` }}
                />
              </div>

              <div className="bg-slate-900 border border-slate-800 rounded-3xl p-6 sm:p-8">
                <div className="flex items-center gap-2 text-emerald-400 text-xs font-semibold uppercase tracking-widest">
                  <BookOpen className="h-4 w-4" />
                  {LEVEL_INFO[selectedLevel].title}
                </div>

                <h1 className="text-xl sm:text-2xl font-bold leading-relaxed mt-5">
                  {question.question}
                </h1>

                <div className="space-y-3 mt-7">
                  {question.options.map((option, index) => {
                    const selected = selectedAnswer === index;

                    return (
                      <button
                        key={index}
                        type="button"
                        onClick={() => chooseAnswer(index)}
                        className={`w-full text-left p-4 rounded-xl border transition ${
                          selected
                            ? "border-emerald-500 bg-emerald-500/10"
                            : "border-slate-800 bg-slate-950 hover:border-slate-700"
                        }`}
                      >
                        <div className="flex items-center gap-4">
                          <div
                            className={`h-9 w-9 rounded-lg flex items-center justify-center text-sm font-bold shrink-0 ${
                              selected
                                ? "bg-emerald-500 text-slate-950"
                                : "bg-slate-800 text-slate-400"
                            }`}
                          >
                            {String.fromCharCode(65 + index)}
                          </div>
                          <span
                            className={
                              selected
                                ? "text-white font-semibold"
                                : "text-slate-300"
                            }
                          >
                            {option}
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>

                {error && (
                  <div className="mt-5 text-sm text-red-300 bg-red-500/10 border border-red-500/20 rounded-xl p-3">
                    {error}
                  </div>
                )}

                {/* Sketch navigation: Previous + Next + early Submit */}
                <div className="grid grid-cols-3 gap-3 mt-8">
                  <button
                    type="button"
                    disabled={currentQuestion === 0}
                    onClick={() => goToQuestion(currentQuestion - 1)}
                    className="flex items-center justify-center gap-2 px-3 sm:px-5 py-3 rounded-xl bg-slate-800 hover:bg-slate-700 disabled:opacity-30 disabled:cursor-not-allowed font-semibold"
                  >
                    <ArrowLeft className="h-4 w-4" />
                    <span className="hidden sm:inline">Prev</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => goToQuestion(currentQuestion + 1)}
                    disabled={currentQuestion === questions.length - 1}
                    className="flex items-center justify-center gap-2 px-3 sm:px-5 py-3 rounded-xl bg-slate-800 hover:bg-slate-700 disabled:opacity-30 disabled:cursor-not-allowed font-semibold"
                  >
                    <span className="hidden sm:inline">Next</span>
                    <ArrowRight className="h-4 w-4" />
                  </button>

                  <button
                    type="button"
                    disabled={saving}
                    onClick={submitAssessment}
                    className="flex items-center justify-center gap-2 px-3 sm:px-5 py-3 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-40 disabled:cursor-not-allowed text-slate-950 font-bold"
                  >
                    <span className="hidden sm:inline">
                      {saving ? "Saving..." : "Submit"}
                    </span>
                    <CheckCircle2 className="h-4 w-4" />
                  </button>
                </div>
              </div>
            </section>

            {/* Sketch question switcher */}
            <aside className="bg-slate-900 border border-slate-800 rounded-2xl p-5 lg:sticky lg:top-6">
              <div className="flex items-center justify-between mb-4">
                <div>
                  <p className="font-bold">Questions</p>
                  <p className="text-xs text-slate-500 mt-1">
                    Switch questions anytime
                  </p>
                </div>
                <span className="text-xs text-slate-500">
                  {answeredCount}/{questions.length}
                </span>
              </div>

              <div className="grid grid-cols-5 gap-2">
                {questions.map((item, index) => {
                  const answered = answers[index] !== undefined;
                  const active = currentQuestion === index;

                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => goToQuestion(index)}
                      aria-label={`Go to question ${index + 1}`}
                      className={`h-10 rounded-lg text-sm font-bold border transition ${
                        active
                          ? "border-emerald-400 bg-emerald-500 text-slate-950"
                          : answered
                          ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-300"
                          : "border-slate-700 bg-slate-950 text-slate-400 hover:border-slate-500"
                      }`}
                    >
                      {index + 1}
                    </button>
                  );
                })}
              </div>

              <div className="mt-5 pt-4 border-t border-slate-800 space-y-2 text-xs text-slate-500">
                <div className="flex items-center gap-2">
                  <span className="h-2.5 w-2.5 rounded-full bg-emerald-500" />
                  Current question
                </div>
                <div className="flex items-center gap-2">
                  <span className="h-2.5 w-2.5 rounded-full bg-emerald-500/40" />
                  Answered
                </div>
                <div className="flex items-center gap-2">
                  <span className="h-2.5 w-2.5 rounded-full bg-slate-700" />
                  Unanswered
                </div>
              </div>

              <button
                type="button"
                disabled={saving}
                onClick={submitAssessment}
                className="w-full mt-5 py-3 rounded-xl border border-emerald-500/40 text-emerald-400 hover:bg-emerald-500/10 font-semibold disabled:opacity-40"
              >
                {saving ? "Saving..." : "Submit Assessment"}
              </button>
            </aside>
          </div>
        </div>
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-slate-950 text-white">
      <header className="border-b border-slate-800 bg-slate-950">
        <div className="max-w-6xl mx-auto px-6 py-4 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <button
              onClick={() => router.push("/student")}
              className="h-9 w-9 rounded-xl bg-slate-800 hover:bg-slate-700 flex items-center justify-center"
              aria-label="Back to student portal"
            >
              <ArrowLeft className="h-4 w-4" />
            </button>
            <div>
              <h1 className="font-bold text-xl">Skill Assessments</h1>
              <p className="text-xs text-slate-500">Demonstrate your CSE competency</p>
            </div>
          </div>
          <GraduationCap className="h-6 w-6 text-emerald-400" />
        </div>
      </header>

      <div className="max-w-6xl mx-auto px-6 py-10">
        <div className="max-w-2xl mb-8">
          <p className="text-xs text-emerald-400 uppercase tracking-widest font-semibold">
            Skill Assessment
          </p>
          <h2 className="text-3xl font-bold mt-2">Assess your skills</h2>
          <p className="text-slate-400 mt-2">
            Choose a CSE skill and assessment level. Each assessment has {QUESTION_COUNT} AI-generated questions and requires {PASS_MARK}% to pass.
          </p>
        </div>

        {error && (
          <div className="mb-6 text-sm text-red-300 bg-red-500/10 border border-red-500/20 rounded-xl p-4">
            {error}
          </div>
        )}

        <section>
          <div className="flex items-center justify-between mb-4">
            <div>
              <h3 className="text-xl font-bold">1. Choose a Skill</h3>
              <p className="text-sm text-slate-500 mt-1">Select the skill you want to demonstrate.</p>
            </div>
            <span className="text-xs text-slate-500">{skills.length} available</span>
          </div>

          <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-4">
            {skills.map((skill) => {
              const active = selectedSkill === skill.name;
              const record = studentSkills.find((item) => item.skill_id === skill.id);

              return (
                <button
                  key={skill.id}
                  type="button"
                  onClick={() => selectSkill(skill)}
                  className={`text-left rounded-2xl border p-5 transition ${
                    active
                      ? "border-emerald-500/60 bg-emerald-500/10"
                      : "border-slate-800 bg-slate-900 hover:border-slate-700"
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="font-bold">{skill.name}</p>
                      <p className="text-xs text-slate-500 mt-1">{skill.category}</p>
                    </div>
                    {record && (
                      <span className="text-emerald-400 font-bold text-sm">
                        {record.proficiency}%
                      </span>
                    )}
                  </div>
                  {record?.skill_level && (
                    <div className="mt-4">
                      <span className="text-[11px] px-2 py-1 rounded-md bg-slate-800 text-slate-300">
                        {LEVEL_INFO[record.skill_level].title}
                      </span>
                    </div>
                  )}
                </button>
              );
            })}
          </div>
        </section>

        <section className="mt-10">
          <div className="mb-4">
            <h3 className="text-xl font-bold">2. Choose Assessment Level</h3>
            <p className="text-sm text-slate-500 mt-1">Higher levels unlock after demonstrated competency.</p>
          </div>

          <div className="grid md:grid-cols-2 lg:grid-cols-4 gap-4">
            {LEVEL_ORDER.map((level) => {
              const info = LEVEL_INFO[level];
              const unlocked = levelIsUnlocked(level);
              const active = selectedLevel === level;

              return (
                <button
                  key={level}
                  type="button"
                  disabled={!unlocked}
                  onClick={() => {
                    setSelectedLevel(level);
                    setError("");
                  }}
                  className={`text-left rounded-2xl border p-5 transition ${
                    !unlocked
                      ? "border-slate-800 bg-slate-950 opacity-50 cursor-not-allowed"
                      : active
                      ? "border-emerald-500/60 bg-emerald-500/10"
                      : "border-slate-800 bg-slate-900 hover:border-slate-700"
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <div
                      className={`h-10 w-10 rounded-xl flex items-center justify-center ${
                        unlocked
                          ? "bg-emerald-500/10 text-emerald-400"
                          : "bg-slate-800 text-slate-600"
                      }`}
                    >
                      {unlocked ? <Target className="h-5 w-5" /> : <Lock className="h-5 w-5" />}
                    </div>
                    {!unlocked && (
                      <span className="text-[10px] text-slate-600 uppercase tracking-widest">Locked</span>
                    )}
                  </div>
                  <h4 className="font-bold text-lg mt-5">{info.title}</h4>
                  <p className="text-sm text-slate-500 mt-1">{info.subtitle}</p>
                  <div className="flex items-center justify-between mt-5">
                    <span className="text-xs text-slate-500">10 questions</span>
                    <span className="text-xs text-emerald-400 font-semibold">Pass {PASS_MARK}%+</span>
                  </div>
                </button>
              );
            })}
          </div>
        </section>

        <section className="mt-10">
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 flex flex-col md:flex-row md:items-center justify-between gap-5">
            <div>
              <p className="text-xs text-slate-500 uppercase tracking-widest">Selected Assessment</p>
              <h3 className="text-xl font-bold mt-1">
                {selectedSkill || "Choose a skill"} • {LEVEL_INFO[selectedLevel].title}
              </h3>
              <p className="text-sm text-slate-500 mt-1">10 questions • {PASS_MARK}% required to pass</p>
            </div>

            <button
              type="button"
              onClick={startAssessment}
              disabled={generating || !selectedSkill || !levelIsUnlocked(selectedLevel)}
              className="flex items-center justify-center gap-2 px-7 py-3.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-30 disabled:cursor-not-allowed text-slate-950 font-bold"
            >
              {generating ? "Generating..." : "Start Assessment"}
              {generating ? (
                <div className="h-4 w-4 border-2 border-slate-950 border-t-transparent rounded-full animate-spin" />
              ) : (
                <ArrowRight className="h-4 w-4" />
              )}
            </button>
          </div>
        </section>

        {/* ASSESSMENT HISTORY */}
        <section className="mt-10">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h3 className="text-xl font-bold">Assessment History</h3>
              <p className="text-sm text-slate-500 mt-1">
                Your completed assessment attempts and results.
              </p>
            </div>
            <span className="text-xs text-slate-500">
              {assessmentHistory.length} attempt{assessmentHistory.length === 1 ? "" : "s"}
            </span>
          </div>

          {assessmentHistory.length === 0 ? (
            <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 text-center">
              <p className="text-slate-400 font-medium">No assessment history yet.</p>
              <p className="text-sm text-slate-600 mt-1">
                Complete your first assessment and it will appear here.
              </p>
            </div>
          ) : (
            <div className="bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="bg-slate-950 border-b border-slate-800">
                    <tr>
                      <th className="text-left px-5 py-4 font-semibold text-slate-400">Skill</th>
                      <th className="text-left px-5 py-4 font-semibold text-slate-400">Level</th>
                      <th className="text-left px-5 py-4 font-semibold text-slate-400">Score</th>
                      <th className="text-left px-5 py-4 font-semibold text-slate-400">Result</th>
                    </tr>
                  </thead>
                  <tbody>
                    {[...assessmentHistory].reverse().map((record, index) => {
                      const skill = skills.find((item) => item.id === record.skill_id);
                      return (
                        <tr key={`${record.skill_id}-${record.assessment_level}-${index}`} className="border-b border-slate-800 last:border-0">
                          <td className="px-5 py-4 font-medium text-white">
                            {skill?.name || "Unknown skill"}
                          </td>
                          <td className="px-5 py-4 text-slate-300">
                            {LEVEL_INFO[record.assessment_level].title}
                          </td>
                          <td className="px-5 py-4 font-semibold text-white">
                            {record.overall_score}%
                          </td>
                          <td className="px-5 py-4">
                            <span
                              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold ${
                                record.passed
                                  ? "bg-emerald-500/10 text-emerald-400"
                                  : "bg-red-500/10 text-red-400"
                              }`}
                            >
                              {record.passed ? "Passed" : "Failed"}
                            </span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </section>
      </div>
    </main>
  );
}
