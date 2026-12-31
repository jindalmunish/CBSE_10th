# CBSE Class 10 (2026–27) Preparation Rules & System Guide

> **Living Document:** All preparation, exam-generation, grading, and scheduling rules live here. New instructions can be appended under **Section 7: Additional Instructions** at any time.

---

## 1. Core Preparation Timeline & Phases

| Phase | Dates | Objective | Focus |
| :--- | :--- | :--- | :--- |
| **Phase 1: Syllabus & Gap Mastery** | Dec 20, 2026 – Jan 15, 2027 | **100% syllabus completion** with zero weak chapters | Chapter-wise & multi-chapter tests, NCERT mastery, speed building, fixing weak areas |
| **Phase 2: Full-Paper Rehearsal** | Feb 1, 2027 – Feb 10, 2027 | **Board-exam simulation** | Full 80-mark (50-mark for IT) timed papers under strict 3-hour / 2-hour exam conditions |
| **Phase 3: Date-Sheet Paper-Wise Prep** | Feb 11, 2027 – Mar 8, 2027 | **Exam-specific revision** | Targeted revision & rapid drills aligned to the exact 2027 Board Date Sheet & gap days |

---

## 2. Official 2027 Board Exam Date Sheet & Gap Strategy

| Subject | Code | Exam Date | Day | Timing | Duration | Theory / IA Marks | Gap Before Exam |
| :--- | :---: | :--- | :--- | :--- | :---: | :---: | :--- |
| **Mathematics (Standard / Basic)** | 041 / 241 | Feb 17, 2027 | Wed | 10:30 AM – 1:30 PM | 3 hrs | 80 / 20 | First exam (prep Feb 11–16) |
| **Science** | 086 | Feb 22, 2027 | Mon | 10:30 AM – 1:30 PM | 3 hrs | 80 / 20 | 4 full days (Feb 18–21) |
| **Information Technology (IT)** | 402 | Feb 24, 2027 | Wed | 10:30 AM – 12:30 PM | **2 hrs** | 50 / 50 (Practical) | 1 full day (Feb 23) |
| **English (Lang. & Lit.)** | 184 | Feb 26, 2027 | Fri | 10:30 AM – 1:30 PM | 3 hrs | 80 / 20 | 1 full day (Feb 25) |
| **Hindi Course-A** | 002 | Mar 3, 2027 | Wed | 10:30 AM – 1:30 PM | 3 hrs | 80 / 20 | 4 full days (Feb 27–Mar 2) |
| **Punjabi** | 004 | Mar 4, 2027 | Thu | 10:30 AM – 1:30 PM | 3 hrs | 80 / 20 | **0 days (back-to-back!)** |
| **Social Science (SST)** | 087 | Mar 8, 2027 | Mon | 10:30 AM – 1:30 PM | 3 hrs | 80 / 20 | 3 full days (Mar 5–7) |

### Critical Schedule Alerts
- **Punjabi (Mar 4) is back-to-back with Hindi Course-A (Mar 3)** with **zero gap days**. Punjabi must be 100% revised *before* Feb 17 (and touched up during the Feb 27–Mar 2 Hindi gap).
- **IT (402)** and **English (184)** have only **1 full gap day** each. Keep short-notes & formula/syntax sheets ready before Feb 10.
- **IT (402)** is a **2-hour, 50-mark** theory paper (unlike the 3-hour, 80-mark papers).

---

## 3. Source Material & Old-Syllabus Filtering Rules

1. **Primary Base:** All exams are generated from:
   - Official 2026–27 CBSE Syllabus (`materials/syllabus_2026_27/`)
   - Official 2026–27 Sample Question Papers & Marking Schemes (`materials/sample_papers_2026_27/`)
   - Circulars (`materials/circulars/`)
   - NCERT Textbooks (`materials/ncert_books/`)
   - Past-Year Question Papers (`materials/old_papers/`) & Student/Parent Uploads (`materials/student_uploads/`)
