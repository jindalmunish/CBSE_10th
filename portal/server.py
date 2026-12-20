import json
import os
import subprocess
import uuid
from datetime import datetime
from pathlib import Path
from typing import Any, Dict, List

from dotenv import load_dotenv
from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

from gemini_engine import (
    generate_exam_paper,
    generate_study_guidance,
    grade_written_answers,
)

ROOT_DIR = Path(__file__).resolve().parent.parent
PORTAL_DIR = Path(__file__).resolve().parent
DATA_DIR = ROOT_DIR / "data"
EXAMS_DIR = DATA_DIR / "exams"
SHEETS_DIR = DATA_DIR / "answer_sheets"
UPLOADS_DIR = ROOT_DIR / "materials" / "student_uploads"

load_dotenv(ROOT_DIR / ".env")

app = FastAPI(title="CBSE Class 10 Exam Prep Portal")


def _read_json(path: Path, default: Any) -> Any:
    if not path.exists():
        return default
    return json.loads(path.read_text(encoding="utf-8"))


def _write_json(path: Path, payload: Any) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(payload, indent=2, ensure_ascii=False), encoding="utf-8")


class ProfileUpdate(BaseModel):
    student_name: str
    maths_level: str


class GenerateExamRequest(BaseModel):
    subject: str
    chapters: List[str] = []
    mcq_1m: int = 5
    vsa_2m: int = 2
    sa_3m: int = 2
    case_4m: int = 1
    la_5m: int = 1
    difficulty: str = "CBSE Standard Mix"
    duration_min: int = 45


class GitActionRequest(BaseModel):
    action: str  # "pull" | "push" | "status"
    message: str = "Student portal sync"


@app.get("/api/bootstrap")
def bootstrap() -> Dict[str, Any]:
    api_key = os.getenv("GEMINI_API_KEY", "").strip()
    key_ready = bool(api_key and api_key != "your_gemini_api_key_here")
    return {
        "api_key_configured": key_ready,
        "profile": _read_json(DATA_DIR / "student_profile.json", {}),
        "syllabus": _read_json(PORTAL_DIR / "syllabus_index.json", {}),
        "history": _read_json(DATA_DIR / "exam_history.json", []),
        "uploads": _read_json(UPLOADS_DIR / "uploads_log.json", []),
    }


@app.post("/api/profile")
def update_profile(req: ProfileUpdate) -> Dict[str, Any]:
    profile = _read_json(DATA_DIR / "student_profile.json", {})
    profile["student_name"] = req.student_name.strip() or "Class 10 Student"
    profile["maths_level"] = req.maths_level
    _write_json(DATA_DIR / "student_profile.json", profile)
    return {"ok": True, "profile": profile}


@app.post("/api/exams/generate")
def api_generate_exam(req: GenerateExamRequest) -> Dict[str, Any]:
    syllabus = _read_json(PORTAL_DIR / "syllabus_index.json", {})
    if req.subject not in syllabus:
        raise HTTPException(status_code=400, detail=f"Unknown subject: {req.subject}")

    profile = _read_json(DATA_DIR / "student_profile.json", {})
    question_plan = {
        "mcq_1m": max(0, req.mcq_1m),
        "vsa_2m": max(0, req.vsa_2m),
        "sa_3m": max(0, req.sa_3m),
        "case_4m": max(0, req.case_4m),
        "la_5m": max(0, req.la_5m),
    }
    if sum(question_plan.values()) == 0:
        raise HTTPException(status_code=400, detail="Select at least 1 question.")

    try:
        paper = generate_exam_paper(
            subject=req.subject,
            subject_meta=syllabus[req.subject],
            chapters=req.chapters,
            question_plan=question_plan,
            difficulty=req.difficulty,
            maths_level=profile.get("maths_level", "Standard (041)"),
            duration_min=req.duration_min,
        )
    except Exception as exc:
        raise HTTPException(status_code=500, detail=str(exc))

    exam_id = f"exam_{datetime.now().strftime('%Y%m%d_%H%M%S')}_{uuid.uuid4().hex[:6]}"
    exam_record = {
        "exam_id": exam_id,
        "created_at": datetime.now().isoformat(timespec="seconds"),
        "subject": req.subject,
        "chapters": req.chapters if req.chapters else ["Full Syllabus"],
        "difficulty": req.difficulty,
        "duration_min": req.duration_min,
        "total_marks": paper.get("total_marks", 0),
        "title": paper.get("title", f"{req.subject} Practice Test"),
        "instructions": paper.get("instructions", []),
        "questions": paper.get("questions", []),
        "status": "in_progress",
    }
    _write_json(EXAMS_DIR / f"{exam_id}.json", exam_record)
    return exam_record


