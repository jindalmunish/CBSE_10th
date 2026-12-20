let state = {
  profile: {},
  syllabus: {},
  history: [],
  weakAreas: [],
  uploads: [],
  activeExam: null,
  lastViewedExamId: null,
  timerInterval: null,
  examStartMs: 0,
  examEndMs: 0,
  questionStartMs: 0,
  secondsElapsed: 0,
  secondsRemaining: 0,
  activeQuestionNo: null,
  questionTimes: {},
  questionMeta: {},
  isSubmitting: false,
};

function renderMath(el) {
  if (window.renderMathInElement && el) {
    try {
      window.renderMathInElement(el, {
        delimiters: [
          { left: '$$', right: '$$', display: true },
          { left: '$', right: '$', display: false },
        ],
        throwOnError: false,
      });
    } catch (_) {}
  }
}

document.querySelectorAll('.tab').forEach(btn => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.tab').forEach(t => t.classList.remove('active'));
    document.querySelectorAll('.tab-panel').forEach(p => p.classList.remove('active'));
    btn.classList.add('active');
    const tabId = btn.dataset.tab;
    document.getElementById(tabId).classList.add('active');
    if (tabId === 'targetsTab') renderDailyTargets();
    if (tabId === 'coverageTab') renderCoverage();
    if (tabId === 'analyticsTab') renderAnalytics();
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
  state.weakAreas = data.weak_areas || [];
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
  renderDailyBriefing();
  renderDailyTargets();
  renderAnalytics();
  renderCoverage();
  renderUploads();
  renderDateSheet();
  populateSettings();
  recalcMarks();
  autoPullOnOpen();
}

async function autoPullOnOpen() {
  if (sessionStorage.getItem('autoPulled')) return;
  sessionStorage.setItem('autoPulled', '1');
  try {
    const res = await fetch('/api/git/sync', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'pull', message: 'Auto-pull on open' }),
    });
    const data = await res.json();
    if (data.ok && data.output && !data.output.includes('Already up to date')) {
      showToast('Synced latest updates from GitHub! Reloading...');
      setTimeout(() => window.location.reload(), 1200);
    }
  } catch (_) {}
}

function getCoverageSummary() {
  let totalChapters = 0;
  let coveredChapters = 0;
  const pendingBySubject = {};
  Object.entries(state.syllabus).forEach(([subj, meta]) => {
    const chs = meta.chapters || [];
    const subjHistory = state.history.filter(h => h.subject === subj);
    const pendingList = [];
    chs.forEach(ch => {
      totalChapters++;
      const chShort = ch.name.includes(':') ? ch.name.split(':')[1].trim() : ch.name;
      const touched = subjHistory.some(h =>
        (h.chapters || []).some(c => c === ch.name || c === 'Full Syllabus' || ch.name.includes(c) || c.includes(chShort))
      );
      if (touched) coveredChapters++;
      else pendingList.push(ch.name);
    });
    pendingBySubject[subj] = pendingList;
  });
  return { totalChapters, coveredChapters, pendingBySubject };
}

