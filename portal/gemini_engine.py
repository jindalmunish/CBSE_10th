import json
import os
import random
from pathlib import Path
from typing import Any, Dict, List, Optional

import pypdf
from dotenv import load_dotenv
from google import genai
from google.genai import types

ROOT_DIR = Path(__file__).resolve().parent.parent
load_dotenv(ROOT_DIR / ".env")


def _get_client() -> genai.Client:
    api_key = os.getenv("GEMINI_API_KEY", "").strip()
    if not api_key or api_key == "your_gemini_api_key_here":
        raise RuntimeError(
            "GEMINI_API_KEY is not configured. Please add your key in the .env file."
        )
    return genai.Client(api_key=api_key, http_options=types.HttpOptions(timeout=90000))


def _get_model_candidates() -> List[str]:
    primary = os.getenv("GEMINI_MODEL", "gemini-3-flash-preview").strip() or "gemini-3-flash-preview"
    fallbacks = [
        primary,
        "gemini-3-flash-preview",
        "gemini-3.1-flash-lite",
        "gemini-flash-lite-latest",
        "gemini-flash-latest",
    ]
    seen = set()
    return [m for m in fallbacks if not (m in seen or seen.add(m))]


def _generate_json_with_fallback(
    client: genai.Client, contents: Any, temperature: float
) -> Dict[str, Any]:
    last_exc: Optional[Exception] = None
    for model_name in _get_model_candidates():
        try:
            response = client.models.generate_content(
                model=model_name,
                contents=contents,
                config=types.GenerateContentConfig(
                    response_mime_type="application/json",
                    temperature=temperature,
                ),
            )
            return json.loads(response.text)
        except Exception as exc:
            last_exc = exc
            msg = str(exc)
            if any(
                code in msg
                for code in (
                    "503",
                    "504",
                    "404",
                    "429",
                    "UNAVAILABLE",
                    "DEADLINE_EXCEEDED",
                    "NOT_FOUND",
                    "timeout",
                )
            ):
                continue
            raise
    raise RuntimeError(f"All Gemini models failed. Last error: {last_exc}")


def extract_pdf_snippet(pdf_path: Path, max_chars: int = 8000) -> str:
    """Extract readable text from a PDF up to max_chars."""
    if not pdf_path.exists():
        return ""
    try:
        reader = pypdf.PdfReader(str(pdf_path))
        chunks: List[str] = []
        total = 0
        for page in reader.pages:
            txt = (page.extract_text() or "").strip()
            if txt:
                chunks.append(txt)
                total += len(txt)
            if total >= max_chars:
                break
        return "\n".join(chunks)[:max_chars]
    except Exception as exc:
        return f"[Could not extract {pdf_path.name}: {exc}]"


def gather_subject_context(subject_meta: Dict[str, Any], subject_name: str) -> str:
    """Collect syllabus, sample paper, and available NCERT/old-paper context."""
    parts: List[str] = []

    syl_rel = subject_meta.get("syllabus_pdf", "")
    if syl_rel:
        txt = extract_pdf_snippet(ROOT_DIR / syl_rel, max_chars=7000)
        if txt:
            parts.append(f"--- OFFICIAL 2026-27 SYLLABUS ({subject_name}) ---\n{txt}")

    for sqp_rel in subject_meta.get("sqp_pdfs", [])[:2]:
        txt = extract_pdf_snippet(ROOT_DIR / sqp_rel, max_chars=6000)
        if txt:
            parts.append(f"--- OFFICIAL SAMPLE PAPER / MS ({Path(sqp_rel).name}) ---\n{txt}")

    # Include any NCERT / old papers / student uploads matching the subject folder
    subj_map = {
        "Mathematics": "maths",
        "Science": "science",
        "Social Science": "social_science",
        "English": "english",
        "Hindi Course-A": "hindi_a",
        "Punjabi": "punjabi",
        "Information Technology (IT)": "it_402",
    }
    slug = subj_map.get(subject_name, subject_name.lower().split()[0])
    for folder_name in ["ncert_books", "old_papers", "student_uploads"]:
        folder = ROOT_DIR / "materials" / folder_name
        sub_folder = folder / slug
        search_root = sub_folder if sub_folder.exists() else folder
        if not search_root.exists():
            continue
        candidates = sorted(search_root.rglob("*.pdf"))
        if folder_name == "old_papers" and len(candidates) > 3:
            random.shuffle(candidates)
        count = 0
        for pdf in candidates:
            txt = extract_pdf_snippet(pdf, max_chars=2500)
            if txt and len(txt.strip()) >= 100 and not txt.startswith("[Could not"):
                parts.append(f"--- {folder_name.upper()}: {pdf.name} ---\n{txt}")
                count += 1
            if count >= 3:
                break

    return "\n\n".join(parts)