@app.get("/api/exams/{exam_id}")
def api_get_exam(exam_id: str) -> Dict[str, Any]:
    path = EXAMS_DIR / f"{exam_id}.json"
    if not path.exists():
        raise HTTPException(status_code=404, detail="Exam not found")
    return _read_json(path, {})


@app.post("/api/exams/{exam_id}/submit")
async def api_submit_exam(
    exam_id: str,
    mcq_answers_json: str = Form("{}"),
    time_taken_sec: int = Form(0),
    sheets: List[UploadFile] = File(default=[]),
) -> Dict[str, Any]:
    exam_path = EXAMS_DIR / f"{exam_id}.json"
    if not exam_path.exists():
        raise HTTPException(status_code=404, detail="Exam not found")

    exam = _read_json(exam_path, {})
    mcq_answers: Dict[str, str] = json.loads(mcq_answers_json)

    # 1. Deterministic MCQ grading
    mcq_results: List[Dict[str, Any]] = []
    mcq_score = 0.0
    mcq_max = 0.0
    for q in exam.get("questions", []):
        if q.get("type") == "mcq":
            q_no = str(q["q_no"])
            chosen = (mcq_answers.get(q_no) or "").strip().upper()
            correct = (q.get("correct_option") or "").strip().upper()
            marks = float(q.get("marks", 1))
            mcq_max += marks
            is_right = bool(chosen and chosen == correct)
            if is_right:
                mcq_score += marks
            mcq_results.append(
                {
                    "q_no": q["q_no"],
                    "chosen": chosen or "Not answered",
                    "correct": correct,
                    "marks_awarded": marks if is_right else 0.0,
                    "max_marks": marks,
                    "is_correct": is_right,
                }
            )

    # 2. Save uploaded handwritten sheets & run Gemini Vision evaluation
    sheet_dir = SHEETS_DIR / exam_id
    sheet_dir.mkdir(parents=True, exist_ok=True)
    uploaded_payloads: List[Dict[str, Any]] = []
    saved_sheet_names: List[str] = []

    for idx, f in enumerate(sheets):
        if not f.filename:
            continue
        raw = await f.read()
        if not raw:
            continue
        safe_name = f"{idx+1}_{Path(f.filename).name}"
        (sheet_dir / safe_name).write_bytes(raw)
        saved_sheet_names.append(safe_name)
        mime = f.content_type or "application/octet-stream"
        if safe_name.lower().endswith(".pdf"):
            mime = "application/pdf"
        elif safe_name.lower().endswith((".jpg", ".jpeg")):
            mime = "image/jpeg"
        elif safe_name.lower().endswith(".png"):
            mime = "image/png"
        uploaded_payloads.append({"bytes": raw, "mime_type": mime})

    try:
        written_eval = grade_written_answers(exam, uploaded_payloads)
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"AI grading failed: {exc}")

    written_list = written_eval.get("written_evaluations", [])
    written_score = sum(float(w.get("marks_awarded", 0)) for w in written_list)
    written_max = sum(
        float(q.get("marks", 0))
        for q in exam.get("questions", [])
        if q.get("type") == "written"
    )

    total_score = round(mcq_score + written_score, 2)
    max_marks = round(mcq_max + written_max, 2) or float(exam.get("total_marks", 1))
    pct = round((total_score / max_marks) * 100, 1) if max_marks else 0.0
    time_min = round(time_taken_sec / 60.0, 2)

    evaluation = {
        "completed_at": datetime.now().isoformat(timespec="seconds"),
        "time_taken_sec": time_taken_sec,
        "time_taken_min": time_min,
        "mcq_score": mcq_score,
        "mcq_max": mcq_max,
        "written_score": written_score,
        "written_max": written_max,
        "total_score": total_score,
        "max_marks": max_marks,
        "percentage": pct,
        "uploaded_sheets": saved_sheet_names,
        "mcq_results": mcq_results,
        "written_evaluations": written_list,
        "overall_written_feedback": written_eval.get("overall_written_feedback", ""),
    }

    exam["status"] = "completed"
    exam["evaluation"] = evaluation
    _write_json(exam_path, exam)

    history = _read_json(DATA_DIR / "exam_history.json", [])
    history.append(
        {
            "exam_id": exam_id,
            "completed_at": evaluation["completed_at"],
            "title": exam.get("title"),
            "subject": exam.get("subject"),
            "chapters": exam.get("chapters", []),
            "score": total_score,
            "max_marks": max_marks,
            "percentage": pct,
            "time_taken_min": time_min,
            "duration_min": exam.get("duration_min", 0),
        }
    )
    _write_json(DATA_DIR / "exam_history.json", history)
    return exam