2. **Old Question Paper Filtering Rule:**
   - Old question papers may contain questions from deleted or formative-only topics.
   - **Never include** deleted/non-summative topics in board-prep exams unless explicitly requested.
   - Known 2026–27 exclusions/restrictions from official syllabus:
     - **Science (086):** *Periodic Classification of Elements* and *Evolution* (from Heredity & Evolution) are **formative-only** reading material and **must NOT be tested** in summative board-style exams.
     - **Social Science (087):**
       - History Ch. III (*The Making of a Global World*): Only **Subtopics 1 to 1.3** (*Pre-modern world to Conquest, disease and trade*) are evaluated in the Board Exam.
       - History Ch. IV (*The Age of Industrialisation*): Periodic Assessment **only** (not Board Exam).
       - Geography Ch. 7 (*Lifelines of National Economy*): **Map pointing only** in the Board Exam.
       - Economics Ch. 4 (*Globalisation and the Indian Economy*): Only *What is Globalisation?* and *Factors that have enabled Globalisation* are in the Board Exam.
       - Economics Ch. 5 (*Consumer Rights*): Project Work **only**.

---

## 4. Custom Exam Generation Rules

1. **Flexible Student Inputs:** The student can request:
   - **Subject**
   - **Scope:** Single chapter, multiple chapters, or Full Board Paper
   - **Question Types & Marks:** MCQs (1 mark), Assertion-Reason (1 mark), VSA (2 marks), SA (3 marks), Case-Based/Source-Based (4 marks), LA (5 marks), Map/Grammar/Writing sections, or full CBSE pattern mix.
   - **Difficulty / Focus:** Standard CBSE mix, Competency-heavy, or Weak-area focus.
2. **Timer Rule:**
   - Every exam has a live countdown timer scaled to the total marks (e.g., 80 marks = 180 min; 50 marks = 120 min; custom tests scaled proportionally ~2.25 min/mark, or user-adjusted).
   - Actual time taken (both total and per-section where applicable) is recorded in `data/exam_history.json`.

---

## 5. Answering, Evaluation & Feedback Rules

1. **MCQs:** Answered directly on screen in the web portal and auto-checked against the answer key.
2. **Written Questions (2, 3, 4, 5 marks, etc.):** Student writes on physical paper (just like the board exam) and uploads photos or a PDF of the written answer sheets (`data/answer_sheets/`).
3. **CBSE Marking-Scheme Grading:**
   - Every written answer is evaluated strictly against CBSE Marking Scheme standards:
     - **Step-wise marking** (Maths, Physics numericals, balanced chemical equations).
     - **Key points & keywords** (Science, SST — bulleted points matching mark count).
     - **Format & word limit** (English/Hindi/Punjabi letters, analytical paragraphs, essays).
     - **Diagrams / labelling / units** where required.
   - Feedback must clearly show:
     - What was written **correctly**
     - What was **missing or incorrect** (and exact marks deducted & why)
     - A **model CBSE-grade answer / key points** for improvement.

---

## 6. Local Record Keeping, Analytics & GitHub Sync

1. Every exam attempt, score, time taken, and chapter-level breakdown is saved locally in `data/exam_history.json` and `data/exams/`.
2. The portal tracks:
   - **Subject-wise & Chapter-wise accuracy**
   - **Speed (minutes per mark vs. board target)**
   - **Question-type strengths/weaknesses (MCQ vs 2M vs 3M vs 4M Case Study vs 5M)**
   - **Readiness status toward the Jan 31, 2027 deadline**
3. **Two-Way GitHub Workflow:**
   - Father/Antigravity pushes new NCERTs, sample papers, old papers, and rule updates to GitHub.
   - Son pulls updates in the portal, uploads any new PDFs with remarks (`materials/student_uploads/`), and pushes completed exam records back to GitHub.

---

## 7. Additional Instructions (Append Here)