def generate_exam_paper(
    subject: str,
    subject_meta: Dict[str, Any],
    chapters: List[str],
    question_plan: Dict[str, int],
    difficulty: str,
    maths_level: str,
    duration_min: int,
    weak_areas: Optional[List[Dict[str, Any]]] = None,
    recent_questions: Optional[List[str]] = None,
) -> Dict[str, Any]:
    """Generate a CBSE 2026-27 aligned exam paper as structured JSON."""
    client = _get_client()
    context = gather_subject_context(subject_meta, subject)
    excluded = subject_meta.get("excluded_topics", [])

    total_marks = (
        question_plan.get("mcq_1m", 0) * 1
        + question_plan.get("vsa_2m", 0) * 2
        + question_plan.get("sa_3m", 0) * 3
        + question_plan.get("case_4m", 0) * 4
        + question_plan.get("la_5m", 0) * 5
    )

    weak_block = ""
    if weak_areas:
        weak_block = f"""
ADAPTIVE WEAK-AREA FOCUS (Student previously got questions wrong or spent excessive time here — include more practice questions targeting these areas within the selected scope):
{json.dumps(weak_areas[:8], indent=2)}
"""

    difficulty_rule = (
        "Set the paper at an authentic, practical CBSE Class 10 Board Exam level — slightly above medium difficulty (~55% Medium-Hard application & competency questions, ~25% Hard/tricky board-level questions, ~20% Easy fundamentals), matching real CBSE board papers."
        if difficulty == "CBSE Standard Mix"
        else f"Follow this exact requested difficulty / focus: {difficulty}."
    )

    medium_note = (
        f"Write all questions in {subject} language."
        if subject in ("Hindi Course-A", "Punjabi")
        else "Student is English Medium: write ALL questions, options, and explanations strictly in clear English."
    )

    ch_weights = [
        c for c in subject_meta.get("chapters", [])
        if not chapters or c.get("name") in chapters
    ]
    avoid_block = ""
    if recent_questions:
        avoid_block = f"""
DO NOT REPEAT PREVIOUSLY ASKED QUESTIONS (Create fresh variations with different numbers/wording):
{json.dumps(recent_questions[:25], indent=2)}
"""

    prompt = f"""
You are a senior CBSE Class 10 board paper setter for Academic Session 2026-27.
Create a strictly syllabus-compliant test paper with these exact specifications:

- Subject: {subject} (Code: {subject_meta.get('code', '')})
- {medium_note}
- Maths Level (if Maths): {maths_level}
- Selected Chapters / Scope: {', '.join(chapters) if chapters else 'Full Syllabus'}
- Official CBSE Unit/Chapter Weightages: {json.dumps(ch_weights)}
- Difficulty / Focus: {difficulty} ({difficulty_rule})
- Total Duration: {duration_min} minutes
- Exact Question Counts Required:
  * 1-mark MCQs (or Assertion-Reason): {question_plan.get('mcq_1m', 0)}
  * 2-mark VSA (written): {question_plan.get('vsa_2m', 0)}
  * 3-mark SA (written): {question_plan.get('sa_3m', 0)}
  * 4-mark Case/Source-Based (written, with sub-parts): {question_plan.get('case_4m', 0)}
  * 5-mark LA (written): {question_plan.get('la_5m', 0)}
- Total Marks: {total_marks}
{weak_block}
{avoid_block}
ORIGINALITY & WEIGHTAGE RULES:
1. NEVER copy questions verbatim from old/sample papers or previous tests. Use earlier papers ONLY as a pattern guide and generate FRESH, similar-pattern questions with changed numbers, scenarios, and wording.
2. PROPORTIONAL WEIGHTAGE: Chapters/units with higher CBSE `unit_marks` MUST receive proportionally more questions and higher-mark (4M/5M) questions than lower-weightage units.
CRITICAL FORMATTING RULE FOR MATH & SCIENCE:
- Write all mathematical expressions cleanly using LaTeX `$...$` (e.g. `$x^2 + 5x + 6 = 0$`, `$\\frac{3}{4}$`, `$\\sqrt{2}$`, `$\\angle ABC = 90^\\circ$`) with proper spacing between English words and math expressions. Never mash numbers, variables, or symbols directly into English words.

CRITICAL EXCLUSION RULE (2026-27 CBSE Syllabus):
Do NOT include any questions from these deleted or formative-only topics:
{json.dumps(excluded, indent=2)}

REFERENCE MATERIALS FROM WORKSPACE:
{context[:10000]}

Return ONLY valid JSON matching this exact schema:
{{
  "title": "string",
  "instructions": ["string"],
  "questions": [
    {{
      "q_no": 1,
      "section": "Section A",
      "type": "mcq" | "written",
      "marks": 1 | 2 | 3 | 4 | 5,
      "level": "Easy" | "Medium" | "Hard",
      "chapter": "chapter name",
      "question_text": "clear complete question text (include case passage & subparts if 4m)",
      "options": ["A) ...", "B) ...", "C) ...", "D) ..."],
      "correct_option": "A" | "B" | "C" | "D" | "",
      "explanation": "1-2 sentence explanation of the correct answer / why common wrong choices fail",
      "marking_scheme_points": ["exact CBSE step-wise marking points for grading"],
      "model_answer": "complete exact CBSE board-ready answer that the student should write in the exam (empty string for MCQ)",
      "word_limit": "e.g. 30-40 words or N/A"
    }}
  ]
}}
For "written" questions, set "options": [] and "correct_option": "".
For "mcq" questions, provide 4 options and set "correct_option" to "A", "B", "C", or "D", plus a clear "explanation".
"""

    data = _generate_json_with_fallback(client, prompt, temperature=0.4)
    data["total_marks"] = sum(int(q.get("marks", 0)) for q in data.get("questions", []))
    return data


