let state = {
  profile: {},
  syllabus: {},
  history: [],
  uploads: [],
  activeExam: null,
  timerInterval: null,
  secondsElapsed: 0,
  secondsRemaining: 0,
};

document.querySelectorAll('.tab').forEach(btn => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.tab').forEach(t => t.classList.remove('active'));
    document.querySelectorAll('.tab-panel').forEach(p => p.classList.remove('active'));
    btn.classList.add('active');
    document.getElementById(btn.dataset.tab).classList.add('active');
  });
});

function showToast(msg) {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.classList.remove('hidden');
  setTimeout(() => el.classList.add('hidden'), 4500);
}

async function bootstrap() {
  const res = await fetch('/api/bootstrap');
  const data = await res.json();
  state.profile = data.profile || {};
  state.syllabus = data.syllabus || {};
  state.history = data.history || [];
  state.uploads = data.uploads || [];

  const apiBadge = document.getElementById('apiBadge');
  if (data.api_key_configured) {
    apiBadge.textContent = 'Gemini API Ready';
    apiBadge.className = 'status-pill ok';
  } else {
    apiBadge.textContent = 'Add GEMINI_API_KEY in .env';
    apiBadge.className = 'status-pill err';
  }

  updateCountdown();
  populateSubjects();
  renderAnalytics();
  renderUploads();
  renderDateSheet();
  populateSettings();
  recalcMarks();
}

function updateCountdown() {
  const now = new Date();
  const jan31 = new Date('2027-01-31T23:59:59');
  const feb17 = new Date('2027-02-17T10:30:00');
  const dJan = Math.max(0, Math.ceil((jan31 - now) / 86400000));
  const dFeb = Math.max(0, Math.ceil((feb17 - now) / 86400000));
  document.getElementById('countdownText').textContent =
    `${dJan} days to Jan 31 syllabus target • ${dFeb} days to First Board Exam (Feb 17, 2027)`;
}

function populateSubjects() {
  const sel = document.getElementById('subjectSelect');
  sel.innerHTML = '';
  Object.keys(state.syllabus).forEach(subj => {
    const opt = document.createElement('option');
    opt.value = subj;
    opt.textContent = `${subj} (${state.syllabus[subj].code})`;
    sel.appendChild(opt);
  });
  onSubjectChange();
}

function onSubjectChange() {
  const subj = document.getElementById('subjectSelect').value;
  const meta = state.syllabus[subj] || { chapters: [] };
  const list = document.getElementById('chapterList');
  list.innerHTML = '';
  (meta.chapters || []).forEach(ch => {
    const lbl = document.createElement('label');
    lbl.className = 'chapter-item';
    lbl.innerHTML = `<input type="checkbox" value="${ch.name}" /> <span>${ch.name} <small style="color:#64748b">(${ch.unit_marks}M unit)</small></span>`;
    list.appendChild(lbl);
  });
}

function clearChapterSelection() {
  document.querySelectorAll('#chapterList input[type="checkbox"]').forEach(cb => (cb.checked = false));
}

function applyFullBoardPreset() {
  const subj = document.getElementById('subjectSelect').value;
  if (subj.includes('Information Technology')) {
    document.getElementById('qMcq').value = 24;
    document.getElementById('qVsa').value = 5;
    document.getElementById('qSa').value = 0;
    document.getElementById('qCase').value = 4;
    document.getElementById('qLa').value = 0;
    document.getElementById('examDuration').value = 120;
  } else {
    document.getElementById('qMcq').value = 20;
    document.getElementById('qVsa').value = 5;
    document.getElementById('qSa').value = 6;
    document.getElementById('qCase').value = 3;
    document.getElementById('qLa').value = 4;
    document.getElementById('examDuration').value = 180;
  }
  recalcMarks();
}

function recalcMarks() {
  const m1 = +document.getElementById('qMcq').value || 0;
  const m2 = +document.getElementById('qVsa').value || 0;
  const m3 = +document.getElementById('qSa').value || 0;
  const m4 = +document.getElementById('qCase').value || 0;
  const m5 = +document.getElementById('qLa').value || 0;
  const total = m1 * 1 + m2 * 2 + m3 * 3 + m4 * 4 + m5 * 5;
  const qCount = m1 + m2 + m3 + m4 + m5;
  document.getElementById('marksPreview').textContent = `Total: ${qCount} questions • ${total} marks`;
}