function renderDailyBriefing() {
  const el = document.getElementById('dailyBriefing');
  if (!el) return;
  const now = new Date();
  const jan31 = new Date('2027-01-31T23:59:59');
  const dJan = Math.max(0, Math.ceil((jan31 - now) / 86400000));
  const cov = getCoverageSummary();
  const pendingCount = cov.totalChapters - cov.coveredChapters;

  const quotes = [
    "Small daily progress adds up to big board results. Stay steady, trust your practice, and give your best today!",
    "Every chapter you master today makes February effortless. You are capable, focused, and getting stronger every day!",
    "Consistency beats last-minute cramming. Knock out today's 3–5 hour target and celebrate each step forward!",
    "Mistakes in practice tests are your best teachers — every error fixed now is a guaranteed mark in the Board Exam!",
    "Keep your chin up and your pen moving! Steady effort by Jan 31 will make your Feb–Mar exams feel like a breeze."
  ];
  const dayIdx = Math.floor(now.getTime() / 86400000) % quotes.length;
  el.innerHTML = `
    <h3>Daily Focus Reminder — ${dJan} Days Left to Jan 31, 2027</h3>
    <p><strong>Progress:</strong> ${cov.coveredChapters} of ${cov.totalChapters} syllabus chapters/units attempted • <strong>${pendingCount} pending</strong> before Feb 1 full-paper rehearsals.</p>
    <p style="color:#166534;font-weight:600;">${quotes[dayIdx]}</p>
  `;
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
  const covSel = document.getElementById('coverageSubjectFilter');
  sel.innerHTML = '';
  if (covSel) covSel.innerHTML = '<option value="ALL">All Subjects (Overall)</option>';
  Object.keys(state.syllabus).forEach(subj => {
    const opt = document.createElement('option');
    opt.value = subj;
    opt.textContent = `${subj} (${state.syllabus[subj].code})`;
    sel.appendChild(opt);
    if (covSel) {
      const opt2 = document.createElement('option');
      opt2.value = subj;
      opt2.textContent = subj;
      covSel.appendChild(opt2);
    }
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
  recalcMarks();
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

  const subj = document.getElementById('subjectSelect').value;
  const meta = state.syllabus[subj] || { max_marks: 80, duration_min: 180 };
  const boardMarks = meta.max_marks || 80;
  const boardMins = meta.duration_min || 180;
  let autoMin = 0;
  if (total > 0) {
    if (total >= boardMarks) {
      autoMin = boardMins;
    } else {
      const paceBase = boardMins === 180 ? 160 : Math.round(boardMins * (160 / 180));
      autoMin = Math.max(4, Math.round(total * (paceBase / boardMarks)));
    }
  }
  document.getElementById('examDuration').value = autoMin;

  document.getElementById('marksPreview').textContent =
    `Total: ${qCount} questions • ${total} marks • Duration: ${autoMin} min`;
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
  state.isSubmitting = false;
  state.questionTimes = {};
  state.questionMeta = {};
  (exam.questions || []).forEach(q => {
    const k = String(q.q_no);
    state.questionTimes[k] = 0;
    state.questionMeta[k] = { visits: 0, answered: false, answered_at_sec: null };
  });
  state.activeQuestionNo = null;
  state.questionStartMs = 0;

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
    const qKey = String(q.q_no);
    const div = document.createElement('div');
    div.className = 'q-card';
    div.id = `qcard_${qKey}`;
    div.addEventListener('click', (e) => {
      if (e.target.closest('.q-answered-btn')) return;
      setActiveQuestion(qKey);
    });

    let optsHtml = '';
    if (q.type === 'mcq' && q.options) {
      optsHtml = q.options.map((opt, idx) => {
        const letter = ['A', 'B', 'C', 'D'][idx] || opt.charAt(0);
        return `<label class="mcq-opt"><input type="radio" name="mcq_${q.q_no}" value="${letter}" onchange="onMcqAnswered('${qKey}')" /> ${opt}</label>`;
      }).join('');
    } else {
      optsHtml = `
        <p class="hint">Write on paper (${q.word_limit || 'CBSE format'}) and click below once finished:</p>
        <button type="button" class="q-answered-btn" id="qdone_${qKey}" onclick="markWrittenAnswered('${qKey}')">Mark as Answered</button>
      `;
    }
    div.innerHTML = `
      <div class="q-head">
        <span>Q${q.q_no}. ${q.section ? `[${q.section}]` : ''}</span>
        <span>${q.marks} Mark${q.marks > 1 ? 's' : ''}</span>
      </div>
      <div class="q-text">${q.question_text}</div>
      ${optsHtml}
    `;
    qc.appendChild(div);
  });

  renderMath(qc);
  startTimer(exam.duration_min * 60);
}

function flushActiveQuestionTime() {
  if (state.activeQuestionNo && state.questionStartMs) {
    const delta = Math.max(0, Math.round((Date.now() - state.questionStartMs) / 1000));
    state.questionTimes[state.activeQuestionNo] = (state.questionTimes[state.activeQuestionNo] || 0) + delta;
    state.questionStartMs = Date.now();
  }
}

function setActiveQuestion(qKey) {
  if (state.activeQuestionNo === qKey) return;
  flushActiveQuestionTime();
  if (state.questionMeta[qKey]) {
    state.questionMeta[qKey].visits += 1;
  }
  state.activeQuestionNo = qKey;
  state.questionStartMs = Date.now();
  document.querySelectorAll('#questionsContainer .q-card').forEach(el => el.classList.remove('q-active'));
  const card = document.getElementById(`qcard_${qKey}`);
  if (card) card.classList.add('q-active');
}

function onMcqAnswered(qKey) {
  setActiveQuestion(qKey);
  if (state.questionMeta[qKey]) {
    state.questionMeta[qKey].answered = true;
    state.questionMeta[qKey].answered_at_sec = state.secondsElapsed;
  }
}