def grade_written_answers(
    exam: Dict[str, Any],
    uploaded_files: List[Dict[str, Any]],
) -> Dict[str, Any]:
    """Use Gemini Vision/PDF to grade uploaded handwritten answer sheets against CBSE marking scheme."""
    written_qs = [q for q in exam.get("questions", []) if q.get("type") == "written"]
    if not written_qs:
        return {"written_evaluations": [], "overall_written_feedback": "No written questions in this test."}

    if not uploaded_files:
        return {
            "written_evaluations": [
                {
                    "q_no": q["q_no"],
                    "marks_awarded": 0,
                    "max_marks": q["marks"],
                    "what_was_correct": "No answer sheet uploaded.",
                    "what_was_missing_or_wrong": "Written answer sheet was not uploaded.",
                    "cbse_improvement_tip": "Write answers on paper and upload photos/PDF for step-wise CBSE evaluation.",
                }
                for q in written_qs
            ],
            "overall_written_feedback": "No handwritten sheets were uploaded for the written questions.",
        }

    client = _get_client()
    prompt_text = f"""
You are a strict, encouraging CBSE Class 10 Board Examiner (2026-27).
Below are the written questions from the exam ({exam.get('subject')}) along with their official CBSE Marking Scheme points.
Examine the student's uploaded handwritten answer sheet(s) carefully.

WRITTEN QUESTIONS & MARKING SCHEMES:
{json.dumps(written_qs, indent=2)}

Grade each written question fairly using CBSE step-wise marking:
- Give partial marks for correct steps/formulas/keywords even if the final answer has a minor slip.
- Deduct marks if units, diagrams/labels, balanced equations, or key points are missing.
- If a question was not attempted in the sheets, award 0 and state "Not attempted".

Return ONLY valid JSON:
{{
  "written_evaluations": [
    {{
      "q_no": 1,
      "marks_awarded": 0.0,
      "max_marks": 2,
      "what_was_correct": "specific praise of correct steps/points seen in handwriting",
      "what_was_missing_or_wrong": "exact reason for any marks deducted",
      "cbse_improvement_tip": "model CBSE point or presentation tip",
      "suggested_exact_answer": "exact complete CBSE answer the student should write for full marks"
    }}
  ],
  "overall_written_feedback": "2-3 sentences summarizing handwriting clarity, presentation, and step-wise accuracy"
}}
"""

    contents: List[Any] = [prompt_text]
    for item in uploaded_files:
        contents.append(
            types.Part.from_bytes(data=item["bytes"], mime_type=item["mime_type"])
        )

    return _generate_json_with_fallback(client, contents, temperature=0.2)


