import asyncio
import json
import os
import re
import subprocess
import sys
import threading
import uuid
from datetime import datetime
from pathlib import Path
from typing import Any, Dict, List

from dotenv import load_dotenv
from fastapi import FastAPI, File, Form, HTTPException, Request, UploadFile
from fastapi.responses import FileResponse, HTMLResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

from gemini_engine import (
    ask_tutor_question,
    generate_chapter_audio_summary,
    generate_chapter_briefing,
    generate_exam_paper,
    generate_formula_mcqs,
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


@app.middleware("http")
async def no_cache_static(request: Request, call_next):
    response = await call_next(request)
    if request.url.path == "/" or request.url.path.startswith("/static/"):
        response.headers["Cache-Control"] = "no-store, must-revalidate"
    return response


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


class DrillMcqRequest(BaseModel):
    subject: str = "ALL"
    chapter: str = "ALL"
    count: int = 5


class ChapterTopicRequest(BaseModel):
    subject: str
    chapter: str


class TutorQuestionRequest(BaseModel):
    question: str
    subject: str = "General"


_LAST_SYNC_STATUS: Dict[str, Any] = {"ok": True, "message": "", "updated_at": ""}


def _norm_ch(s: str) -> str:
    txt = str(s or "").lower()
    txt = re.sub(r"^(history|geography|pol sci|economics|section [abc]|khand [a-z]+|bhaag [ivx]+|part [ab]( unit \d+)?|ch\s*\d+)\s*[:\-]?\s*", "", txt)
    txt = txt.replace("&", " and ")
    return re.sub(r"[^a-z0-9]+", " ", txt).strip()


def _chapter_matches(ch_name: str, candidate: str) -> bool:
    raw = str(candidate or "").strip()
    if not raw:
        return False
    if raw == "Full Syllabus" or raw == ch_name:
        return True
    n_full = _norm_ch(ch_name)
    n_short = _norm_ch(ch_name.split(":", 1)[1]) if ":" in ch_name else n_full
    n_cand = _norm_ch(raw)
    if not n_cand:
        return False
    return n_full == n_cand or n_short == n_cand or (n_cand in n_full) or (n_short in n_cand)


def _git_env() -> Dict[str, str]:
    env = os.environ.copy()
    env["GIT_TERMINAL_PROMPT"] = "0"
    return env


def _get_git_sync_info() -> Dict[str, Any]:
    if not (ROOT_DIR / ".git").exists():
        return {"initialized": False, "unpushed": 0, "uncommitted": 0, "last_sync": _LAST_SYNC_STATUS}
    uncommitted = len(
        subprocess.run(["git", "status", "--porcelain"], cwd=str(ROOT_DIR), capture_output=True, text=True, env=_git_env()).stdout.strip().splitlines()
    )
    ahead_res = subprocess.run(["git", "rev-list", "--count", "@{u}..HEAD"], cwd=str(ROOT_DIR), capture_output=True, text=True, env=_git_env())
    unpushed = int(ahead_res.stdout.strip()) if ahead_res.returncode == 0 and ahead_res.stdout.strip().isdigit() else 0
    return {
        "initialized": True,
        "unpushed": unpushed,
        "uncommitted": uncommitted,
        "last_sync": _LAST_SYNC_STATUS,
    }


def _ensure_git_identity() -> None:
    if not (ROOT_DIR / ".git").exists():
        return
    if not subprocess.run(["git", "config", "user.name"], cwd=str(ROOT_DIR), capture_output=True, text=True).stdout.strip():
        subprocess.run(["git", "config", "user.name", "CBSE Student"], cwd=str(ROOT_DIR), capture_output=True)
    if not subprocess.run(["git", "config", "user.email"], cwd=str(ROOT_DIR), capture_output=True, text=True).stdout.strip():
        subprocess.run(["git", "config", "user.email", "student@cbse10.local"], cwd=str(ROOT_DIR), capture_output=True)


def _rebuild_history_from_exams() -> List[Dict[str, Any]]:
    """Rebuild complete history from data/exams/*.json so no completed test is ever lost."""
    if not EXAMS_DIR.exists():
        return _read_json(DATA_DIR / "exam_history.json", [])
    items: List[Dict[str, Any]] = []
    for p in sorted(EXAMS_DIR.glob("*.json")):
        try:
            ex = _read_json(p, {})
        except Exception:
            continue
        if ex.get("status") != "completed":
            continue
        ev = ex.get("evaluation") or {}
        q_timings = [
            {
                "q_no": r.get("q_no"),
                "marks": r.get("max_marks", 1),
                "level": r.get("level", "Medium"),
                "chapter": r.get("chapter", ""),
                "time_sec": r.get("time_spent_sec", 0),
                "is_correct": r.get("is_correct", False),
            }
            for r in ev.get("mcq_results", [])
        ] + [
            {
                "q_no": w.get("q_no"),
                "marks": w.get("max_marks", 2),
                "level": w.get("level", "Medium"),
                "chapter": w.get("chapter", ""),
                "time_sec": w.get("time_spent_sec", 0),
                "is_correct": float(w.get("marks_awarded", 0)) >= 0.75 * (float(w.get("max_marks", 2)) or 1.0),
            }
            for w in ev.get("written_evaluations", [])
        ]
        items.append(
            {
                "exam_id": ex.get("exam_id", p.stem),
                "completed_at": ev.get("completed_at") or ex.get("created_at", ""),
                "title": ex.get("title", ""),
                "subject": ex.get("subject", ""),
                "chapters": ex.get("chapters", []),
                "score": ev.get("total_score", 0),
                "max_marks": ev.get("max_marks", ex.get("total_marks", 0)),
                "percentage": ev.get("percentage", 0),
                "time_taken_min": ev.get("time_taken_min", 0),
                "duration_min": ex.get("duration_min", 0),
                "question_timings": q_timings,
            }
        )
    items.sort(key=lambda x: x.get("completed_at", ""))
    _write_json(DATA_DIR / "exam_history.json", items)

    # Also rebuild weak_areas.json deterministically from all completed exams
    weak_map: Dict[tuple, Dict[str, Any]] = {}
    for p in sorted(EXAMS_DIR.glob("*.json")):
        try:
            ex = _read_json(p, {})
        except Exception:
            continue
        if ex.get("status") != "completed":
            continue
        subj = ex.get("subject", "")
        ev = ex.get("evaluation") or {}
        for r in ev.get("mcq_results", []):
            ch = r.get("chapter") or (ex.get("chapters") or ["General"])[0]
            key = (subj, ch)
            entry = weak_map.setdefault(key, {"subject": subj, "chapter": ch, "attempts": 0, "incorrect_count": 0, "recent_mistakes": []})
            entry["attempts"] += 1
            if not r.get("is_correct"):
                entry["incorrect_count"] += 1
                snip = (r.get("question_text") or "")[:120]
                if snip and snip not in entry["recent_mistakes"]:
                    entry["recent_mistakes"] = ([snip] + entry["recent_mistakes"])[:5]
        for w in ev.get("written_evaluations", []):
            ch = w.get("chapter") or (ex.get("chapters") or ["General"])[0]
            key = (subj, ch)
            entry = weak_map.setdefault(key, {"subject": subj, "chapter": ch, "attempts": 0, "incorrect_count": 0, "recent_mistakes": []})
            entry["attempts"] += 1
            w_max = float(w.get("max_marks", 1)) or 1.0
            if float(w.get("marks_awarded", 0)) < 0.75 * w_max:
                entry["incorrect_count"] += 1
                snip = (w.get("question_text") or "")[:120]
                if snip and snip not in entry["recent_mistakes"]:
                    entry["recent_mistakes"] = ([snip] + entry["recent_mistakes"])[:5]
    sorted_weak = sorted(
        weak_map.values(),
        key=lambda x: (x["incorrect_count"], x["incorrect_count"] / max(1, x["attempts"])),
        reverse=True,
    )
    _write_json(DATA_DIR / "weak_areas.json", sorted_weak)
    return items


def _safe_git_pull() -> Dict[str, Any]:
    global _LAST_SYNC_STATUS
    if not (ROOT_DIR / ".git").exists():
        return {"ok": False, "output": "Git not initialized."}
    _ensure_git_identity()
    git_dir = ROOT_DIR / ".git"
    if (git_dir / "rebase-merge").exists() or (git_dir / "rebase-apply").exists():
        subprocess.run(["git", "rebase", "--abort"], cwd=str(ROOT_DIR), capture_output=True, timeout=20, env=_git_env())
    if (git_dir / "MERGE_HEAD").exists():
        subprocess.run(["git", "merge", "--abort"], cwd=str(ROOT_DIR), capture_output=True, timeout=20, env=_git_env())
    head_ref = subprocess.run(["git", "symbolic-ref", "-q", "HEAD"], cwd=str(ROOT_DIR), capture_output=True, text=True, env=_git_env())
    if head_ref.returncode != 0:
        subprocess.run(["git", "checkout", "main"], cwd=str(ROOT_DIR), capture_output=True, timeout=20, env=_git_env())

    st = subprocess.run(["git", "status", "--porcelain"], cwd=str(ROOT_DIR), capture_output=True, text=True, timeout=20, env=_git_env())
    if st.stdout.strip():
        subprocess.run(["git", "add", "-A"], cwd=str(ROOT_DIR), capture_output=True, timeout=20, env=_git_env())
        subprocess.run(["git", "commit", "-m", "Auto-save local student data before pull"], cwd=str(ROOT_DIR), capture_output=True, timeout=20, env=_git_env())
    res = subprocess.run(["git", "pull", "--rebase", "--autostash"], cwd=str(ROOT_DIR), capture_output=True, text=True, timeout=60, env=_git_env())
    if res.returncode != 0:
        subprocess.run(["git", "rebase", "--abort"], cwd=str(ROOT_DIR), capture_output=True, timeout=20, env=_git_env())
        res = subprocess.run(["git", "pull", "--no-rebase", "-X", "theirs", "--no-edit"], cwd=str(ROOT_DIR), capture_output=True, text=True, timeout=60, env=_git_env())
    _rebuild_history_from_exams()
    out = (res.stdout or "") + (res.stderr or "")
    _LAST_SYNC_STATUS = {"ok": res.returncode == 0, "message": out.strip()[:300], "updated_at": datetime.now().isoformat(timespec="seconds")}
    return {"ok": res.returncode == 0, "output": out}


def _safe_git_push(reason: str, all_files: bool = False) -> Dict[str, Any]:
    global _LAST_SYNC_STATUS
    if not (ROOT_DIR / ".git").exists():
        return {"ok": False, "output": "Git not initialized."}
    _ensure_git_identity()
    add_args = ["git", "add", "-A"] if all_files else ["git", "add", "data", "materials/student_uploads"]
    subprocess.run(add_args, cwd=str(ROOT_DIR), capture_output=True, timeout=20, env=_git_env())
    commit_res = subprocess.run(["git", "commit", "-m", reason], cwd=str(ROOT_DIR), capture_output=True, text=True, timeout=20, env=_git_env())
    pull_res = _safe_git_pull()
    push_res = subprocess.run(["git", "push", "origin", "main"], cwd=str(ROOT_DIR), capture_output=True, text=True, timeout=60, env=_git_env())
    combined = "\n".join(
        [s for s in [commit_res.stdout, pull_res.get("output", ""), push_res.stdout, push_res.stderr] if s and s.strip()]
    )
    ok = push_res.returncode == 0
    _LAST_SYNC_STATUS = {"ok": ok, "message": (push_res.stderr or combined).strip()[:300], "updated_at": datetime.now().isoformat(timespec="seconds")}
    return {"ok": ok, "output": combined or "Synced."}


def _auto_push_student_data(reason: str) -> None:
    """Commit, pull-rebase, and push student progress/uploads in the background."""
    def _worker():
        try:
            _safe_git_push(f"Auto-sync: {reason}", all_files=False)
        except Exception:
            pass
    threading.Thread(target=_worker, daemon=True).start()


def _build_materials_inventory(syllabus: Dict[str, Any]) -> List[Dict[str, Any]]:
    slug_map = {
        "Mathematics": "maths",
        "Science": "science",
        "Social Science": "social_science",
        "English": "english",
        "Hindi Course-A": "hindi_a",
        "Punjabi": "punjabi",
        "Information Technology (IT)": "it_402",
    }
    rows: List[Dict[str, Any]] = []
    for subj, meta in syllabus.items():
        slug = slug_map.get(subj, subj.lower().split()[0])
        syl_ok = bool(meta.get("syllabus_pdf") and (ROOT_DIR / meta["syllabus_pdf"]).exists())

        sqp_files = [Path(p).name for p in meta.get("sqp_pdfs", []) if (ROOT_DIR / p).exists()]
        if subj == "Mathematics":
            sqp_files = [f for f in sqp_files if "Standard" in f]

        old_dir = ROOT_DIR / "materials" / "old_papers" / slug
        old_pdfs = sorted(old_dir.rglob("*.pdf")) if old_dir.exists() else []
        by_tag: Dict[str, int] = {}
        for p in old_pdfs:
            rel_parts = p.relative_to(old_dir).parts
            tag = rel_parts[0] if len(rel_parts) > 1 else "other"
            by_tag[tag] = by_tag.get(tag, 0) + 1
        if subj == "Information Technology (IT)" and (ROOT_DIR / "materials" / "old_papers" / "IT_402_Board_MS_2025.pdf").exists():
            by_tag["2025_ms"] = by_tag.get("2025_ms", 0) + 1

        ncert_dir = ROOT_DIR / "materials" / "ncert_books" / slug
        ncert_pdfs = list(ncert_dir.rglob("*.pdf")) if ncert_dir.exists() else []

        rows.append(
            {
                "subject": subj,
                "code": meta.get("code", ""),
                "syllabus": "2026-27 Official PDF" if syl_ok else "Missing",
                "sample_papers_count": len(sqp_files),
                "sample_papers_summary": ", ".join(sqp_files) if sqp_files else "None",
                "old_papers_count": len(old_pdfs) + (1 if "2025_ms" in by_tag else 0),
                "old_papers_summary": ", ".join(f"{k}: {v}" for k, v in sorted(by_tag.items())) or "None",
                "ncert_count": len(ncert_pdfs),
                "ncert_summary": f"{len(ncert_pdfs)} PDFs" if ncert_pdfs else "Missing",
            }
        )
    return rows


@app.get("/api/bootstrap")
def bootstrap() -> Dict[str, Any]:
    api_key = os.getenv("GEMINI_API_KEY", "").strip()
    key_ready = bool(api_key and api_key != "your_gemini_api_key_here")
    syllabus = _read_json(PORTAL_DIR / "syllabus_index.json", {})
    history = _rebuild_history_from_exams()
    in_progress_exam = None
    if EXAMS_DIR.exists():
        for ep in sorted(EXAMS_DIR.glob("*.json"), reverse=True):
            ex_d = _read_json(ep, {})
            if ex_d.get("status") == "in_progress":
                in_progress_exam = ex_d
                break
    return {
        "api_key_configured": key_ready,
        "profile": _read_json(DATA_DIR / "student_profile.json", {}),
        "syllabus": syllabus,
        "history": history,
        "in_progress_exam": in_progress_exam,
        "weak_areas": _read_json(DATA_DIR / "weak_areas.json", []),
        "uploads": _read_json(UPLOADS_DIR / "uploads_log.json", []),
        "materials_inventory": _build_materials_inventory(syllabus),
        "git_sync": _get_git_sync_info(),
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
    # Auto-pull latest updates before generating a test
    _safe_git_pull()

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

    subj_meta = syllabus[req.subject]
    total_marks = (
        question_plan["mcq_1m"] * 1
        + question_plan["vsa_2m"] * 2
        + question_plan["sa_3m"] * 3
        + question_plan["case_4m"] * 4
        + question_plan["la_5m"] * 5
    )
    board_marks = int(subj_meta.get("max_marks", 80)) or 80
    board_mins = int(subj_meta.get("duration_min", 180)) or 180
    pace_base = 150 if board_mins == 180 else round(board_mins * (150 / 180))
    diff_factor = 0.9 if "Easy" in req.difficulty else (1.05 if any(k in req.difficulty for k in ("Hard", "Competency")) else 1.0)
    auto_duration_min = max(4, round(total_marks * (pace_base / board_marks) * diff_factor))

    all_weak = _read_json(DATA_DIR / "weak_areas.json", [])
    subj_weak = [w for w in all_weak if w.get("subject") == req.subject]

    recent_qs: List[str] = []
    if EXAMS_DIR.exists():
        for ep in sorted(EXAMS_DIR.glob("*.json"), reverse=True)[:10]:
            ex_data = _read_json(ep, {})
            if ex_data.get("subject") == req.subject and ex_data.get("status") == "completed":
                for q in ex_data.get("questions", []):
                    qt = (q.get("question_text") or "").strip()
                    if qt:
                        recent_qs.append(qt[:140])

    try:
        paper = generate_exam_paper(
            subject=req.subject,
            subject_meta=subj_meta,
            chapters=req.chapters,
            question_plan=question_plan,
            difficulty=req.difficulty,
            maths_level=profile.get("maths_level", "Standard (041)"),
            duration_min=auto_duration_min,
            weak_areas=subj_weak,
            recent_questions=recent_qs[:25],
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
        "duration_min": auto_duration_min,
        "total_marks": paper.get("total_marks", 0),
        "title": paper.get("title", f"{req.subject} Practice Test"),
        "instructions": paper.get("instructions", []),
        "questions": paper.get("questions", []),
        "status": "in_progress",
    }
    _write_json(EXAMS_DIR / f"{exam_id}.json", exam_record)
    _auto_push_student_data(f"generated {req.subject} test")
    return exam_record


@app.get("/api/exams/{exam_id}")
def api_get_exam(exam_id: str) -> Dict[str, Any]:
    path = EXAMS_DIR / f"{exam_id}.json"
    if not path.exists():
        raise HTTPException(status_code=404, detail="Exam not found")
    return _read_json(path, {})


@app.get("/api/exams/{exam_id}/print", response_class=HTMLResponse)
def api_print_exam(exam_id: str) -> HTMLResponse:
    import html as html_lib
    path = EXAMS_DIR / f"{exam_id}.json"
    if not path.exists():
        raise HTTPException(status_code=404, detail="Exam not found")
    ex = _read_json(path, {})
    ev = ex.get("evaluation") or {}
    mcq_map = {r["q_no"]: r for r in ev.get("mcq_results", [])}
    wr_map = {w["q_no"]: w for w in ev.get("written_evaluations", [])}

    q_blocks: List[str] = []
    for q in ex.get("questions", []):
        qno = q["q_no"]
        opts = "".join(f"<li>{html_lib.escape(o)}</li>" for o in q.get("options", []))
        opts_html = f"<ul>{opts}</ul>" if opts else ""
        ans_html = ""
        if ex.get("status") == "completed":
            if q.get("type") == "mcq":
                r = mcq_map.get(qno, {})
                ans_html = (
                    f"<div class='ans'><strong>Your Answer:</strong> {html_lib.escape(str(r.get('chosen_text', r.get('chosen', '-'))))} | "
                    f"<strong>Correct:</strong> {html_lib.escape(str(r.get('correct_text', r.get('correct', '-'))))} "
                    f"({r.get('marks_awarded', 0)}/{r.get('max_marks', 1)} M, {r.get('time_spent_sec', 0)}s)<br>"
                    f"<strong>Explanation:</strong> {html_lib.escape(str(r.get('explanation', q.get('explanation', ''))))}</div>"
                )
            else:
                w = wr_map.get(qno, {})
                pts = "".join(f"<li>{html_lib.escape(p)}</li>" for p in q.get("marking_scheme_points", []))
                ans_html = (
                    f"<div class='ans'><strong>Marks:</strong> {w.get('marks_awarded', 0)}/{q.get('marks', 0)} ({w.get('time_spent_sec', 0)}s)<br>"
                    f"<strong>Correct:</strong> {html_lib.escape(str(w.get('what_was_correct', '')))}<br>"
                    f"<strong>Missing/Wrong:</strong> {html_lib.escape(str(w.get('what_was_missing_or_wrong', '')))}<br>"
                    f"<strong>Suggested Exact Answer:</strong> {html_lib.escape(str(w.get('model_answer', w.get('suggested_exact_answer', ''))))}<br>"
                    f"<strong>CBSE Marking Scheme:</strong><ul>{pts}</ul></div>"
                )
        q_meta = (
            f"Q{qno}. [{html_lib.escape(q.get('section',''))}] {html_lib.escape(q.get('chapter',''))} ({html_lib.escape(q.get('level','Medium'))})"
            if ex.get("status") == "completed"
            else f"Q{qno}. [{html_lib.escape(q.get('section',''))}]"
        )
        q_blocks.append(
            f"<div class='q'><div class='qh'><span>{q_meta}</span>"
            f"<span>{q.get('marks',1)} Mark(s)</span></div>"
            f"<div class='qt'>{html_lib.escape(q.get('question_text',''))}</div>{opts_html}{ans_html}</div>"
        )

    score_line = (
        f"<p><strong>Score:</strong> {ev.get('total_score',0)} / {ev.get('max_marks', ex.get('total_marks',0))} ({ev.get('percentage',0)}%) | "
        f"<strong>Time Taken:</strong> {ev.get('time_taken_min',0)} min</p>"
        if ex.get("status") == "completed" else ""
    )
    page = f"""<!DOCTYPE html><html><head><meta charset="utf-8"><title>{html_lib.escape(ex.get('title','Exam'))}</title>
<link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/katex@0.16.11/dist/katex.min.css">
<script defer src="https://cdn.jsdelivr.net/npm/katex@0.16.11/dist/katex.min.js"></script>
<script defer src="https://cdn.jsdelivr.net/npm/katex@0.16.11/dist/contrib/auto-render.min.js"
  onload="renderMathInElement(document.body, {{delimiters:[{{left:'$$',right:'$$',display:true}},{{left:'$',right:'$',display:false}}]}});"></script>
<style>
  body {{ font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; max-width: 820px; margin: 24px auto; padding: 0 16px; color: #111; line-height: 1.5; }}
  .no-print {{ display: flex; justify-content: space-between; align-items: center; margin-bottom: 16px; padding-bottom: 10px; border-bottom: 1px solid #ddd; }}
  .btn {{ background: #2563eb; color: #fff; border: none; padding: 8px 16px; border-radius: 6px; font-weight: 600; cursor: pointer; }}
  .q {{ border: 1px solid #ddd; border-radius: 8px; padding: 12px; margin-bottom: 12px; page-break-inside: avoid; }}
  .qh {{ display: flex; justify-content: space-between; font-weight: 700; font-size: 0.9rem; margin-bottom: 6px; }}
  .qt {{ white-space: pre-wrap; }}
  .ans {{ background: #f8fafc; border-left: 3px solid #2563eb; padding: 8px 10px; margin-top: 8px; font-size: 0.88rem; }}
  @media print {{ .no-print {{ display: none; }} body {{ margin: 0; }} }}
</style></head><body>
<div class="no-print"><span>Printable Question Paper &amp; Answers</span><button class="btn" onclick="window.print()">Print / Save as PDF</button></div>
<h2>{html_lib.escape(ex.get('title','CBSE Practice Paper'))}</h2>
<p><strong>Subject:</strong> {html_lib.escape(ex.get('subject',''))} | <strong>Max Marks:</strong> {ex.get('total_marks',0)} | <strong>Duration:</strong> {ex.get('duration_min',0)} min</p>
{score_line}<hr/>
{''.join(q_blocks)}
</body></html>"""
    return HTMLResponse(content=page)


@app.post("/api/exams/{exam_id}/submit")
async def api_submit_exam(
    exam_id: str,
    mcq_answers_json: str = Form("{}"),
    question_times_json: str = Form("{}"),
    question_meta_json: str = Form("{}"),
    time_taken_sec: int = Form(0),
    sheets: List[UploadFile] = File(default=[]),
) -> Dict[str, Any]:
    exam_path = EXAMS_DIR / f"{exam_id}.json"
    if not exam_path.exists():
        raise HTTPException(status_code=404, detail="Exam not found")

    exam = _read_json(exam_path, {})
    mcq_answers: Dict[str, str] = json.loads(mcq_answers_json)
    question_times: Dict[str, int] = json.loads(question_times_json)
    question_meta: Dict[str, Dict[str, Any]] = json.loads(question_meta_json)

    q_by_no = {int(q["q_no"]): q for q in exam.get("questions", [])}

    # 1. Deterministic MCQ grading with full details & per-question time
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
            options = q.get("options", [])
            chosen_text = next((o for o in options if o.strip().upper().startswith(chosen)), chosen) if chosen else "Not answered"
            correct_text = next((o for o in options if o.strip().upper().startswith(correct)), correct)
            mcq_results.append(
                {
                    "q_no": q["q_no"],
                    "chapter": q.get("chapter", ""),
                    "level": q.get("level", "Medium"),
                    "question_text": q.get("question_text", ""),
                    "chosen": chosen or "Not answered",
                    "chosen_text": chosen_text,
                    "correct": correct,
                    "correct_text": correct_text,
                    "explanation": q.get("explanation", ""),
                    "time_spent_sec": int(question_times.get(q_no, 0)),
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
    for w in written_list:
        q_orig = q_by_no.get(int(w.get("q_no", 0)), {})
        w["chapter"] = q_orig.get("chapter", "")
        w["level"] = q_orig.get("level", "Medium")
        w["question_text"] = q_orig.get("question_text", "")
        w["marking_scheme_points"] = q_orig.get("marking_scheme_points", [])
        w["model_answer"] = q_orig.get("model_answer") or w.get("suggested_exact_answer", "")
        w["time_spent_sec"] = int(question_times.get(str(w.get("q_no", "")), 0))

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

    # Build per-question timings summary & update weak_areas.json
    question_timings = []
    weak_path = DATA_DIR / "weak_areas.json"
    weak_list = _read_json(weak_path, [])
    weak_map = {(w["subject"], w["chapter"]): w for w in weak_list}

    def _record_weakness(chapter_name: str, q_text: str, is_ok: bool) -> None:
        key = (exam.get("subject", ""), chapter_name or "General")
        entry = weak_map.get(
            key,
            {
                "subject": key[0],
                "chapter": key[1],
                "attempts": 0,
                "incorrect_count": 0,
                "recent_mistakes": [],
            },
        )
        entry["attempts"] += 1
        if not is_ok:
            entry["incorrect_count"] += 1
            snippet = q_text[:120]
            if snippet and snippet not in entry["recent_mistakes"]:
                entry["recent_mistakes"] = ([snippet] + entry["recent_mistakes"])[:5]
        weak_map[key] = entry

    for r in mcq_results:
        qm = question_meta.get(str(r["q_no"]), {})
        question_timings.append(
            {
                "q_no": r["q_no"],
                "marks": r["max_marks"],
                "level": r["level"],
                "chapter": r["chapter"],
                "time_sec": r["time_spent_sec"],
                "visits": qm.get("visits", 1),
                "answered_at_sec": qm.get("answered_at_sec"),
                "is_correct": r["is_correct"],
            }
        )
        _record_weakness(r["chapter"], r["question_text"], r["is_correct"])

    for w in written_list:
        qm = question_meta.get(str(w.get("q_no", "")), {})
        w_max = float(w.get("max_marks", 1)) or 1.0
        is_ok = float(w.get("marks_awarded", 0)) >= (0.75 * w_max)
        question_timings.append(
            {
                "q_no": w.get("q_no"),
                "marks": w_max,
                "level": w.get("level", "Medium"),
                "chapter": w.get("chapter", ""),
                "time_sec": w.get("time_spent_sec", 0),
                "visits": qm.get("visits", 1),
                "marked_answered": qm.get("answered", False),
                "answered_at_sec": qm.get("answered_at_sec"),
                "is_correct": is_ok,
            }
        )
        _record_weakness(w.get("chapter", ""), w.get("question_text", ""), is_ok)

    sorted_weak = sorted(
        weak_map.values(),
        key=lambda x: (x["incorrect_count"], x["incorrect_count"] / max(1, x["attempts"])),
        reverse=True,
    )
    _write_json(weak_path, sorted_weak)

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
            "question_timings": question_timings,
        }
    )
    _write_json(DATA_DIR / "exam_history.json", history)
    _auto_push_student_data(f"exam {exam.get('subject', '')} ({total_score}/{max_marks})")
    return exam


@app.post("/api/analytics/guidance")
def api_guidance() -> Dict[str, Any]:
    profile = _read_json(DATA_DIR / "student_profile.json", {})
    history = _read_json(DATA_DIR / "exam_history.json", [])
    weak_areas = _read_json(DATA_DIR / "weak_areas.json", [])
    try:
        return generate_study_guidance(profile, history, weak_areas)
    except Exception as exc:
        raise HTTPException(status_code=500, detail=str(exc))


@app.get("/api/parent/report")
def api_parent_report() -> Dict[str, Any]:
    """Build exhaustive parent progress report from all completed exams and weak areas."""
    history = _rebuild_history_from_exams()
    weak_areas = _read_json(DATA_DIR / "weak_areas.json", [])
    syllabus = _read_json(PORTAL_DIR / "syllabus_index.json", {})
    uploads = _read_json(UPLOADS_DIR / "uploads_log.json", [])

    by_level: Dict[str, Dict[str, Any]] = {}
    by_marks: Dict[str, Dict[str, Any]] = {}
    by_subject: Dict[str, Dict[str, Any]] = {}
    total_q = 0
    total_right = 0
    total_sec = 0

    for ex in history:
        subj = ex.get("subject", "Unknown")
        s_entry = by_subject.setdefault(
            subj,
            {"subject": subj, "tests": 0, "score": 0.0, "max_marks": 0.0, "time_min": 0.0, "questions": 0, "correct": 0},
        )
        s_entry["tests"] += 1
        s_entry["score"] += float(ex.get("score", 0))
        s_entry["max_marks"] += float(ex.get("max_marks", 0))
        s_entry["time_min"] += float(ex.get("time_taken_min", 0))

        for qt in ex.get("question_timings", []):
            total_q += 1
            s_entry["questions"] += 1
            sec = int(qt.get("time_sec", 0) or 0)
            total_sec += sec
            ok = bool(qt.get("is_correct"))
            if ok:
                total_right += 1
                s_entry["correct"] += 1

            lvl = qt.get("level", "Medium")
            l_entry = by_level.setdefault(lvl, {"level": lvl, "count": 0, "correct": 0, "total_sec": 0})
            l_entry["count"] += 1
            l_entry["total_sec"] += sec
            if ok:
                l_entry["correct"] += 1

            mk = f"{int(qt.get('marks', 1))}M"
            m_entry = by_marks.setdefault(mk, {"type": mk, "count": 0, "correct": 0, "total_sec": 0})
            m_entry["count"] += 1
            m_entry["total_sec"] += sec
            if ok:
                m_entry["correct"] += 1

    # Count chapters covered 1x vs 2x+
    total_chapters = sum(len(v.get("chapters", [])) for v in syllabus.values())
    touched_1x = 0
    mastered_2x = 0
    for subj, meta in syllabus.items():
        subj_hist = [h for h in history if h.get("subject") == subj]
        for ch in meta.get("chapters", []):
            ch_name = ch["name"]
            matches = [
                h for h in subj_hist
                if any(_chapter_matches(ch_name, c) for c in h.get("chapters", []))
                or any(_chapter_matches(ch_name, qt.get("chapter", "")) for qt in h.get("question_timings", []))
            ]
            if len(matches) >= 1:
                touched_1x += 1
            if len(matches) >= 2 and (sum(m.get("percentage", 0) for m in matches) / len(matches)) >= 75:
                mastered_2x += 1

    all_generated: List[Dict[str, Any]] = []
    if EXAMS_DIR.exists():
        for ep in sorted(EXAMS_DIR.glob("*.json"), reverse=True):
            try:
                ex_d = _read_json(ep, {})
                ev_d = ex_d.get("evaluation") or {}
                all_generated.append(
                    {
                        "exam_id": ex_d.get("exam_id", ep.stem),
                        "date": ev_d.get("completed_at") or ex_d.get("created_at", ""),
                        "subject": ex_d.get("subject", ""),
                        "chapters": ex_d.get("chapters", []),
                        "status": ex_d.get("status", "in_progress"),
                        "score": ev_d.get("total_score", 0),
                        "max_marks": ev_d.get("max_marks", ex_d.get("total_marks", 0)),
                        "percentage": ev_d.get("percentage", 0),
                        "time_taken_min": ev_d.get("time_taken_min", 0),
                    }
                )
            except Exception:
                continue

    return {
        "total_tests": len(history),
        "total_questions": total_q,
        "overall_accuracy": round((total_right / total_q) * 100, 1) if total_q else 0.0,
        "total_study_min": round(sum(float(h.get("time_taken_min", 0)) for h in history), 1),
        "chapters_total": total_chapters,
        "chapters_touched_1x": touched_1x,
        "chapters_mastered_2x": mastered_2x,
        "by_subject": list(by_subject.values()),
        "by_level": list(by_level.values()),
        "by_question_marks": list(by_marks.values()),
        "weak_areas": [w for w in weak_areas if w.get("incorrect_count", 0) > 0][:15],
        "recent_exams": list(reversed(history)),
        "all_generated": all_generated,
        "uploads": uploads,
        "git_sync": _get_git_sync_info(),
    }


@app.post("/api/drill/mcqs")
def api_drill_mcqs(req: DrillMcqRequest) -> Dict[str, Any]:
    try:
        return generate_formula_mcqs(req.subject, req.chapter, max(3, min(10, req.count)))
    except Exception as exc:
        raise HTTPException(status_code=500, detail=str(exc))


@app.post("/api/exams/{exam_id}/cancel")
def api_cancel_exam(exam_id: str) -> Dict[str, Any]:
    path = EXAMS_DIR / f"{exam_id}.json"
    if path.exists():
        ex = _read_json(path, {})
        if ex.get("status") == "in_progress":
            ex["status"] = "not_attempted"
            _write_json(path, ex)
    return {"ok": True}


@app.post("/api/chapters/briefing")
def api_chapter_briefing(req: ChapterTopicRequest) -> Dict[str, Any]:
    syllabus = _read_json(PORTAL_DIR / "syllabus_index.json", {})
    if req.subject not in syllabus:
        raise HTTPException(status_code=400, detail="Unknown subject")
    try:
        return generate_chapter_briefing(req.subject, syllabus[req.subject], req.chapter)
    except Exception as exc:
        raise HTTPException(status_code=500, detail=str(exc))


async def _synthesize_indian_female_mp3(text: str, out_path: Path) -> bool:
    """Generate natural Indian female teacher MP3 using edge-tts (auto-installs if missing)."""
    try:
        import edge_tts
    except ImportError:
        try:
            subprocess.run(
                [sys.executable, "-m", "pip", "install", "-q", "edge-tts"],
                capture_output=True,
                timeout=60,
            )
            import edge_tts
        except Exception:
            return False
    try:
        out_path.parent.mkdir(parents=True, exist_ok=True)
        comm = edge_tts.Communicate(text, "en-IN-PrabhatNeural", rate="+8%")
        await comm.save(str(out_path))
        return out_path.exists() and out_path.stat().st_size > 0
    except Exception:
        return False


@app.post("/api/chapters/audio-summary")
async def api_chapter_audio_summary(req: ChapterTopicRequest) -> Dict[str, Any]:
    syllabus = _read_json(PORTAL_DIR / "syllabus_index.json", {})
    if req.subject not in syllabus:
        raise HTTPException(status_code=400, detail="Unknown subject")
    safe_key = "".join(c if c.isalnum() else "_" for c in f"{req.subject}_{req.chapter}")[:90]
    cache_path = DATA_DIR / "summaries" / f"{safe_key}.json"
    mp3_path = DATA_DIR / "summaries" / f"{safe_key}.mp3"

    if cache_path.exists():
        data = _read_json(cache_path, {})
    else:
        try:
            data = generate_chapter_audio_summary(req.subject, syllabus[req.subject], req.chapter)
            _write_json(cache_path, data)
        except Exception as exc:
            raise HTTPException(status_code=500, detail=str(exc))

    if not mp3_path.exists():
        full_text = "\n\n".join(data.get("spoken_paragraphs", []))
        if full_text.strip():
            await _synthesize_indian_female_mp3(full_text, mp3_path)

    if mp3_path.exists():
        data["audio_url"] = f"/api/chapters/audio-file/{safe_key}.mp3"
    return data


@app.get("/api/chapters/audio-file/{filename}")
def api_chapter_audio_file(filename: str) -> FileResponse:
    safe_name = Path(filename).name
    mp3_path = DATA_DIR / "summaries" / safe_name
    if not mp3_path.exists():
        raise HTTPException(status_code=404, detail="Audio file not found")
    return FileResponse(str(mp3_path), media_type="audio/mpeg")


@app.post("/api/tutor/ask")
def api_tutor_ask(req: TutorQuestionRequest) -> Dict[str, Any]:
    if not req.question.strip():
        raise HTTPException(status_code=400, detail="Question cannot be empty.")
    try:
        return ask_tutor_question(req.question.strip(), req.subject)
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
    _auto_push_student_data(f"upload {clean_name}")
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

    # Ensure git user.name/email exist locally so commits never fail on a fresh Mac
    if not run_git(["config", "user.name"]).stdout.strip():
        run_git(["config", "user.name", "CBSE Student"])
    if not run_git(["config", "user.email"]).stdout.strip():
        run_git(["config", "user.email", "student@cbse10.local"])

    if req.action == "status":
        res = run_git(["status", "-sb"])
        return {"ok": res.returncode == 0, "output": res.stdout + res.stderr}

    if req.action == "pull":
        res = _safe_git_pull()
        if res["ok"] and "Already up to date" not in res["output"]:
            subprocess.run(
                [sys.executable, "-m", "pip", "install", "-q", "-r", str(PORTAL_DIR / "requirements.txt")],
                capture_output=True,
                timeout=90,
            )
        return res

    if req.action == "push":
        return _safe_git_push(req.message, all_files=True)

    raise HTTPException(status_code=400, detail="Invalid git action")


app.mount("/static", StaticFiles(directory=str(PORTAL_DIR / "static")), name="static")


@app.get("/")
def index() -> FileResponse:
    return FileResponse(
        str(PORTAL_DIR / "static" / "index.html"),
        headers={"Cache-Control": "no-store"},
    )