function markWrittenAnswered(qKey) {
  if (state.activeQuestionNo === qKey) {
    flushActiveQuestionTime();
  }
  const meta = state.questionMeta[qKey];
  const btn = document.getElementById(`qdone_${qKey}`);
  if (!meta || !btn) return;
  meta.answered = !meta.answered;
  meta.answered_at_sec = meta.answered ? state.secondsElapsed : null;
  btn.classList.toggle('done', meta.answered);
  btn.textContent = meta.answered ? 'Answered ✓' : 'Mark as Answered';
  if (meta.answered) {
    state.activeQuestionNo = null;
    state.questionStartMs = 0;
    document.querySelectorAll('#questionsContainer .q-card').forEach(el => el.classList.remove('q-active'));
  }
}

function formatSec(sec) {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function startTimer(totalSec) {
  if (state.timerInterval) clearInterval(state.timerInterval);
  state.examStartMs = Date.now();
  state.examEndMs = state.examStartMs + totalSec * 1000;
  state.secondsElapsed = 0;
  state.secondsRemaining = totalSec;
  updateTimerDisplay();
  state.timerInterval = setInterval(() => {
    const now = Date.now();
    state.secondsElapsed = Math.max(0, Math.round((now - state.examStartMs) / 1000));
    state.secondsRemaining = Math.max(0, Math.ceil((state.examEndMs - now) / 1000));
    updateTimerDisplay();
    if (state.secondsRemaining <= 0 && !state.isSubmitting) {
      clearInterval(state.timerInterval);
      showToast('Time is up! Auto-submitting your exam...');
      submitExam();
    }
  }, 500);
}

function updateTimerDisplay() {
  const sec = state.secondsRemaining;
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  const display = h > 0
    ? `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
    : `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  document.getElementById('timerDisplay').textContent = display;
  const box = document.querySelector('.timer-box');
  if (box) box.classList.toggle('urgent', sec > 0 && sec <= 300);
}

function cancelActiveExam() {
  if (state.timerInterval) clearInterval(state.timerInterval);
  state.activeExam = null;
  state.activeQuestionNo = null;
  state.questionStartMs = 0;
  state.isSubmitting = false;
  document.getElementById('activeExamCard').classList.add('hidden');
  document.getElementById('examBuilder').classList.remove('hidden');
}

async function submitExam() {
  if (!state.activeExam || state.isSubmitting) return;
  state.isSubmitting = true;
  flushActiveQuestionTime();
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
  fd.append('question_times_json', JSON.stringify(state.questionTimes));
  fd.append('question_meta_json', JSON.stringify(state.questionMeta));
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
    state.isSubmitting = false;
    btn.disabled = false;
    btn.textContent = 'Submit Exam for CBSE Grading';
  }
}

function openPrintPdf(examId) {
  const id = examId || state.lastViewedExamId;
  if (id) window.open(`/api/exams/${id}/print`, '_blank');
}

