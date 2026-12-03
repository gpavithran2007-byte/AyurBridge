import { NextResponse } from "next/server";
import { requireApiUser, rateLimit } from "../../../lib/auth";

/*
 * Canonical skill levels. Must stay in sync with the Level type in
 * app/student/assessments/page.tsx and the values written by the
 * industry post form.
 */
const allowedLevels = [
  "beginner",
  "intermediate",
  "advanced",
  "expert",
];

const levelDescriptions: Record<string, string> = {
  beginner:
    "Foundation level. Test basic terminology, syntax, fundamental concepts, and simple understanding.",
  intermediate:
    "Core concepts level. Test understanding and straightforward application of fundamental concepts.",
  advanced:
    "Practical application level. Test code interpretation, debugging, practical usage, and problem solving.",
  expert:
    "Complex application level. Test advanced reasoning, optimization, edge cases, and challenging practical problems.",
};

const allowedSkills = [
  "Data Structures & Algorithms",
  "DBMS / SQL",
  "Java",
  "Python",
  "C++",
  "Web Development",
  "HTML/CSS",
];

type JsonRecord = Record<string, unknown>;

type AssessmentQuestion = {
  question: string;
  options: [string, string, string, string];
  answer: number;
  explanation: string;
};

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : "";
}

function getGeneratedText(payload: unknown): string | null {
  if (!isRecord(payload) || !Array.isArray(payload.candidates)) return null;

  const candidate = payload.candidates[0];
  if (!isRecord(candidate) || !isRecord(candidate.content)) return null;

  const { parts } = candidate.content;
  if (!Array.isArray(parts) || !isRecord(parts[0])) return null;

  const { text } = parts[0];
  return typeof text === "string" && text.trim() ? text : null;
}

function getQuestions(payload: unknown): AssessmentQuestion[] | null {
  if (!isRecord(payload) || !Array.isArray(payload.questions)) return null;
  if (payload.questions.length !== 10) return null;

  const questions: AssessmentQuestion[] = [];

  for (const item of payload.questions) {
    if (!isRecord(item) || !Array.isArray(item.options) || item.options.length !== 4) {
      return null;
    }

    const { question, options, answer, explanation } = item;
    if (
      typeof question !== "string" ||
      !question.trim() ||
      !options.every((option) => typeof option === "string" && option.trim()) ||
      typeof answer !== "number" ||
      !Number.isInteger(answer) ||
      answer < 0 ||
      answer > 3 ||
      typeof explanation !== "string" ||
      !explanation.trim()
    ) {
      return null;
    }

    questions.push({
      question,
      options: [options[0] as string, options[1] as string, options[2] as string, options[3] as string],
      answer,
      explanation,
    });
  }

  return questions;
}