- **2026-12-20 — Auto-Calculated CBSE Exam Timer:** Total exam duration is automatically calculated by the system from the official CBSE Sample Paper pace (`2.25 min/mark` for 80-mark 3-hour papers; `2.4 min/mark` for 50-mark 2-hour IT papers) rather than manual entry.
- **2026-12-20 — Per-Question Time & Difficulty Analysis:** The portal tracks exact seconds spent on every single question alongside its difficulty level (`Easy` / `Medium` / `Hard`) and marks, so both the portal and Antigravity can identify where extra time is being spent and recommend targeted revision.
- **2026-12-20 — Detailed Incorrect-Answer Review:** For every incorrect MCQ and written question, the result screen shows the full question, the student's answer, the suggested correct CBSE answer, why it was wrong / marking-scheme points, and time spent. Deeper explanations can also be reviewed on Dad's Mac with Antigravity.
- **2026-12-20 — Adaptive Weak-Area Reinforcement:** Every incorrect answer is logged in `data/weak_areas.json` by subject and chapter, and future tests automatically include more practice questions from those weak areas until mastered.
- **2026-12-20 — Subjective End-Time & Skip/Revisit Timing:** For subjective (written) questions, the student clicks **Mark as Answered** when finished writing so the end time is stamped and the timer advances to the next unanswered question. MCQs auto-stamp on selection. Because students naturally skip and revisit questions (`visits > 1`), minor timing overlaps/gaps are adjusted during AI and Antigravity analysis rather than treated rigidly.
- **2026-12-20 — Non-Full-Test Speed Pacing & Auto-Submit:** *(Updated 2026-12-27)* All tests use a tightened **150 min / 80 marks** speed-training base (`100 min / 50 marks` for IT), adjusted slightly by difficulty level (`0.9x` Easy, `1.0x` Standard/Medium, `1.05x` Hard/Competency), so the student builds fast board-exam speed. When the timer reaches `00:00`, the exam auto-submits and displays results immediately.
- **2026-12-20 — Clean Exam Screen, Math Rendering & Printable PDFs:** Difficulty labels (`Easy`/`Medium`/`Hard`) and per-question timers are hidden during the exam and revealed only on the Results screen. Every exam + its answers/marking scheme can be printed or saved as PDF, and **Chapter Coverage** tracks attempted vs. pending chapters across all subjects.
- **2026-12-21 — English Medium & 2-Part Daily Formula Drill:** All papers (except Hindi Course-A & Punjabi) are strictly in English medium. **Formulas & Daily Drill** has two parts: (1) Chapter-wise formulas & rules to remember, and (2) 5-MCQ quick daily drill (chapter-wise or mixed). Old board papers are deduplicated to Set 1 per regional series and cataloged in **Materials Inventory**.
- **2026-12-21 — Guided Daily Target Flow, Audio Summaries & Back-Out Rule:** Clicking **Start Target** in **Daily Targets** first shows chapter basics & key pointers, then generates a practice test on that topic. **Chapter Coverage** includes a 10–15 minute spoken audio summary player (Pause/Resume with **Spacebar**). Any generated exam where the student clicks **Back to Builder** without submitting is marked `not_attempted`.
- **2026-12-25 — 2x Concept Mastery, Full Past-Paper Coverage & Indian Female Neural Voice:** Every concept & question type must be practiced at least twice (`2x+` required for `Mastered` status in Chapter Coverage), all past-year papers must be covered at least once, and high-weightage important questions repeated multiple times. Spoken chapter summaries use `en-IN-NeerjaNeural` (Indian female teacher voice) with a full seek bar, speed control, and progress indicator.
- **2026-12-27 — Fresh Pattern-Based Questions, Proportional Weightage & Daily Target Full Mix:** Never repeat previous questions verbatim—use old/sample papers as pattern guides and generate fresh variations with changed numbers/wording. Higher-weightage CBSE units/chapters must receive proportionally more and higher-mark questions. Daily Target practice tests use the full default mix (`5 MCQ, 2×2M, 2×3M, 1×4M, 1×5M`). Default test difficulty (`CBSE Standard Mix`) is calibrated to practical actual CBSE Board level (slightly above medium: ~55% Medium-Hard, ~25% Hard, ~20% Easy).
