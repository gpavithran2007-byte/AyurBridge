"use client";

import React, { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Building2,
  ArrowLeft,
  BriefcaseBusiness,
  Plus,
  Trash2,
  Send,
  CheckCircle2,
  CalendarDays,
} from "lucide-react";

import { supabase } from "../../../lib/supabase";
import RoleGate from "../../components/RoleGate";

type Skill = {
  id: string;
  name: string;
  category: string;
};

type Level = "beginner" | "intermediate" | "advanced";

type RequiredSkill = {
  skill_id: string;
  name: string;
  category: string;
  proficiency: number;
  skill_level: Level;
  accept_higher_levels: boolean;
};

type ExistingSkillRow = {
  id: string;
  skill_id: string;
  required_proficiency: number;
  required_level: string | null;
  accept_higher_levels: boolean;
};

/*
 * Convert an ISO timestamp into the value shape a datetime-local
 * input expects (YYYY-MM-DDTHH:mm) in the user's local time.
 */
function isoToLocalInput(iso?: string | null) {
  if (!iso) return "";

  const date = new Date(iso);

  if (Number.isNaN(date.getTime())) return "";

  const pad = (n: number) => String(n).padStart(2, "0");

  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(
    date.getDate()
  )}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export default function PostOpportunityPage() {
  const router = useRouter();

  /*
   * Edit mode: /industry/post?id=<uuid> loads an existing posting and
   * turns the form into an editor. Read from window.location so the
   * page stays statically renderable (no useSearchParams boundary).
   */
  const [editId, setEditId] = useState<string | null>(null);
  const [loadingJob, setLoadingJob] = useState(false);
  const [existingSkillRowIds, setExistingSkillRowIds] = useState<string[]>([]);

  const [title, setTitle] = useState("");
  const [company, setCompany] = useState("");
  const [location, setLocation] = useState("");
  const [type, setType] = useState("internship");
  const [description, setDescription] = useState("");
  const [deadline, setDeadline] = useState("");

  const [skills, setSkills] = useState<Skill[]>([]);
  const [requiredSkills, setRequiredSkills] = useState<RequiredSkill[]>([]);

  const [selectedSkill, setSelectedSkill] = useState("");
  const [proficiency, setProficiency] = useState(70);
  const [skillLevel, setSkillLevel] = useState<Level>("intermediate");
  const [acceptHigherLevels, setAcceptHigherLevels] = useState(true);

  const [loadingSkills, setLoadingSkills] = useState(true);
  const [posting, setPosting] = useState(false);
  const [success, setSuccess] = useState("");
  const [error, setError] = useState("");

  /* Load available skills from Supabase */
  useEffect(() => {
    async function loadSkills() {
      const { data, error } = await supabase
        .from("skills")
        .select("id, name, category")
        .order("name");

      if (error) {
        setError(`Could not load skills: ${error.message}`);
      } else {
        setSkills(data || []);
      }

      setLoadingSkills(false);
    }

    loadSkills();
  }, []);

  /* Edit mode: load the opportunity and prefill the form */
  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get("id");

    if (!id) return;

    setEditId(id);
    setLoadingJob(true);

    (async () => {
      try {
        const { data: job, error: jobError } = await supabase
          .from("opportunities")
          .select(
            "id, title, company, location, opportunity_type, description, application_deadline"
          )
          .eq("id", id)
          .maybeSingle();

        if (jobError) throw jobError;

        if (!job) {
          setError("That role no longer exists.");
          setLoadingJob(false);
          return;
        }

        setTitle(job.title);
        setCompany(job.company);
        setLocation(job.location || "");
        setType(job.opportunity_type || "internship");
        setDescription(job.description || "");
        setDeadline(isoToLocalInput(job.application_deadline));

        const { data: skillRows, error: skillsLoadError } = await supabase
          .from("opportunity_skills")
          .select(
            "id, skill_id, required_proficiency, required_level, accept_higher_levels"
          )
          .eq("opportunity_id", id);

        if (skillsLoadError) throw skillsLoadError;

        const rows = (skillRows || []) as ExistingSkillRow[];
        setExistingSkillRowIds(rows.map((row) => row.id));

        /*
         * Map stored rows back onto form state. The stored
         * required_proficiency doubles as the importance weight (the
         * matching engine's convention), so reuse it for both.
         */
        const prefilled: RequiredSkill[] = [];

        for (const row of rows) {
          const skill = skills.find((s) => s.id === row.skill_id);

          prefilled.push({
            skill_id: row.skill_id,
            name: skill?.name || "Skill",
            category: skill?.category || "",
            proficiency: row.required_proficiency,
            skill_level: (row.required_level || "intermediate") as Level,
            accept_higher_levels: row.accept_higher_levels,
          });
        }

        setRequiredSkills(prefilled);
      } catch (err: any) {
        console.error(err);
        setError(err?.message || "Could not load the role for editing.");
      } finally {
        setLoadingJob(false);
      }
    })();
    // skills intentionally omitted: prefill resolves names best-effort if
    // the catalog is still loading, and categories are cosmetic only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /* Add a skill to the job */
  function addSkill() {
    if (!selectedSkill) return;

    const skill = skills.find((s) => s.id === selectedSkill);

    if (!skill) return;

    // Don't allow duplicate skills
    if (requiredSkills.some((s) => s.skill_id === skill.id)) {
      setError("This skill has already been added.");
      return;
    }

    setRequiredSkills([
      ...requiredSkills,
      {
        skill_id: skill.id,
        name: skill.name,
        category: skill.category,
        proficiency,
        skill_level: skillLevel,
        accept_higher_levels: acceptHigherLevels,
      },
    ]);

    setSelectedSkill("");
    setProficiency(70);
    setSkillLevel("intermediate");
    setAcceptHigherLevels(true);
    setError("");
  }

  /* Remove a skill */
  function removeSkill(skillId: string) {
    setRequiredSkills(
      requiredSkills.filter((skill) => skill.skill_id !== skillId)
    );
  }

  /* Update required percentage */
  function updateProficiency(skillId: string, value: number) {
    setRequiredSkills(
      requiredSkills.map((skill) =>
        skill.skill_id === skillId
          ? { ...skill, proficiency: value }
          : skill
      )
    );
  }

  /* Update required skill level */
  function updateSkillLevel(skillId: string, value: Level) {
    setRequiredSkills(
      requiredSkills.map((skill) =>
        skill.skill_id === skillId
          ? { ...skill, skill_level: value }
          : skill
      )
    );
  }

  /* Allow higher levels to satisfy a lower-level requirement */
  function updateAcceptHigherLevels(
    skillId: string,
    value: boolean
  ) {
    setRequiredSkills(
      requiredSkills.map((skill) =>
        skill.skill_id === skillId
          ? {
              ...skill,
              accept_higher_levels: value,
            }
          : skill
      )
    );
  }

  /* Submit opportunity (create or update) */
  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();

    setError("");
    setSuccess("");

    if (!title || !company || !location) {
      setError("Please fill in all opportunity details.");
      return;
    }

    if (requiredSkills.length === 0) {
      setError("Add at least one required skill.");
      return;
    }

    const invalidSkill = requiredSkills.find(
      (skill) =>
        skill.proficiency < 1 ||
        skill.proficiency > 100
    );

    if (invalidSkill) {
      setError(
        "Minimum skill score must be between 1% and 100%."
      );
      return;
    }

    if (
      deadline &&
      new Date(deadline).getTime() < Date.now() - 60_000
    ) {
      setError("The application deadline must be in the future.");
      return;
    }

    setPosting(true);

    try {
      const session = (await supabase.auth.getSession()).data.session;

      if (!session?.user) {
        throw new Error(
          "Your session expired. Refresh the page and sign in again."
        );
      }

      const postedBy =
        (session.user.user_metadata?.company as string | undefined) ||
        company;

      const payload = {
        title,
        company,
        location,
        opportunity_type: type,
        description: description.trim() || null,
        application_deadline: deadline
          ? new Date(deadline).toISOString()
          : null,
      };

      let opportunityId: string;

      if (editId) {
        /*
         * UPDATE PATH — RLS (migration 005) only lets the poster
         * company or an admin update the row.
         */
        const { error: updateError } = await supabase
          .from("opportunities")
          .update(payload)
          .eq("id", editId);

        if (updateError) {
          console.error(updateError);
          throw new Error(
            updateError.message || "Could not update the role."
          );
        }

        opportunityId = editId;
      } else {
        /*
         * CREATE PATH
         */
        const { data: opportunity, error: opportunityError } = await supabase
          .from("opportunities")
          .insert({
            ...payload,
            posted_by: postedBy,
          })
          .select("id")
          .single();

        if (opportunityError || !opportunity) {
          console.error(opportunityError);
          throw new Error(
            opportunityError?.message || "Could not create opportunity."
          );
        }

        opportunityId = opportunity.id;
      }

      /*
       * Sync required skills. Insert the new set FIRST and delete the old
       * rows afterwards — if the insert fails the original requirements
       * stay intact (no window where the role has no skills).
       */
      const skillRows = requiredSkills.map((skill) => ({
        opportunity_id: opportunityId,
        skill_id: skill.skill_id,
        required_proficiency: skill.proficiency,
        required_level: skill.skill_level,
        accept_higher_levels: skill.accept_higher_levels,
        importance: skill.proficiency,
      }));

      const { error: skillsError } = await supabase
        .from("opportunity_skills")
        .insert(skillRows);

      if (skillsError) {
        // In create mode roll the whole posting back so no broken role stays.
        if (!editId) {
          await supabase
            .from("opportunities")
            .delete()
            .eq("id", opportunityId);
        }

        console.error(skillsError);
        throw new Error(
          skillsError.message || "Could not save required skills."
        );
      }

      // Replace the previous requirement rows (edit mode only).
      if (editId && existingSkillRowIds.length > 0) {
        const { error: cleanupError } = await supabase
          .from("opportunity_skills")
          .delete()
          .in("id", existingSkillRowIds);

        if (cleanupError) {
          console.error(cleanupError);
          // Non-fatal: duplicates resolve to the newest rows client-side,
          // but surface it so the partner can refresh and re-save.
          setError(
            "Saved, but an old requirement row could not be removed. Re-save this role to clean it up."
          );
          setSuccess("Opportunity updated.");
          setPosting(false);
          return;
        }
      }

      setSuccess(
        editId
          ? "Opportunity updated successfully!"
          : "Opportunity posted successfully!"
      );

      setTimeout(() => {
        router.push("/industry");
      }, 1200);
    } catch (err: any) {
      setError(err.message || "Something went wrong.");
      setPosting(false);
    }
  }

  const heading = editId ? "Edit Opportunity" : "Post a New Opportunity";

  return (
    <RoleGate
      allowed={["industry"]}
      portalLabel="industry"
    >
    <main className="min-h-screen bg-slate-950 text-slate-100">

      {/* Header */}
      <header className="border-b border-slate-800 bg-slate-950/95 sticky top-0 z-20">
        <div className="max-w-5xl mx-auto px-6 py-4 flex items-center justify-between">

          <div className="flex items-center gap-3">
            <div className="h-10 w-10 rounded-xl bg-emerald-500 flex items-center justify-center">
              <Building2 className="h-5 w-5 text-slate-950" />
            </div>

            <div>
              <h1 className="font-bold text-xl">
                Hire<span className="text-emerald-400">Mesh</span>
              </h1>

              <p className="text-[10px] text-slate-500 uppercase tracking-widest">
                Industry Portal
              </p>
            </div>
          </div>

        </div>
      </header>

      <div className="max-w-5xl mx-auto px-6 py-8">

        {/* Back */}
        <button
          onClick={() => router.push("/industry")}
          className="flex items-center gap-2 text-sm text-slate-400 hover:text-white mb-7"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to Industry Dashboard
        </button>

        {/* Heading */}
        <div className="mb-8">
          <p className="text-emerald-400 text-xs uppercase tracking-widest font-semibold">
            Industry Partner
          </p>

          <h2 className="text-3xl font-bold mt-2">
            {heading}
          </h2>

          <p className="text-slate-400 mt-2">
            Define the skills your organization needs and the minimum
            proficiency required.
          </p>
        </div>

        {loadingJob ? (
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-10 text-center text-slate-400">
            Loading role for editing...
          </div>
        ) : (
        <form onSubmit={handleSubmit}>

          {/* Basic Details */}
          <section className="bg-slate-900 border border-slate-800 rounded-2xl p-6 mb-6">

            <div className="flex items-center gap-3 mb-6">
              <div className="h-9 w-9 rounded-xl bg-emerald-500/10 flex items-center justify-center">
                <BriefcaseBusiness className="h-5 w-5 text-emerald-400" />
              </div>

              <div>
                <h3 className="font-bold">
                  Opportunity Details
                </h3>

                <p className="text-xs text-slate-500">
                  Basic information about the role
                </p>
              </div>
            </div>

            <div className="grid md:grid-cols-2 gap-5">

              {/* Job Title */}
              <div className="md:col-span-2">
                <label className="text-sm font-medium text-slate-300">
                  Job / Internship Title
                </label>

                <input
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g. Java Software Developer Intern"
                  className="mt-2 w-full rounded-xl border border-slate-800 bg-slate-950 px-4 py-3 text-sm outline-none focus:border-emerald-500"
                />
              </div>

              {/* Company */}
              <div>
                <label className="text-sm font-medium text-slate-300">
                  Company / Organization
                </label>

                <input
                  value={company}
                  onChange={(e) => setCompany(e.target.value)}
                  placeholder="e.g. TCS"
                  className="mt-2 w-full rounded-xl border border-slate-800 bg-slate-950 px-4 py-3 text-sm outline-none focus:border-emerald-500"
                />
              </div>

              {/* Location */}
              <div>
                <label className="text-sm font-medium text-slate-300">
                  Location
                </label>

                <input
                  value={location}
                  onChange={(e) => setLocation(e.target.value)}
                  placeholder="e.g. Chennai / Remote"
                  className="mt-2 w-full rounded-xl border border-slate-800 bg-slate-950 px-4 py-3 text-sm outline-none focus:border-emerald-500"
                />
              </div>

              {/* Type */}
              <div>
                <label className="text-sm font-medium text-slate-300">
                  Opportunity Type
                </label>

                <select
                  value={type}
                  onChange={(e) => setType(e.target.value)}
                  className="mt-2 w-full rounded-xl border border-slate-800 bg-slate-950 px-4 py-3 text-sm outline-none focus:border-emerald-500"
                >
                  <option value="internship">Internship</option>
                  <option value="job">Full-time Job</option>
                  <option value="research">Research</option>
                </select>
              </div>

              {/* Deadline */}
              <div>
                <label className="text-sm font-medium text-slate-300 flex items-center gap-2">
                  <CalendarDays className="h-4 w-4 text-emerald-400" />
                  Application Deadline{" "}
                  <span className="text-xs text-slate-500 font-normal">
                    (optional)
                  </span>
                </label>

                <input
                  type="datetime-local"
                  value={deadline}
                  onChange={(e) => setDeadline(e.target.value)}
                  className="mt-2 w-full rounded-xl border border-slate-800 bg-slate-950 px-4 py-3 text-sm outline-none focus:border-emerald-500 [color-scheme:dark]"
                />

                <p className="text-[11px] text-slate-500 mt-1.5">
                  Students cannot apply after this moment. Leave empty for an
                  always-open role.
                </p>
              </div>

              {/* Description */}
              <div className="md:col-span-2">
                <label className="text-sm font-medium text-slate-300">
                  Role Description{" "}
                  <span className="text-xs text-slate-500 font-normal">
                    (optional)
                  </span>
                </label>

                <textarea
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  rows={4}
                  placeholder="What the student will work on, expectations, stipend, perks..."
                  className="mt-2 w-full rounded-xl border border-slate-800 bg-slate-950 px-4 py-3 text-sm outline-none focus:border-emerald-500 resize-y"
                />
              </div>

            </div>
          </section>

          {/* Skills */}
          <section className="bg-slate-900 border border-slate-800 rounded-2xl p-6 mb-6">

            <div className="mb-6">
              <h3 className="font-bold text-lg">
                Required Skills
              </h3>

              <p className="text-sm text-slate-500 mt-1">
                Select the skills required for this opportunity and define
                their minimum proficiency.
              </p>
            </div>

            {/* Add Skill */}
            <div className="grid md:grid-cols-[1fr_170px_150px_auto] gap-3 items-end">

              <div>
                <label className="text-xs text-slate-400">
                  Skill
                </label>

                <select
                  value={selectedSkill}
                  onChange={(e) => setSelectedSkill(e.target.value)}
                  disabled={loadingSkills}
                  className="mt-2 w-full rounded-xl border border-slate-800 bg-slate-950 px-4 py-3 text-sm outline-none focus:border-emerald-500"
                >
                  <option value="">
                    {loadingSkills
                      ? "Loading skills..."
                      : "Select a skill"}
                  </option>

                  {skills
                    .filter(
                      (skill) =>
                        !requiredSkills.some(
                          (selected) => selected.skill_id === skill.id
                        )
                    )
                    .map((skill) => (
                      <option key={skill.id} value={skill.id}>
                        {skill.name}
                      </option>
                    ))}
                </select>
              </div>

              <div>
                <label className="text-xs text-slate-400">
                  Minimum Skill Level
                </label>

                <select
                  value={skillLevel}
                  onChange={(e) =>
                    setSkillLevel(e.target.value as Level)
                  }
                  className="mt-2 w-full rounded-xl border border-slate-800 bg-slate-950 px-4 py-3 text-sm outline-none focus:border-emerald-500"
                >
                  <option value="beginner">Beginner</option>
                  <option value="intermediate">Intermediate</option>
                  <option value="advanced">Advanced</option>
                </select>
              </div>

              <div>
                <label className="text-xs text-slate-400">
                  Minimum Score %
                </label>

                <input
                  type="number"
                  min="1"
                  max="100"
                  value={proficiency}
                  onChange={(e) =>
                    setProficiency(Number(e.target.value))
                  }
                  className="mt-2 w-full rounded-xl border border-slate-800 bg-slate-950 px-4 py-3 text-sm outline-none focus:border-emerald-500"
                />
              </div>

              <button
                type="button"
                onClick={addSkill}
                className="flex items-center justify-center gap-2 bg-slate-800 hover:bg-slate-700 px-5 py-3 rounded-xl text-sm font-semibold"
              >
                <Plus className="h-4 w-4" />
                Add Skill
              </button>

            </div>

            {/* Selected Skills */}
            {requiredSkills.length > 0 && (
              <div className="mt-7 space-y-3">

                <p className="text-xs uppercase tracking-widest text-slate-500 font-semibold">
                  Selected Requirements
                </p>

                {requiredSkills.map((skill) => (
                  <div
                    key={skill.skill_id}
                    className="border border-slate-800 bg-slate-950 rounded-xl p-4"
                  >

                    <div className="flex flex-col md:flex-row md:items-center gap-4">

                      <div className="flex-1">
                        <p className="font-semibold">
                          {skill.name}
                        </p>

                        <p className="text-xs text-slate-500 mt-1">
                          {skill.category}
                        </p>

                        <div className="flex flex-wrap items-center gap-2 mt-3">
                          <span className="text-[11px] uppercase tracking-wider text-slate-500">
                            Minimum Level
                          </span>

                          <select
                            value={skill.skill_level}
                            onChange={(e) =>
                              updateSkillLevel(
                                skill.skill_id,
                                e.target.value as Level
                              )
                            }
                            className="rounded-lg border border-slate-800 bg-slate-900 px-2.5 py-1.5 text-xs outline-none focus:border-emerald-500"
                          >
                            <option value="beginner">Beginner</option>
                            <option value="intermediate">Intermediate</option>
                            <option value="advanced">Advanced</option>
                          </select>

                          <label className="flex items-center gap-2 text-xs text-slate-400 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={skill.accept_higher_levels}
                              onChange={(e) =>
                                updateAcceptHigherLevels(
                                  skill.skill_id,
                                  e.target.checked
                                )
                              }
                              className="accent-emerald-500"
                            />
                            Accept higher levels
                          </label>
                        </div>
                      </div>

                      <div className="flex items-center gap-3">

                        <input
                          type="number"
                          min="1"
                          max="100"
                          value={skill.proficiency}
                          onChange={(e) =>
                            updateProficiency(
                              skill.skill_id,
                              Number(e.target.value)
                            )
                          }
                          className="w-24 rounded-lg border border-slate-800 bg-slate-900 px-3 py-2 text-sm text-center"
                        />

                        <span className="text-sm text-slate-500">
                          minimum score
                        </span>

                        <button
                          type="button"
                          onClick={() => removeSkill(skill.skill_id)}
                          className="p-2 rounded-lg text-slate-500 hover:text-red-400 hover:bg-red-500/10"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>

                      </div>

                    </div>

                    {/* Percentage bar */}
                    <div className="mt-3 h-2 bg-slate-800 rounded-full overflow-hidden">
                      <div
                        className="h-full bg-emerald-500 rounded-full transition-all"
                        style={{
                          width: `${skill.proficiency}%`,
                        }}
                      />
                    </div>

                  </div>
                ))}

              </div>
            )}

          </section>

          {/* Error */}
          {error && (
            <div className="mb-5 rounded-xl border border-red-500/20 bg-red-500/5 px-4 py-3 text-sm text-red-300">
              {error}
            </div>
          )}

          {/* Success */}
          {success && (
            <div className="mb-5 flex items-center gap-2 rounded-xl border border-emerald-500/20 bg-emerald-500/5 px-4 py-3 text-sm text-emerald-300">
              <CheckCircle2 className="h-4 w-4" />
              {success}
            </div>
          )}

          {/* Submit */}
          <div className="flex justify-end">

            <button
              type="submit"
              disabled={posting}
              className="flex items-center justify-center gap-2 bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-slate-950 font-bold px-7 py-3.5 rounded-xl transition"
            >
              <Send className="h-4 w-4" />

              {posting
                ? editId
                  ? "Saving..."
                  : "Posting..."
                : editId
                  ? "Save Changes"
                  : "Post Opportunity"}

            </button>

          </div>

        </form>
        )}

      </div>
    </main>
    </RoleGate>
  );
}