function showResult(exam) {
  state.lastViewedExamId = exam.exam_id;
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
    html += '<h3>MCQ Detailed Review</h3>';
    ev.mcq_results.forEach(r => {
      const cls = r.is_correct ? 'q-right' : 'q-wrong';
      const statusTxt = r.is_correct ? 'CORRECT' : 'INCORRECT';
      const tStr = r.time_spent_sec ? `${r.time_spent_sec}s` : '-';
      html += `
        <div class="q-card ${cls}">
          <div class="q-head">
            <span>Q${r.q_no} (${r.chapter || ''} • ${r.level || 'Medium'}) — ${statusTxt}</span>
            <span>${r.marks_awarded}/${r.max_marks} M • Time: ${tStr}</span>
          </div>
          ${r.question_text ? `<div class="q-text">${r.question_text}</div>` : ''}
          <p><strong>Your Answer:</strong> ${r.chosen_text || r.chosen} &nbsp;|&nbsp; <strong>Suggested Correct Answer:</strong> ${r.correct_text || r.correct}</p>
          ${r.explanation ? `<p><strong>Why / Solution:</strong> ${r.explanation}</p>` : ''}
        </div>`;
    });
  }

  if ((ev.written_evaluations || []).length) {
    html += '<h3 style="margin-top:18px;">Written Answers — CBSE Step-Wise Evaluation</h3>';
    ev.written_evaluations.forEach(w => {
      const pts = (w.marking_scheme_points || []).map(p => `<li>${p}</li>`).join('');
      const tStr = w.time_spent_sec ? `${w.time_spent_sec}s` : '-';
      html += `
        <div class="q-card">
          <div class="q-head">
            <span>Q${w.q_no} (${w.chapter || ''} • ${w.level || 'Medium'})</span>
            <span>${w.marks_awarded} / ${w.max_marks} Marks • Time: ${tStr}</span>
          </div>
          ${w.question_text ? `<div class="q-text">${w.question_text}</div>` : ''}
          <p><strong>What was correct:</strong> ${w.what_was_correct}</p>
          <p><strong>Missing / Incorrect:</strong> ${w.what_was_missing_or_wrong}</p>
          <p><strong>CBSE Tip:</strong> ${w.cbse_improvement_tip}</p>
          ${pts ? `<div><strong>Suggested CBSE Marking Points:</strong><ul>${pts}</ul></div>` : ''}
        </div>`;
    });
  }
  const detailsEl = document.getElementById('resultDetails');
  detailsEl.innerHTML = html;
  renderMath(detailsEl);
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

  const weakWrap = document.getElementById('weakAreasWrap');
  const weakItems = (state.weakAreas || []).filter(w => w.incorrect_count > 0);
  if (!weakItems.length) {
    weakWrap.innerHTML = '<p class="hint">No weak chapters recorded yet. Incorrect answers will automatically appear here and get extra practice in future tests.</p>';
  } else {
    weakWrap.innerHTML = '<table><tr><th>Subject</th><th>Chapter</th><th>Incorrect / Attempts</th><th>Recent Mistake Focus</th></tr>' +
      weakItems.slice(0, 10).map(w => `<tr><td>${w.subject}</td><td>${w.chapter}</td><td>${w.incorrect_count} / ${w.attempts}</td><td>${(w.recent_mistakes || [])[0] || '-'}</td></tr>`).join('') +
      '</table>';
  }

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
      <td><button class="btn-link" onclick="viewPastExam('${h.exam_id}')">Review</button> | <button class="btn-link" onclick="openPrintPdf('${h.exam_id}')">PDF</button></td>
    </tr>`;
  });
  tbl += '</table>';
  wrap.innerHTML = tbl;
}

function renderCoverage() {
  const container = document.getElementById('coverageContainer');
  if (!container) return;
  const filterVal = (document.getElementById('coverageSubjectFilter') || {}).value || 'ALL';
  let html = '';
  Object.entries(state.syllabus).forEach(([subj, meta]) => {
    if (filterVal !== 'ALL' && subj !== filterVal) return;
    const chapters = meta.chapters || [];
    const subjHistory = state.history.filter(h => h.subject === subj);
    const isFullAttempted = subjHistory.some(h => (h.chapters || []).includes('Full Syllabus'));

    let coveredCount = 0;
    let rows = '';
    chapters.forEach(ch => {
      const chName = ch.name;
      const chShort = chName.includes(':') ? chName.split(':')[1].trim() : chName;
      const matchingExams = subjHistory.filter(h =>
        (h.chapters || []).some(c => c === chName || c === 'Full Syllabus' || chName.includes(c) || c.includes(chShort))
      );

      let qCount = 0;
      let qCorrect = 0;
      let timeSec = 0;
      subjHistory.forEach(h => {
        (h.question_timings || []).forEach(qt => {
          const qtCh = (qt.chapter || '').toLowerCase();
          if (qtCh && (chName.toLowerCase().includes(qtCh) || qtCh.includes(chShort.toLowerCase()))) {
            qCount++;
            if (qt.is_correct) qCorrect++;
            timeSec += (qt.time_sec || 0);
          }
        });
      });

      const attempts = matchingExams.length;
      if (attempts > 0 || qCount > 0) coveredCount++;

      let avgPct = '-';
      let status = 'Pending';
      let effort = 'Not attempted yet — schedule 1st test';
      if (qCount > 0) {
        const pct = Math.round((qCorrect / qCount) * 100);
        avgPct = `${pct}% (${qCorrect}/${qCount} Qs)`;
        if (pct >= 75 && qCount >= 4) {
          status = 'Strong';
          effort = 'Good — quick revision before Jan 31';
        } else if (pct < 65) {
          status = 'Needs Practice';
          effort = 'Weak score — do 2 more targeted tests';
        } else {
          status = 'In Progress';
          effort = 'Practice more written & mixed questions';
        }
      } else if (attempts > 0 || isFullAttempted) {
        const avgEx = Math.round(matchingExams.reduce((s, e) => s + (e.percentage || 0), 0) / Math.max(1, attempts));
        avgPct = `${avgEx}%`;
        status = avgEx >= 75 ? 'In Progress' : 'Needs Practice';
        effort = 'Do chapter-specific drill to lock concepts';
      }

      const timeStr = timeSec > 0 ? `${Math.round(timeSec / 60)}m ${timeSec % 60}s` : '-';
      rows += `<tr>
        <td>${chName}</td>
        <td>${attempts}</td>
        <td>${avgPct}</td>
        <td>${timeStr}</td>
        <td><strong>${status}</strong></td>
        <td>${effort}</td>
      </tr>`;
    });

    const pctCov = chapters.length ? Math.round((coveredCount / chapters.length) * 100) : 0;
    html += `
      <div style="margin-bottom:22px;">
        <div class="row-between">
          <h3 style="margin:0;">${subj} (${coveredCount}/${chapters.length} chapters touched — ${pctCov}%)</h3>
        </div>
        <table>
          <tr><th>Chapter / Unit</th><th>Tests</th><th>Accuracy</th><th>Time</th><th>Status</th><th>Effort Needed</th></tr>
          ${rows}
        </table>
      </div>`;
  });
  container.innerHTML = html;
}

function renderDailyTargets() {
  const listEl = document.getElementById('dailyTargetsList');
  if (!listEl) return;
  const hours = +(document.getElementById('dailyHoursSelect') || {}).value || 4;
  const totalMins = hours * 60;
  const cov = getCoverageSummary();
  const todayKey = `targets_${new Date().toISOString().slice(0, 10)}`;
  const savedDone = JSON.parse(localStorage.getItem(todayKey) || '{}');

  const scheduleWeights = [
    { subject: 'Mathematics', ratio: 0.30, tip: 'Solve NCERT examples + 1 timed chapter/mixed test' },
    { subject: 'Science', ratio: 0.25, tip: 'Revise 1 chapter (concepts + numericals/equations) + practice test' },
    { subject: 'Social Science', ratio: 0.20, tip: 'Read 1 NCERT chapter + practice 3M/5M points & map work' },
    { subject: 'Punjabi', ratio: 0.10, tip: 'Early prep (back-to-back with Hindi on Mar 4!): grammar/writing/textbook' },
    { subject: 'English', ratio: 0.08, tip: '1 unseen passage or writing format + literature Q&A' },
    { subject: 'Hindi Course-A', ratio: 0.07, tip: 'Vyakaran / Kshitij / Kritika revision' },
  ];

  let html = '';
  scheduleWeights.forEach((item, idx) => {
    const mins = Math.round(totalMins * item.ratio);
    const pending = cov.pendingBySubject[item.subject] || [];
    const nextChapter = pending.length ? pending[0] : 'Revision / Weak-area mixed practice';
    const weakEntry = (state.weakAreas || []).find(w => w.subject === item.subject && w.incorrect_count > 0);
    const weakHint = weakEntry ? ` | Focus weak area: ${weakEntry.chapter}` : '';
    const isDone = !!savedDone[idx];
    html += `
      <label class="target-item ${isDone ? 'done' : ''}">
        <input type="checkbox" ${isDone ? 'checked' : ''} onchange="toggleDailyTarget(${idx})" style="width:auto;margin-top:4px;" />
        <div>
          <strong>${item.subject} — ${mins} mins</strong>
          <div style="font-size:0.88rem;color:#334155;margin-top:2px;">Next Topic: <strong>${nextChapter}</strong>${weakHint}</div>
          <div style="font-size:0.82rem;color:#64748b;margin-top:2px;">${item.tip}</div>
        </div>
      </label>`;
  });
  listEl.innerHTML = html;
}

function toggleDailyTarget(idx) {
  const todayKey = `targets_${new Date().toISOString().slice(0, 10)}`;
  const savedDone = JSON.parse(localStorage.getItem(todayKey) || '{}');
  savedDone[idx] = !savedDone[idx];
  localStorage.setItem(todayKey, JSON.stringify(savedDone));
  renderDailyTargets();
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
    const subjList = (g.subject_wise_suggestions || []).map(s => `<li><strong>${s.subject}:</strong> ${s.action}</li>`).join('');
    box.innerHTML = `
      <p><strong>Readiness Summary:</strong> ${g.summary}</p>
      <p><strong>Speed Insight:</strong> ${g.speed_insight}</p>
      <strong>Priority Actions:</strong>
      <ul>${(g.priority_actions || []).map(a => `<li>${a}</li>`).join('')}</ul>
      ${subjList ? `<strong>Subject-Wise Guidance:</strong><ul>${subjList}</ul>` : ''}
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
  if (action === 'pull' && data.ok) {
    if (data.output && !data.output.includes('Already up to date')) {
      setTimeout(() => window.location.reload(), 1200);
    } else {
      await bootstrap();
    }
  }
}

bootstrap();
