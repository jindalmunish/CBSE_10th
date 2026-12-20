# CBSE Class 10 (2026–27) — AI Exam Prep Portal

A local, distraction-free exam preparation portal built for CBSE Class 10 Board Exams (Feb–Mar 2027), synced via GitHub between **Dad's Mac (Antigravity)** and **Student's Mac (Local Web App)**.

## Folder Structure

```
CBSE_10th/
├── RULES_AND_GUIDE.md            # All preparation, exam, grading & timeline rules
├── docs/
│   └── CBSE_2026_27_BLUEPRINT.md # Verified syllabus weights, patterns & missing-items checklist
├── materials/
│   ├── circulars/                # CBSE circulars
│   ├── syllabus_2026_27/         # Official 2026-27 syllabus PDFs
│   ├── sample_papers_2026_27/    # Official 2026-27 SQPs & Marking Schemes
│   ├── old_papers/               # Past-year papers (filtered against 2026-27 syllabus)
│   ├── ncert_books/              # NCERT textbooks by subject
│   └── student_uploads/          # PDFs uploaded by student with remarks
├── data/
│   ├── student_profile.json      # Maths Standard/Basic choice, date sheet, phases
│   ├── exam_history.json         # Master log of all exams, scores, timing & chapter tags
│   ├── exams/                    # Generated exam papers & detailed evaluations
│   └── answer_sheets/            # Uploaded handwritten answer sheet images/PDFs
├── portal/                       # FastAPI + Gemini + Web UI
├── setup.command                 # One-time setup on Mac
└── Start_Exam_Portal.command     # Double-click to launch the exam portal
```

## First-Time Setup (On Student's Mac & Dad's Mac)

1. Clone this GitHub repository to the Mac.
2. Double-click `setup.command` (or run `./setup.command` in Terminal).
3. Open the newly created `.env` file and paste your **Gemini API Key** (`GEMINI_API_KEY=...`).
4. Double-click `Start_Exam_Portal.command` — your browser opens `http://127.0.0.1:8000`.

## Daily Workflow

- **Dad:** Adds NCERTs / old papers / rule updates and pushes to GitHub (or asks Antigravity to review `data/exam_history.json` & `materials/student_uploads/`).
- **Student:** Clicks **Sync Updates (Git Pull)** in the portal, takes timed MCQ + handwritten tests, uploads answer sheets for CBSE-style grading, and uploads any new PDFs with remarks. Completed exams & uploads push back to GitHub automatically or via **Push to GitHub**.
