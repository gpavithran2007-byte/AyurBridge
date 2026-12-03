-- HireMesh: normalize skill-level vocabulary
--
-- The assessment system previously stored levels as level1..level5 while the
-- dashboards and the industry post form use beginner/intermediate/advanced/
-- expert. This migration translates all existing rows to the canonical
-- vocabulary. It is idempotent: running it again changes nothing.
--
-- Mapping:
--   level1       -> beginner
--   level2       -> intermediate
--   level3       -> advanced
--   level4       -> expert
--   level5       -> expert
--
-- Run once in the Supabase SQL editor. Additive only: no rows are dropped.

-- 1. student_skills.skill_level
update public.student_skills
set skill_level = case skill_level
  when 'level1' then 'beginner'
  when 'level2' then 'intermediate'
  when 'level3' then 'advanced'
  when 'level4' then 'expert'
  when 'level5' then 'expert'
  else skill_level
end
where skill_level in ('level1', 'level2', 'level3', 'level4', 'level5');

-- 2. opportunity_skills.required_level (canonical column)
update public.opportunity_skills
set required_level = case required_level
  when 'level1' then 'beginner'
  when 'level2' then 'intermediate'
  when 'level3' then 'advanced'
  when 'level4' then 'expert'
  when 'level5' then 'expert'
  else required_level
end
where required_level in ('level1', 'level2', 'level3', 'level4', 'level5');

-- 3. opportunity_skills.minimum_level (legacy column, still read as fallback)
update public.opportunity_skills
set minimum_level = case minimum_level
  when 'level1' then 'beginner'
  when 'level2' then 'intermediate'
  when 'level3' then 'advanced'
  when 'level4' then 'expert'
  when 'level5' then 'expert'
  else minimum_level
end
where minimum_level in ('level1', 'level2', 'level3', 'level4', 'level5');

-- 4. assessments.assessment_level
update public.assessments
set assessment_level = case assessment_level
  when 'level1' then 'beginner'
  when 'level2' then 'intermediate'
  when 'level3' then 'advanced'
  when 'level4' then 'expert'
  when 'level5' then 'expert'
  else assessment_level
end
where assessment_level in ('level1', 'level2', 'level3', 'level4', 'level5');