def generate_study_guidance(
    profile: Dict[str, Any],
    history: List[Dict[str, Any]],
    weak_areas: Optional[List[Dict[str, Any]]] = None,
) -> Dict[str, Any]:
    """Analyze exam history, per-question speed vs level, and gaps relative to Jan 31 & 2027 date sheet."""
    if not history:
        return {
            "summary": "No exams completed yet. Start with Chapter-wise tests in Maths, Science, and Punjabi (which is back-to-back with Hindi on Mar 4!).",
            "priority_actions": [
                "Target 100% syllabus completion by January 31, 2027.",
                "Complete chapter-wise tests to identify weak concepts and track per-question speed.",
            ],
            "speed_insight": "Per-question speed vs. difficulty level analysis will appear after your first timed test.",
            "subject_wise_suggestions": [
                {"subject": "Mathematics", "action": "Start with Ch 1 Real Numbers & Algebra chapters; practice step-wise solutions."},
                {"subject": "Science", "action": "Begin Physics numericals & Chemistry equations; skip formative-only Periodic Classification & Evolution."},
                {"subject": "Punjabi", "action": "Revise early — Punjabi (Mar 4) is back-to-back with Hindi (Mar 3) with 0 gap days."},
            ],
        }

    client = _get_client()
    compact_history = [
        {
            "date": h.get("completed_at"),
            "subject": h.get("subject"),
            "chapters": h.get("chapters"),
            "score": h.get("score"),
            "max_marks": h.get("max_marks"),
            "percentage": h.get("percentage"),
            "time_taken_min": h.get("time_taken_min"),
            "allowed_min": h.get("duration_min"),
            "question_timings": h.get("question_timings", []),
        }
        for h in history[-30:]
    ]

    prompt = f"""
You are a CBSE Class 10 Academic Mentor.
Analyze the student's exam history strictly based on the work done so far, subject-wise performance, weekly progress, per-question time vs question level/marks, weak areas, and date sheet:
- Target Syllabus Completion: {profile.get('target_syllabus_completion')}
- Rehearsal Phase: {profile.get('rehearsal_start')} to {profile.get('rehearsal_end')}
- Date Sheet: {json.dumps(profile.get('date_sheet', []))}
- Recent Exam History (with per-question time_sec, visits, level, marks, is_correct): {json.dumps(compact_history)}
- Tracked Weak Areas: {json.dumps((weak_areas or [])[:15])}

Note on Timing Gaps: If a student skips an unanswered question (e.g. visits > 1) and returns later, or forgets to click immediately when switching, per-question seconds may have minor overlap/gaps. Adjust for natural exam-switching behavior rather than taking minor anomalies literally; focus on clear speed patterns relative to question difficulty (Easy/Medium/Hard) and marks.
Target Mastery Rule: Ensure the student practices every concept & question type at least TWICE (2x+), covers questions from all past papers at least once, and repeats high-weightage important questions multiple times before Jan 31.

Provide actionable, specific guidance in JSON:
{{
  "summary": "overall readiness assessment based on actual tests completed so far",
  "weekly_plan_recommendation": "how many hours per day and chapters per week he must spend from today until Jan 31 to complete the remaining syllabus on time",
  "priority_actions": ["3 to 5 specific next actions by subject/chapter and weak concepts"],
  "speed_insight": "detailed observation of where the student spent too much time relative to question difficulty level (Easy/Medium/Hard) and marks, and what concepts need more practice",
  "subject_wise_suggestions": [
    {{"subject": "Subject Name", "action": "analysis of work done so far in this subject + specific next study/practice step"}}
  ]
}}
"""
    return _generate_json_with_fallback(client, prompt, temperature=0.3)


def generate_formula_mcqs(subject: str, chapter: str, count: int = 5) -> Dict[str, Any]:
    """Generate a quick 5-MCQ daily formula/concept drill (chapter-wise or mixed)."""
    client = _get_client()
    scope_subj = "Mixed (Mathematics, Science, Social Science, English Grammar, IT 402)" if subject == "ALL" else subject
    scope_ch = "Mixed Chapters" if not chapter or chapter == "ALL" else chapter
    prompt = f"""
You are a CBSE Class 10 tutor creating a quick {count}-question Daily Formula & Concept MCQ Drill (English medium).
- Subject Scope: {scope_subj}
- Chapter Scope: {scope_ch}
- Focus: Core formulas, equations, theorems, definitions, grammar rules, and high-yield board facts that students must recall daily.
- Format all math expressions cleanly using LaTeX `$...$`.

Return ONLY valid JSON:
{{
  "mcqs": [
    {{
      "q_no": 1,
      "subject": "subject name",
      "chapter": "chapter name",
      "question_text": "question text",
      "options": ["A) ...", "B) ...", "C) ...", "D) ..."],
      "correct_option": "A" | "B" | "C" | "D",
      "explanation": "1-sentence formula/rule explanation"
    }}
  ]
}}
"""
    return _generate_json_with_fallback(client, prompt, temperature=0.5)