export async function POST(request: Request) {
  try {
    /*
     * Only authenticated students may generate assessments, and each
     * account is rate-limited to protect the Gemini quota.
     */
    const gate = await requireApiUser(request, ["student"]);

    if (!gate.ok) {
      return NextResponse.json(
        { error: gate.message },
        { status: gate.status }
      );
    }

    const rate = rateLimit(`gemini:${gate.userId}`, 10, 10 * 60 * 1000);

    if (!rate.allowed) {
      return NextResponse.json(
        {
          error: `Too many assessments generated. Try again in ${rate.retryAfterSeconds} seconds.`,
        },
        {
          status: 429,
          headers: {
            "Retry-After": String(rate.retryAfterSeconds),
          },
        }
      );
    }

    const apiKey = process.env.GEMINI_API_KEY;

    if (!apiKey) {
      return NextResponse.json(
        {
          error:
            "GEMINI_API_KEY is not configured. Check your .env.local file and restart the dev server.",
        },
        { status: 500 }
      );
    }

    const body: unknown = await request.json();

    if (!isRecord(body)) {
      return NextResponse.json({ error: "Invalid request body." }, { status: 400 });
    }

    const skill = typeof body.skill === "string" ? body.skill.trim() : "";
    const level =
      typeof body.level === "string" ? body.level.toLowerCase().trim() : "";

    if (!skill) {
      return NextResponse.json(
        { error: "Skill is required." },
        { status: 400 }
      );
    }

    if (!allowedSkills.includes(skill)) {
      return NextResponse.json(
        { error: "This skill is not available for CSE assessments." },
        { status: 400 }
      );
    }

    if (!allowedLevels.includes(level)) {
      return NextResponse.json(
        { error: "Invalid assessment level." },
        { status: 400 }
      );
    }

    const prompt = `
You are an expert Computer Science technical assessment generator.

Generate EXACTLY 10 multiple-choice questions.

SKILL:
${skill}

ASSESSMENT LEVEL:
${level}

LEVEL DESCRIPTION:
${levelDescriptions[level]}

This is a COMPUTER SCIENCE assessment.

Generate questions ONLY about the selected skill.

QUESTION REQUIREMENTS:
- Exactly 10 questions.
- Every question must be relevant to ${skill}.
- Difficulty must strictly match ${level}.
- Each question must have exactly 4 options.
- There must be exactly one correct answer.
- Do not repeat questions.
- Avoid ambiguous questions.
- Do not use trick questions.
- Test actual understanding rather than only memorization.
- Use practical scenarios where appropriate.
- For programming skills, include code/output/debugging questions where appropriate.
- Do not make all questions definition-based.
- Each question needs a concise educational explanation.

Do not generate questions about unrelated academic subjects.

For DSA:
Include algorithms, data structures, complexity, problem solving, and practical reasoning.

For DBMS / SQL:
Include SQL, relational concepts, queries, normalization, transactions, indexing, and database reasoning.

For Java:
Include Java syntax, OOP, collections, exceptions, code behavior, and practical programming.

For Python:
Include Python syntax, data structures, functions, OOP, code behavior, debugging, and practical programming.

For C++:
Include C++ syntax, OOP, STL, memory concepts, code behavior, debugging, and practical programming.

For Web Development:
Include frontend/backend concepts, HTTP, APIs, web architecture, client-server concepts, and practical web development.

For HTML/CSS:
Include HTML structure, semantic HTML, forms, CSS selectors, layout, Flexbox, Grid, responsive design, and practical frontend concepts.

Return JSON ONLY.

Return exactly this structure:

{
  "questions": [
    {
      "question": "Question text",
      "options": [
        "Option A",
        "Option B",
        "Option C",
        "Option D"
      ],
      "answer": 0,
      "explanation": "Why this answer is correct."
    }
  ]
}

ANSWER RULES:
- answer must be a zero-based integer.
- 0 = first option
- 1 = second option
- 2 = third option
- 3 = fourth option

EXPLANATION RULES:
- Keep explanations concise.
- Explain why the correct answer is correct.
- Explain the relevant Computer Science concept.
`;

    // Give Gemini a reasonable time limit.
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 30000);

    let response: Response;

    try {
      const model = process.env.GEMINI_MODEL || "gemini-3.6-flash";

      response = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${apiKey}`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            contents: [
              {
                parts: [{ text: prompt }],
              },
            ],
            generationConfig: {
              temperature: 0.7,
              responseMimeType: "application/json",
            },
          }),
          signal: controller.signal,
        }
      );
    } catch (error: unknown) {
      if (error instanceof Error && error.name === "AbortError") {
        return NextResponse.json(
          {
            error:
              "Gemini took too long to respond. Please try starting the assessment again.",
          },
          { status: 504 }
        );
      }

      console.error("Gemini request error:", error);

      return NextResponse.json(
        {
          error:
            "Could not connect to the Gemini API. Check your internet connection and API configuration.",
        },
        { status: 502 }
      );
    } finally {
      clearTimeout(timeout);
    }

    // Read the response once.
    const responseText = await response.text();

    if (!response.ok) {
      console.error("Gemini API error:", {
        status: response.status,
        statusText: response.statusText,
        body: responseText,
      });

      let geminiMessage = "";

      try {
        const errorData: unknown = JSON.parse(responseText);
        if (isRecord(errorData) && isRecord(errorData.error)) {
          const { message, status } = errorData.error;
          geminiMessage =
            typeof message === "string"
              ? message
              : typeof status === "string"
                ? status
                : "";
        }
      } catch {
        // Ignore invalid error JSON.
      }

      return NextResponse.json(
        {
          error: `Gemini API error (${response.status})${
            geminiMessage ? `: ${geminiMessage}` : "."
          }`,
        },
        { status: 500 }
      );
    }

    let data: unknown;

    try {
      data = JSON.parse(responseText);
    } catch {
      console.error("Gemini returned non-JSON response:", responseText);

      return NextResponse.json(
        { error: "Gemini returned an invalid API response." },
        { status: 500 }
      );
    }

    const generatedText = getGeneratedText(data);

    if (!generatedText) {
      console.error("Gemini response:", data);

      return NextResponse.json(
        { error: "Gemini returned an empty response." },
        { status: 500 }
      );
    }

    let parsed: unknown;

    try {
      parsed = JSON.parse(generatedText);
    } catch {
      console.error("Invalid AI JSON:", generatedText);

      return NextResponse.json(
        { error: "Gemini returned invalid question data." },
        { status: 500 }
      );
    }

    const questions = getQuestions(parsed);

    if (!questions) {
      console.error("Invalid generated questions:", parsed);

      return NextResponse.json(
        { error: "Gemini generated an invalid question format." },
        { status: 500 }
      );
    }

    return NextResponse.json({
      questions,
      skill,
      level,
    });
  } catch (error: unknown) {
    console.error("Assessment generation error:", error);

    return NextResponse.json(
      {
        error:
          errorMessage(error) ||
          "Something went wrong while generating the assessment.",
      },
      { status: 500 }
    );
  }
}