@app.post("/api/analytics/guidance")
def api_guidance() -> Dict[str, Any]:
    profile = _read_json(DATA_DIR / "student_profile.json", {})
    history = _read_json(DATA_DIR / "exam_history.json", [])
    try:
        return generate_study_guidance(profile, history)
    except Exception as exc:
        raise HTTPException(status_code=500, detail=str(exc))


@app.post("/api/uploads/pdf")
async def api_upload_pdf(
    pdf_file: UploadFile = File(...),
    subject: str = Form("General"),
    category: str = Form("student_uploads"),
    remarks: str = Form(""),
) -> Dict[str, Any]:
    if not pdf_file.filename:
        raise HTTPException(status_code=400, detail="No file selected.")
    allowed_cats = {
        "student_uploads": UPLOADS_DIR,
        "old_papers": ROOT_DIR / "materials" / "old_papers",
        "sample_papers_2026_27": ROOT_DIR / "materials" / "sample_papers_2026_27",
        "ncert_books": ROOT_DIR / "materials" / "ncert_books",
    }
    target_dir = allowed_cats.get(category, UPLOADS_DIR)
    target_dir.mkdir(parents=True, exist_ok=True)

    stamp = datetime.now().strftime("%Y%m%d_%H%M%S")
    clean_name = f"{stamp}_{Path(pdf_file.filename).name}"
    dest = target_dir / clean_name
    dest.write_bytes(await pdf_file.read())

    log_path = UPLOADS_DIR / "uploads_log.json"
    logs = _read_json(log_path, [])
    entry = {
        "uploaded_at": datetime.now().isoformat(timespec="seconds"),
        "filename": clean_name,
        "relative_path": str(dest.relative_to(ROOT_DIR)),
        "subject": subject,
        "category": category,
        "remarks": remarks.strip(),
    }
    logs.insert(0, entry)
    _write_json(log_path, logs)
    return {"ok": True, "entry": entry}


@app.post("/api/git/sync")
def api_git_sync(req: GitActionRequest) -> Dict[str, Any]:
    def run_git(args: List[str]) -> subprocess.CompletedProcess:
        return subprocess.run(
            ["git"] + args,
            cwd=str(ROOT_DIR),
            capture_output=True,
            text=True,
            timeout=60,
        )

    if not (ROOT_DIR / ".git").exists():
        return {
            "ok": False,
            "output": "Git is not initialized yet in this folder. Initialize & link your GitHub repo first.",
        }

    if req.action == "status":
        res = run_git(["status", "-sb"])
        return {"ok": res.returncode == 0, "output": res.stdout + res.stderr}

    if req.action == "pull":
        res = run_git(["pull", "--rebase"])
        return {"ok": res.returncode == 0, "output": res.stdout + res.stderr}

    if req.action == "push":
        add_res = run_git(["add", "-A"])
        if add_res.returncode != 0:
            return {"ok": False, "output": add_res.stdout + add_res.stderr}
        commit_res = run_git(["commit", "-m", req.message])
        push_res = run_git(["push"])
        combined = "\n".join(
            [s for s in [commit_res.stdout, commit_res.stderr, push_res.stdout, push_res.stderr] if s.strip()]
        )
        return {"ok": push_res.returncode == 0, "output": combined or "Up to date."}

    raise HTTPException(status_code=400, detail="Invalid git action")


app.mount("/static", StaticFiles(directory=str(PORTAL_DIR / "static")), name="static")


@app.get("/")
def index() -> FileResponse:
    return FileResponse(str(PORTAL_DIR / "static" / "index.html"))