def generate_chapter_briefing(
    subject: str, subject_meta: Dict[str, Any], chapter: str
) -> Dict[str, Any]:
    """Generate concise basics & key pointers for a chapter before starting a daily target test."""
    client = _get_client()
    context = gather_subject_context(subject_meta, subject)
    excluded = subject_meta.get("excluded_topics", [])
    prompt = f"""
You are a CBSE Class 10 tutor (2026-27). The student is about to practice:
- Subject: {subject}
- Chapter/Topic: {chapter}
- Excluded/Non-summative topics (do NOT teach these): {json.dumps(excluded)}

Reference context:
{context[:6000]}

Return ONLY valid JSON with clear basics to review in 5 minutes before taking a test:
{{
  "chapter": "{chapter}",
  "overview": "2-3 sentence clear overview of what this chapter is about",
  "key_concepts": ["4 to 6 crisp bullet points of core concepts / rules / formulas (use LaTeX $...$ for math)"],
  "exam_tips": ["2 to 3 common CBSE board mistakes to avoid"]
}}
"""
    return _generate_json_with_fallback(client, prompt, temperature=0.3)


def generate_chapter_audio_summary(
    subject: str, subject_meta: Dict[str, Any], chapter: str
) -> Dict[str, Any]:
    """Generate a rich 10-15 minute (~1500+ words) spoken-format chapter summary + key pointers."""
    client = _get_client()
    context = gather_subject_context(subject_meta, subject)
    excluded = subject_meta.get("excluded_topics", [])
    prompt = f"""
You are a warm, experienced, encouraging Indian CBSE Class 10 school teacher recording a 10 to 15 minute spoken audio lesson for your student.
- Subject: {subject}
- Chapter/Topic: {chapter}
- Excluded/Non-summative topics (mention briefly to skip if needed, or exclude): {json.dumps(excluded)}

Reference context:
{context[:8000]}

Speaking Style Rules (VERY IMPORTANT):
- Speak naturally like a real Indian CBSE teacher explaining clearly to a Class 10 student ("Let's begin with the core idea of this chapter...", "Pay close attention here, as CBSE frequently tests this...", "Let's look at a practical example...").
- NEVER say "Hello beta" or use childish greetings. Keep the tone mature, clear, and natural.
- Use short, well-punctuated sentences so the voice flows naturally with realistic pauses.
- Never include raw LaTeX symbols or backslashes in spoken_paragraphs — say math clearly in spoken words (e.g., "a x squared plus b x plus c equals zero", "root 2", "sine squared theta plus cosine squared theta equals 1").
- Write ~900 to 1100 words across 6-8 spoken paragraphs covering every key concept, formula, reaction, or theme, plus common board mistakes.

Return ONLY valid JSON:
{{
  "chapter": "{chapter}",
  "estimated_minutes": 12,
  "key_pointers": ["6 to 10 crisp bulleted takeaway pointers for quick visual revision"],
  "spoken_paragraphs": [
    "Paragraph 1: Warm welcome and big-picture introduction...",
    "Paragraph 2+: Detailed step-by-step explanation of every major concept, formula, reaction, or theme in spoken teacher style...",
    "Final Paragraph: Quick 60-second recap and board-exam confidence boost."
  ]
}}
"""
    return _generate_json_with_fallback(client, prompt, temperature=0.4)


def ask_tutor_question(question: str, subject: str = "General") -> Dict[str, Any]:
    """Answer a student's voice or text doubt in clear CBSE Class 10 teacher style."""
    client = _get_client()
    prompt = f"""
You are a helpful Indian CBSE Class 10 teacher (Session 2026-27, English medium).
The student asked: "{question}"
Subject context: {subject}

Answer clearly and concisely:
1. Give a direct, easy-to-understand explanation (use LaTeX `$...$` for math in display_answer).
2. Also provide a natural spoken version (no LaTeX symbols, plain spoken words) so the portal can read it aloud.

Return ONLY valid JSON:
{{
  "display_answer": "clear explanation with $...$ math if needed",
  "spoken_answer": "natural spoken explanation in Indian teacher style",
  "quick_tip": "1-sentence CBSE exam tip related to this doubt"
}}
"""
    return _generate_json_with_fallback(client, prompt, temperature=0.3)