async function generateExam() {
  const btn = document.getElementById('generateBtn');
  btn.disabled = true;
  btn.textContent = 'Generating CBSE Paper...';

  const chapters = Array.from(document.querySelectorAll('#chapterList input:checked')).map(c => c.value);
  const payload = {
    subject: document.getElementById('subjectSelect').value,
    chapters,
    mcq_1m: +document.getElementById('qMcq').value || 0,
    vsa_2m: +document.getElementById('qVsa').value || 0,
    sa_3m: +document.getElementById('qSa').value || 0,
    case_4m: +document.getElementById('qCase').value || 0,
    la_5m: +document.getElementById('qLa').value || 0,
    difficulty: document.getElementById('difficultySelect').value,
    duration_min: +document.getElementById('examDuration').value || 45,
  };

  try {
    const res = await fetch('/api/exams/generate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.detail || 'Failed to generate exam');
    startExamView(data);
  } catch (err) {
    showToast('Error: ' + err.message);
  } finally {
    btn.disabled = false;
    btn.textContent = 'Generate Exam Paper';
  }
}

function startExamView(exam) {
  state.activeExam = exam;
  document.getElementById('examBuilder').classList.add('hidden');
  document.getElementById('resultCard').classList.add('hidden');
  document.getElementById('activeExamCard').classList.remove('hidden');

  document.getElementById('examTitle').textContent = exam.title;
  document.getElementById('examMeta').textContent = `${exam.subject} • ${exam.total_marks} Marks • ${exam.duration_min} Minutes`;

  const inst = document.getElementById('examInstructions');
  inst.innerHTML = '<strong>Instructions:</strong><ul>' +
    (exam.instructions || []).map(i => `<li>${i}</li>`).join('') + '</ul>';

  const qc = document.getElementById('questionsContainer');
  qc.innerHTML = '';
  (exam.questions || []).forEach(q => {
    const div = document.createElement('div');
    div.className = 'q-card';
    let optsHtml = '';
    if (q.type === 'mcq' && q.options) {
      optsHtml = q.options.map((opt, idx) => {
        const letter = ['A', 'B', 'C', 'D'][idx] || opt.charAt(0);
        return `<label class="mcq-opt"><input type="radio" name="mcq_${q.q_no}" value="${letter}" /> ${opt}</label>`;
      }).join('');
    } else {
      optsHtml = `<p class="hint">Write on paper (${q.word_limit || 'CBSE format'}) and upload sheet below.</p>`;
    }
    div.innerHTML = `
      <div class="q-head">
        <span>Q${q.q_no}. [${q.section || ''}] — ${q.chapter || ''}</span>
        <span>${q.marks} Mark${q.marks > 1 ? 's' : ''}</span>
      </div>
      <div class="q-text">${q.question_text}</div>
      ${optsHtml}
    `;
    qc.appendChild(div);
  });

  startTimer(exam.duration_min * 60);
}

function startTimer(totalSec) {
  if (state.timerInterval) clearInterval(state.timerInterval);
  state.secondsElapsed = 0;
  state.secondsRemaining = totalSec;
  updateTimerDisplay();
  state.timerInterval = setInterval(() => {
    state.secondsElapsed++;
    if (state.secondsRemaining > 0) state.secondsRemaining--;
    updateTimerDisplay();
  }, 1000);
}

function updateTimerDisplay() {
  const m = Math.floor(state.secondsRemaining / 60);
  const s = state.secondsRemaining % 60;
  document.getElementById('timerDisplay').textContent =
    `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function cancelActiveExam() {
  if (state.timerInterval) clearInterval(state.timerInterval);
  document.getElementById('activeExamCard').classList.add('hidden');
  document.getElementById('examBuilder').classList.remove('hidden');
}

async function submitExam() {
  if (!state.activeExam) return;
  const btn = document.getElementById('submitExamBtn');
  btn.disabled = true;
  btn.textContent = 'Checking MCQs & Grading Handwritten Sheets...';
  if (state.timerInterval) clearInterval(state.timerInterval);

  const mcqAnswers = {};
  (state.activeExam.questions || []).forEach(q => {
    if (q.type === 'mcq') {
      const checked = document.querySelector(`input[name="mcq_${q.q_no}"]:checked`);
      if (checked) mcqAnswers[String(q.q_no)] = checked.value;
    }
  });

  const fd = new FormData();
  fd.append('mcq_answers_json', JSON.stringify(mcqAnswers));
  fd.append('time_taken_sec', String(state.secondsElapsed));
  const files = document.getElementById('answerSheetsInput').files;
  for (let i = 0; i < files.length; i++) {
    fd.append('sheets', files[i]);
  }

  try {
    const res = await fetch(`/api/exams/${state.activeExam.exam_id}/submit`, {
      method: 'POST',
      body: fd,
    });
    const evaluated = await res.json();
    if (!res.ok) throw new Error(evaluated.detail || 'Submission failed');
    showResult(evaluated);
    await bootstrap();
  } catch (err) {
    showToast('Error: ' + err.message);
  } finally {
    btn.disabled = false;
    btn.textContent = 'Submit Exam for CBSE Grading';
  }
}

function showResult(exam) {
  const ev = exam.evaluation || {};
  document.getElementById('activeExamCard').classList.add('hidden');
  document.getElementById('examBuilder').classList.add('hidden');
  document.getElementById('resultCard').classList.remove('hidden');

  document.getElementById('resultSummary').innerHTML = `
    <div class="stat-card"><div class="stat-val">${ev.total_score} / ${ev.max_marks}</div><div class="stat-lbl">Total Score (${ev.percentage}%)</div></div>
    <div class="stat-card"><div class="stat-val">${ev.mcq_score} / ${ev.mcq_max}</div><div class="stat-lbl">MCQ Score</div></div>
    <div class="stat-card"><div class="stat-val">${ev.written_score} / ${ev.written_max}</div><div class="stat-lbl">Written Score</div></div>
    <div class="stat-card"><div class="stat-val">${ev.time_taken_min} min</div><div class="stat-lbl">Time Taken (Limit: ${exam.duration_min}m)</div></div>
  `;

  let html = `<div class="guidance-box"><strong>Overall Examiner Feedback:</strong> ${ev.overall_written_feedback || ''}</div>`;
  if ((ev.mcq_results || []).length) {
    html += '<h3>MCQ Breakdown</h3><table><tr><th>Q#</th><th>Your Answer</th><th>Correct</th><th>Marks</th></tr>';
    ev.mcq_results.forEach(r => {
      html += `<tr><td>Q${r.q_no}</td><td>${r.chosen}</td><td>${r.correct}</td><td>${r.marks_awarded}/${r.max_marks}</td></tr>`;
    });
    html += '</table>';
  }

  if ((ev.written_evaluations || []).length) {
    html += '<h3 style="margin-top:18px;">Written Answers — CBSE Step-Wise Evaluation</h3>';
    ev.written_evaluations.forEach(w => {
      html += `
        <div class="q-card">
          <div class="q-head"><span>Q${w.q_no}</span><span>${w.marks_awarded} / ${w.max_marks} Marks</span></div>
          <p><strong>What was correct:</strong> ${w.what_was_correct}</p>
          <p><strong>Missing / Incorrect:</strong> ${w.what_was_missing_or_wrong}</p>
          <p><strong>CBSE Tip:</strong> ${w.cbse_improvement_tip}</p>
        </div>`;
    });
  }
  document.getElementById('resultDetails').innerHTML = html;
}

function resetToBuilder() {
  document.getElementById('resultCard').classList.add('hidden');
  document.getElementById('examBuilder').classList.remove('hidden');
}

function renderAnalytics() {
  const stats = {};
  state.history.forEach(h => {
    if (!stats[h.subject]) stats[h.subject] = { tests: 0, score: 0, max: 0, mins: 0 };
    stats[h.subject].tests++;
    stats[h.subject].score += h.score;
    stats[h.subject].max += h.max_marks;
    stats[h.subject].mins += h.time_taken_min;
  });

  const cardsEl = document.getElementById('subjectStats');
  cardsEl.innerHTML = Object.keys(stats).length ? '' : '<p class="hint">Complete your first exam to see subject-wise stats.</p>';
  Object.entries(stats).forEach(([subj, s]) => {
    const pct = s.max ? ((s.score / s.max) * 100).toFixed(1) : '0.0';
    const pace = s.max ? (s.mins / s.max).toFixed(2) : '0.00';
    cardsEl.innerHTML += `
      <div class="stat-card">
        <div class="stat-val">${pct}%</div>
        <div class="stat-lbl"><strong>${subj}</strong> (${s.tests} test${s.tests > 1 ? 's' : ''}, ${pace} min/mark)</div>
      </div>`;
  });

  const wrap = document.getElementById('historyTableWrap');
  if (!state.history.length) {
    wrap.innerHTML = '<p class="hint">No completed exams recorded yet.</p>';
    return;
  }
  let tbl = '<table><tr><th>Date</th><th>Subject</th><th>Scope</th><th>Score</th><th>Time</th><th>Action</th></tr>';
  [...state.history].reverse().forEach(h => {
    tbl += `<tr>
      <td>${(h.completed_at || '').slice(0, 10)}</td>
      <td>${h.subject}</td>
      <td>${(h.chapters || []).join(', ')}</td>
      <td>${h.score}/${h.max_marks} (${h.percentage}%)</td>
      <td>${h.time_taken_min} min</td>
      <td><button class="btn-link" onclick="viewPastExam('${h.exam_id}')">Review</button></td>
    </tr>`;
  });
  tbl += '</table>';
  wrap.innerHTML = tbl;
}

async function viewPastExam(examId) {
  const res = await fetch(`/api/exams/${examId}`);
  const exam = await res.json();
  document.querySelector('.tab[data-tab="examTab"]').click();
  showResult(exam);
}

async function loadGuidance() {
  const btn = document.getElementById('guidanceBtn');
  btn.disabled = true;
  btn.textContent = 'Analyzing...';
  try {
    const res = await fetch('/api/analytics/guidance', { method: 'POST' });
    const g = await res.json();
    if (!res.ok) throw new Error(g.detail || 'Failed');
    const box = document.getElementById('guidanceBox');
    box.classList.remove('hidden');
    box.innerHTML = `
      <p><strong>Readiness Summary:</strong> ${g.summary}</p>
      <p><strong>Speed Insight:</strong> ${g.speed_insight}</p>
      <strong>Priority Actions:</strong>
      <ul>${(g.priority_actions || []).map(a => `<li>${a}</li>`).join('')}</ul>
    `;
  } catch (err) {
    showToast('Error: ' + err.message);
  } finally {
    btn.disabled = false;
    btn.textContent = 'Get AI Study Guidance';
  }
}

async function uploadPdfWithRemarks() {
  const fileInput = document.getElementById('uploadPdfFile');
  if (!fileInput.files.length) return showToast('Please choose a PDF file first.');
  const fd = new FormData();
  fd.append('pdf_file', fileInput.files[0]);
  fd.append('subject', document.getElementById('uploadSubject').value);
  fd.append('category', document.getElementById('uploadCategory').value);
  fd.append('remarks', document.getElementById('uploadRemarks').value);

  const res = await fetch('/api/uploads/pdf', { method: 'POST', body: fd });
  const data = await res.json();
  if (!res.ok) return showToast('Upload failed: ' + (data.detail || ''));
  showToast('PDF saved! Click "Push to GitHub" to share with Dad & Antigravity.');
  fileInput.value = '';
  document.getElementById('uploadRemarks').value = '';
  await bootstrap();
}

function renderUploads() {
  const el = document.getElementById('uploadsList');
  if (!state.uploads.length) {
    el.innerHTML = '<p class="hint">No PDFs uploaded from the portal yet.</p>';
    return;
  }
  el.innerHTML = '<table><tr><th>Date</th><th>Subject</th><th>File</th><th>Remarks</th></tr>' +
    state.uploads.map(u => `<tr><td>${u.uploaded_at.slice(0,10)}</td><td>${u.subject}</td><td>${u.relative_path}</td><td>${u.remarks || '-'}</td></tr>`).join('') +
    '</table>';
}

function renderDateSheet() {
  const rows = state.profile.date_sheet || [];
  let html = '<table><tr><th>Date</th><th>Subject</th><th>Code</th><th>Timing</th><th>Max Marks</th><th>Gap</th></tr>';
  rows.forEach(r => {
    html += `<tr><td>${r.date}</td><td><strong>${r.subject}</strong></td><td>${r.code}</td><td>${r.time}</td><td>${r.max_marks}</td><td>${r.gap_note}</td></tr>`;
  });
  html += '</table>';
  document.getElementById('dateSheetTable').innerHTML = html;
}

function populateSettings() {
  document.getElementById('studentNameInput').value = state.profile.student_name || '';
  document.getElementById('mathsLevelSelect').value = state.profile.maths_level || 'Standard (041)';
}

async function saveProfile() {
  const res = await fetch('/api/profile', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      student_name: document.getElementById('studentNameInput').value,
      maths_level: document.getElementById('mathsLevelSelect').value,
    }),
  });
  if (res.ok) {
    showToast('Profile saved!');
    await bootstrap();
  }
}

async function gitSync(action) {
  showToast(`Running git ${action}...`);
  const res = await fetch('/api/git/sync', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action, message: `Student portal sync (${new Date().toISOString().slice(0,16)})` }),
  });
  const data = await res.json();
  showToast(data.output || (data.ok ? 'Sync complete' : 'Sync failed'));
  if (action === 'pull' && data.ok) await bootstrap();
}

bootstrap();
