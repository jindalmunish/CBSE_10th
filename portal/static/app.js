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

const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function formatDate(val) {
  if (!val) return '-';
  const d = new Date(val);
  if (isNaN(d.getTime())) return String(val).slice(0, 10);
  const dd = String(d.getDate()).padStart(2, '0');
  const mmm = MONTHS_SHORT[d.getMonth()];
  const yy = String(d.getFullYear()).slice(-2);
  return `${dd}-${mmm}-${yy}`;
}

function normChapter(s) {
  return String(s || '')
    .toLowerCase()
    .replace(/^(history|geography|pol sci|economics|section [abc]|khand [a-z]+|bhaag [ivx]+|part [ab]( unit \d+)?|ch\s*\d+)\s*[:\-]?\s*/i, '')
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function chapterMatches(chName, examOrQtChapter) {
  const raw = String(examOrQtChapter || '').trim();
  if (!raw) return false;
  if (raw === 'Full Syllabus' || raw === chName) return true;
  const nFull = normChapter(chName);
  const nShort = chName.includes(':') ? normChapter(chName.split(':')[1]) : nFull;
  const nCandidate = normChapter(raw);
  if (!nCandidate) return false;
  return (
    nFull === nCandidate ||
    nShort === nCandidate ||
    nFull.includes(nCandidate) ||
    nCandidate.includes(nShort)
  );
}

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
    if (tabId === 'formulasTab') renderFormulas();
    if (tabId === 'coverageTab') renderCoverage();
    if (tabId === 'momTab') renderMomDashboard();
    if (tabId === 'parentTab') loadParentReport();
    if (tabId === 'inventoryTab') renderInventory();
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
  state.inventory = data.materials_inventory || [];

  const apiBadge = document.getElementById('apiBadge');
  if (data.api_key_configured) {
    apiBadge.textContent = 'Gemini API Ready';
    apiBadge.className = 'status-pill ok';
  } else {
    apiBadge.textContent = 'Add GEMINI_API_KEY in .env';
    apiBadge.className = 'status-pill err';
  }

  const syncBadge = document.getElementById('syncBadge');
  const gs = data.git_sync || {};
  if (syncBadge) {
    if (!gs.initialized) {
      syncBadge.textContent = 'Git Not Linked';
      syncBadge.className = 'status-pill err';
    } else if (gs.last_sync && gs.last_sync.ok === false) {
      syncBadge.textContent = 'Sync Issue (Check Push)';
      syncBadge.title = gs.last_sync.message || '';
      syncBadge.className = 'status-pill err';
    } else if ((gs.unpushed || 0) > 0 || (gs.uncommitted || 0) > 0) {
      syncBadge.textContent = `${gs.unpushed || 0} unpushed / ${gs.uncommitted || 0} unsaved`;
      syncBadge.className = 'status-pill';
    } else {
      syncBadge.textContent = 'GitHub Synced ✓';
      syncBadge.className = 'status-pill ok';
    }
  }

  updateCountdown();
  populateSubjects();
  renderDailyBriefing();
  renderDailyTargets();
  onFormulaSubjectChange();
  renderAnalytics();
  renderCoverage();
  renderMomDashboard();
  loadParentReport();
  renderInventory();
  renderUploads();
  renderDateSheet();
  populateSettings();
  recalcMarks();
  await restoreInterruptedExam(data.in_progress_exam);
}

function renderInventory() {
  const el = document.getElementById('inventoryContainer');
  if (!el) return;
  const rows = state.inventory || [];
  if (!rows.length) {
    el.innerHTML = '<p class="hint">No inventory data available.</p>';
    return;
  }
  let html = '<table><tr><th>Subject</th><th>Syllabus</th><th>Sample Papers</th><th>Old Board Papers (Unique Sets)</th><th>NCERT Books</th></tr>';
  rows.forEach(r => {
    html += `<tr>
      <td><strong>${r.subject}</strong> <small>(${r.code})</small></td>
      <td>${r.syllabus}</td>
      <td><strong>${r.sample_papers_count}</strong><br><small style="color:#64748b">${r.sample_papers_summary}</small></td>
      <td><strong>${r.old_papers_count}</strong><br><small style="color:#64748b">${r.old_papers_summary}</small></td>
      <td><strong>${r.ncert_count}</strong><br><small style="color:#64748b">${r.ncert_summary}</small></td>
    </tr>`;
  });
  html += '</table>';
  el.innerHTML = html;
}

async function loadParentReport() {
  const el = document.getElementById('parentReportContainer');
  if (!el) return;
  try {
    const res = await fetch('/api/parent/report');
    const r = await res.json();
    if (!res.ok) throw new Error(r.detail || 'Failed');

    const subjRows = (r.by_subject || []).map(s => {
      const pct = s.max_marks ? ((s.score / s.max_marks) * 100).toFixed(1) : '0.0';
      const pace = s.max_marks ? (s.time_min / s.max_marks).toFixed(2) : '0.00';
      return `<tr><td><strong>${s.subject}</strong></td><td>${s.tests}</td><td>${s.score}/${s.max_marks} (${pct}%)</td><td>${s.time_min.toFixed(1)} min</td><td>${pace} min/mark</td></tr>`;
    }).join('') || '<tr><td colspan="5">No tests completed yet.</td></tr>';

    const lvlRows = (r.by_level || []).map(l => {
      const acc = l.count ? ((l.correct / l.count) * 100).toFixed(1) : '0.0';
      const avgS = l.count ? Math.round(l.total_sec / l.count) : 0;
      return `<tr><td><strong>${l.level}</strong></td><td>${l.count}</td><td>${l.correct}/${l.count} (${acc}%)</td><td>${avgS}s / Q</td></tr>`;
    }).join('') || '<tr><td colspan="4">No question-level data yet.</td></tr>';

    const mkRows = (r.by_question_marks || []).map(m => {
      const acc = m.count ? ((m.correct / m.count) * 100).toFixed(1) : '0.0';
      const avgS = m.count ? Math.round(m.total_sec / m.count) : 0;
      return `<tr><td><strong>${m.type}</strong></td><td>${m.count}</td><td>${m.correct}/${m.count} (${acc}%)</td><td>${avgS}s / Q</td></tr>`;
    }).join('') || '<tr><td colspan="4">No question-type data yet.</td></tr>';

    const weakRows = (r.weak_areas || []).map(w =>
      `<tr><td>${w.subject}</td><td>${w.chapter}</td><td>${w.incorrect_count}/${w.attempts}</td><td>${(w.recent_mistakes || [])[0] || '-'}</td></tr>`
    ).join('') || '<tr><td colspan="4">No weak areas flagged yet.</td></tr>';

    const examRows = (r.all_generated || r.recent_exams || []).map(ex => {
      const dt = ex.date || ex.completed_at;
      const st = ex.status || 'completed';
      const scoreTxt = st === 'completed' ? `${ex.score} / ${ex.max_marks} (${ex.percentage}%)` : st;
      const timeTxt = st === 'completed' ? `${ex.time_taken_min} min` : '-';
      return `<tr>
        <td>${formatDate(dt)}</td>
        <td><strong>${ex.subject}</strong></td>
        <td>${(ex.chapters || []).join(', ')}</td>
        <td>${scoreTxt}</td>
        <td>${timeTxt}</td>
        <td><button class="btn-link" onclick="viewPastExam('${ex.exam_id}')">Review</button> | <button class="btn-link" onclick="openPrintPdf('${ex.exam_id}')">Single PDF (Q&amp;A)</button></td>
      </tr>`;
    }).join('') || '<tr><td colspan="6">No tests generated yet.</td></tr>';

    const uploadRows = (r.uploads || []).map(u =>
      `<tr><td>${formatDate(u.uploaded_at)}</td><td>${u.subject}</td><td>${u.relative_path}</td><td>${u.remarks || '-'}</td></tr>`
    ).join('') || '<tr><td colspan="4">No student PDF uploads yet.</td></tr>';

    el.innerHTML = `
      <div class="summary-cards">
        <div class="stat-card"><div class="stat-val">${r.total_tests}</div><div class="stat-lbl">Total Tests Completed</div></div>
        <div class="stat-card"><div class="stat-val">${r.overall_accuracy}%</div><div class="stat-lbl">Overall Question Accuracy</div></div>
        <div class="stat-card"><div class="stat-val">${r.total_study_min} min</div><div class="stat-lbl">Total Exam Time Logged</div></div>
        <div class="stat-card"><div class="stat-val">${r.chapters_touched_1x} / ${r.chapters_total}</div><div class="stat-lbl">Chapters Touched (${r.chapters_mastered_2x} Mastered 2x+)</div></div>
      </div>

      <h3>1. Subject-Wise Performance &amp; Speed (Target: ≤ 2.25 min/mark)</h3>
      <table><tr><th>Subject</th><th>Tests</th><th>Score</th><th>Total Time</th><th>Pace</th></tr>${subjRows}</table>

      <div class="grid-2" style="margin-top:18px;">
        <div>
          <h3>2. Difficulty-Level Breakdown</h3>
          <table><tr><th>Level</th><th>Qs</th><th>Accuracy</th><th>Avg Speed</th></tr>${lvlRows}</table>
        </div>
        <div>
          <h3>3. Question-Type Breakdown</h3>
          <table><tr><th>Type</th><th>Qs</th><th>Accuracy</th><th>Avg Speed</th></tr>${mkRows}</table>
        </div>
      </div>

      <h3 style="margin-top:18px;">4. Weak Chapters &amp; Mistakes to Reinforce</h3>
      <table><tr><th>Subject</th><th>Chapter</th><th>Incorrect / Attempts</th><th>Recent Mistake</th></tr>${weakRows}</table>

      <h3 style="margin-top:18px;">5. All Completed Tests (Click "Single PDF (Q&amp;A)" for Full Paper + Answers)</h3>
      <table><tr><th>Date</th><th>Subject</th><th>Chapters</th><th>Score</th><th>Time</th><th>Actions</th></tr>${examRows}</table>

      <h3 style="margin-top:18px;">6. Student Uploaded PDFs &amp; Remarks</h3>
      <table><tr><th>Date</th><th>Subject</th><th>File</th><th>Remarks</th></tr>${uploadRows}</table>
    `;
  } catch (err) {
    el.innerHTML = `<p style="color:#dc2626;">Error loading report: ${err.message}</p>`;
  }
}

function renderMomDashboard() {
  const el = document.getElementById('momDashboardContainer');
  if (!el) return;
  const filterSubj = (document.getElementById('momSubjectFilter') || {}).value || 'ALL';

  const now = new Date();
  const jan15 = new Date('2027-01-15T23:59:59');
  const daysToJan15 = Math.max(1, Math.ceil((jan15 - now) / 86400000));

  let totalCh = 0;
  let completedCh = 0;
  let totalCorrect = 0;
  let totalQ = 0;
  const subjectData = [];

  Object.entries(state.syllabus).forEach(([subj, meta]) => {
    const subjHistory = state.history.filter(h => h.subject === subj);
    const chRows = [];
    let mastered = 0, inProg = 0, weak = 0, pending = 0;

    (meta.chapters || []).forEach(ch => {
      totalCh++;
      const chName = ch.name;
      const chShort = chName.includes(':') ? chName.split(':')[1].trim() : chName;
      const matching = subjHistory.filter(h =>
        (h.chapters || []).some(c => chapterMatches(chName, c)) ||
        (h.question_timings || []).some(qt => chapterMatches(chName, qt.chapter))
      );

      let qCount = 0, qRight = 0, secSpent = 0;
      subjHistory.forEach(h => {
        (h.question_timings || []).forEach(qt => {
          if (chapterMatches(chName, qt.chapter)) {
            qCount++;
            if (qt.is_correct) qRight++;
            secSpent += (qt.time_sec || 0);
          }
        });
      });

      const attempts = matching.length;
      let acc = null;
      if (qCount > 0) {
        acc = Math.round((qRight / qCount) * 100);
        totalQ += qCount;
        totalCorrect += qRight;
      } else if (attempts > 0) {
        acc = Math.round(matching.reduce((s, e) => s + (e.percentage || 0), 0) / attempts);
      }

      let status = 'pending', statusLabel = 'Pending';
      if (attempts > 0 || qCount > 0) {
        completedCh++;
        if (acc !== null && acc < 65) { status = 'weak'; statusLabel = 'Weak (<65%)'; weak++; }
        else if (attempts >= 2 && (acc === null || acc >= 75)) { status = 'mastered'; statusLabel = 'Mastered (2x+)'; mastered++; }
        else { status = 'progress'; statusLabel = attempts === 1 ? '1x Done' : 'In Progress'; inProg++; }
      } else {
        pending++;
      }

      chRows.push({ name: chName, unit: ch.unit, unitMarks: ch.unit_marks, attempts, acc, secSpent, status, statusLabel });
    });

    subjectData.push({
      subject: subj,
      total: chRows.length,
      mastered, inProg, weak, pending,
      chapters: chRows,
      tests: subjHistory.length,
    });
  });

  const pendingCh = Math.max(0, totalCh - completedCh);
  const overallPct = totalCh ? Math.round((completedCh / totalCh) * 100) : 0;
  const overallAcc = totalQ ? Math.round((totalCorrect / totalQ) * 100) : 0;
  const dailyHrsJan15 = Math.min(8.0, Math.max(2.0, (pendingCh * 2.2) / daysToJan15)).toFixed(1);
  const chPerDay = (pendingCh / daysToJan15).toFixed(1);

  // SVG Donut ring
  const r = 42, circ = 2 * Math.PI * r;
  const dash = ((overallPct / 100) * circ).toFixed(1);

  let subjCardsHtml = '';
  subjectData.forEach(s => {
    const pM = s.total ? (s.mastered / s.total) * 100 : 0;
    const pP = s.total ? (s.inProg / s.total) * 100 : 0;
    const pW = s.total ? (s.weak / s.total) * 100 : 0;
    const doneS = s.total - s.pending;
    const pctS = s.total ? Math.round((doneS / s.total) * 100) : 0;
    subjCardsHtml += `
      <div class="stat-card" style="cursor:pointer;" onclick="document.getElementById('momSubjectFilter').value='${s.subject.replace(/'/g, "\\'")}';renderMomDashboard();">
        <div class="row-between"><strong>${s.subject}</strong><span>${doneS}/${s.total} (${pctS}%)</span></div>
        <div class="stacked-bar">
          <div style="width:${pM}%;background:#16a34a;" title="Mastered"></div>
          <div style="width:${pP}%;background:#2563eb;" title="In Progress"></div>
          <div style="width:${pW}%;background:#dc2626;" title="Weak"></div>
        </div>
        <div class="hint" style="font-size:0.75rem;margin-top:6px;">Mastered: ${s.mastered} • In Progress: ${s.inProg} • Weak: ${s.weak} • Pending: ${s.pending}</div>
      </div>`;
  });

  let drillHtml = '';
  subjectData.forEach(s => {
    if (filterSubj !== 'ALL' && s.subject !== filterSubj) return;
    const rows = s.chapters.map(c => {
      const accBarW = c.acc !== null ? c.acc : 0;
      const barColor = c.status === 'mastered' ? '#16a34a' : c.status === 'weak' ? '#dc2626' : c.status === 'progress' ? '#2563eb' : '#cbd5e1';
      const timeTxt = c.secSpent > 0 ? `${Math.round(c.secSpent / 60)}m ${c.secSpent % 60}s` : '-';
      return `<tr>
        <td>${c.name}<br><small style="color:#64748b">${c.unit} (${c.unitMarks}M)</small></td>
        <td><span class="ch-pill ${c.status}">${c.statusLabel}</span></td>
        <td>${c.attempts}</td>
        <td style="min-width:140px;">
          <div class="row-between" style="font-size:0.8rem;"><span>${c.acc !== null ? c.acc + '%' : 'Not tested'}</span></div>
          <div class="bar-track" style="height:8px;"><div class="bar-fill" style="width:${accBarW}%;background:${barColor};"></div></div>
        </td>
        <td>${timeTxt}</td>
      </tr>`;
    }).join('');
    drillHtml += `
      <h3 style="margin-top:20px;">${s.subject} — Chapter Drill-Down</h3>
      <table><tr><th>Chapter</th><th>Status</th><th>Tests</th><th>% Knowledge Correct</th><th>Time</th></tr>${rows}</table>`;
  });

  el.innerHTML = `
    <div class="forecast-box ${overallPct >= 50 ? 'ahead' : 'behind'}" style="margin-top:14px;">
      <div style="display:flex;align-items:center;gap:20px;flex-wrap:wrap;">
        <svg width="110" height="110" viewBox="0 0 110 110">
          <circle cx="55" cy="55" r="${r}" fill="none" stroke="#e2e8f0" stroke-width="12" />
          <circle cx="55" cy="55" r="${r}" fill="none" stroke="#2563eb" stroke-width="12" stroke-dasharray="${dash} ${circ}" stroke-linecap="round" transform="rotate(-90 55 55)" />
          <text x="55" y="59" text-anchor="middle" font-size="18" font-weight="800" fill="#0f172a">${overallPct}%</text>
        </svg>
        <div style="flex:1;min-width:240px;">
          <h3 style="margin:0 0 6px;">Syllabus Completion Target: 15-Jan-27 (${daysToJan15} days left)</h3>
          <p style="margin:4px 0;"><strong>Completed:</strong> ${completedCh} of ${totalCh} chapters • <strong>Pending:</strong> ${pendingCh} chapters • <strong>Overall Knowledge Accuracy:</strong> ${overallAcc}%</p>
          <p style="margin:4px 0;color:#b91c1c;font-weight:700;">Required Daily Effort to Finish by 15-Jan-27: ~${dailyHrsJan15} hours/day (~${chPerDay} chapters/day)</p>
        </div>
      </div>
    </div>

    <h3 style="margin-top:18px;">Subject-Wise Completion Overview <small style="font-weight:400;color:#64748b;">(Green: Mastered • Blue: In Progress • Red: Weak • Gray: Pending — Click a card to drill down)</small></h3>
    <div class="grid-2">${subjCardsHtml}</div>
    ${drillHtml}
  `;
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
      const touched = subjHistory.some(h =>
        (h.chapters || []).some(c => chapterMatches(ch.name, c)) ||
        (h.question_timings || []).some(qt => chapterMatches(ch.name, qt.chapter))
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
  const jan15 = new Date('2027-01-15T23:59:59');
  const dJan = Math.max(0, Math.ceil((jan15 - now) / 86400000));
  const cov = getCoverageSummary();
  const pendingCount = cov.totalChapters - cov.coveredChapters;

  const quotes = [
    "Small daily progress adds up to big board results. Stay steady, trust your practice, and give your best today!",
    "Every chapter you master today makes February effortless. You are capable, focused, and getting stronger every day!",
    "Consistency beats last-minute cramming. Knock out today's study target and celebrate each step forward!",
    "Mistakes in practice tests are your best teachers — every error fixed now is a guaranteed mark in the Board Exam!",
    "Keep your chin up and your pen moving! Steady effort by 15-Jan-27 will make your Feb–Mar exams feel like a breeze."
  ];
  const dayIdx = Math.floor(now.getTime() / 86400000) % quotes.length;
  el.innerHTML = `
    <h3>Daily Focus Reminder — ${dJan} Days Left to 15-Jan-27</h3>
    <p><strong>Progress:</strong> ${cov.coveredChapters} of ${cov.totalChapters} syllabus chapters/units attempted • <strong>${pendingCount} pending</strong> before 01-Feb-27 full-paper rehearsals.</p>
    <p style="color:#166534;font-weight:600;">${quotes[dayIdx]}</p>
  `;
}

function updateCountdown() {
  const now = new Date();
  const jan15 = new Date('2027-01-15T23:59:59');
  const feb17 = new Date('2027-02-17T10:30:00');
  const dJan = Math.max(0, Math.ceil((jan15 - now) / 86400000));
  const dFeb = Math.max(0, Math.ceil((feb17 - now) / 86400000));
  document.getElementById('countdownText').textContent =
    `${dJan} days to 15-Jan-27 syllabus target • ${dFeb} days to First Board Exam (17-Feb-27)`;
}

function populateSubjects() {
  const sel = document.getElementById('subjectSelect');
  const covSel = document.getElementById('coverageSubjectFilter');
  const momSel = document.getElementById('momSubjectFilter');
  sel.innerHTML = '';
  if (covSel) covSel.innerHTML = '<option value="ALL">All Subjects (Overall)</option>';
  if (momSel) momSel.innerHTML = '<option value="ALL">All Subjects</option>';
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
    if (momSel) {
      const opt3 = document.createElement('option');
      opt3.value = subj;
      opt3.textContent = subj;
      momSel.appendChild(opt3);
    }
  });
  onSubjectChange();
}

function onSubjectChange() {
  const subj = document.getElementById('subjectSelect').value;
  const meta = state.syllabus[subj] || { chapters: [] };
  const list = document.getElementById('chapterList');
  list.innerHTML = '';

  // Group chapters by CBSE Unit so it is immediately clear which chapters form each unit
  const groups = {};
  (meta.chapters || []).forEach(ch => {
    const uKey = `${ch.unit || 'General'} (${ch.unit_marks || 0} Marks)`;
    if (!groups[uKey]) groups[uKey] = [];
    groups[uKey].push(ch);
  });

  Object.entries(groups).forEach(([unitLabel, chs], idx) => {
    const grp = document.createElement('div');
    grp.className = 'unit-group';
    grp.innerHTML = `
      <div class="unit-header">
        <span>${unitLabel}</span>
        <button type="button" class="btn-link" style="font-size:0.78rem;" onclick="toggleUnitGroup(${idx})">Select / Clear Unit</button>
      </div>
      <div class="unit-chapters" id="unitgrp_${idx}">
        ${chs.map(ch => `<label class="chapter-item"><input type="checkbox" value="${ch.name}" /> <span>${ch.name}</span></label>`).join('')}
      </div>
    `;
    list.appendChild(grp);
  });
  recalcMarks();
}

function toggleUnitGroup(idx) {
  const box = document.getElementById(`unitgrp_${idx}`);
  if (!box) return;
  const cbs = Array.from(box.querySelectorAll('input[type="checkbox"]'));
  const allChecked = cbs.every(c => c.checked);
  cbs.forEach(c => { c.checked = !allChecked; });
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
  const diff = (document.getElementById('difficultySelect') || {}).value || 'CBSE Standard Mix';
  const meta = state.syllabus[subj] || { max_marks: 80, duration_min: 180 };
  const boardMarks = meta.max_marks || 80;
  const boardMins = meta.duration_min || 180;
  let autoMin = 0;
  if (total > 0) {
    const paceBase = boardMins === 180 ? 150 : Math.round(boardMins * (150 / 180));
    const diffFactor = diff.includes('Easy') ? 0.9 : ((diff.includes('Hard') || diff.includes('Competency')) ? 1.05 : 1.0);
    autoMin = Math.max(4, Math.round(total * (paceBase / boardMarks) * diffFactor));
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

function startExamView(exam, savedState) {
  state.activeExam = exam;
  state.isSubmitting = false;
  state.questionTimes = (savedState && savedState.questionTimes) || {};
  state.questionMeta = (savedState && savedState.questionMeta) || {};
  const savedMcq = (savedState && savedState.mcq_answers) || {};
  (exam.questions || []).forEach(q => {
    const k = String(q.q_no);
    if (state.questionTimes[k] === undefined) state.questionTimes[k] = 0;
    if (!state.questionMeta[k]) state.questionMeta[k] = { visits: 0, answered: false, answered_at_sec: null };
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
        const chk = savedMcq[qKey] === letter ? 'checked' : '';
        return `<label class="mcq-opt"><input type="radio" name="mcq_${q.q_no}" value="${letter}" ${chk} onchange="onMcqAnswered('${qKey}')" /> ${opt}</label>`;
      }).join('');
    } else {
      const isDone = !!(state.questionMeta[qKey] && state.questionMeta[qKey].answered);
      optsHtml = `
        <p class="hint">Write on paper (${q.word_limit || 'CBSE format'}) and click below once finished:</p>
        <button type="button" class="q-answered-btn ${isDone ? 'done' : ''}" id="qdone_${qKey}" onclick="markWrittenAnswered('${qKey}')">${isDone ? 'Answered ✓' : 'Mark as Answered'}</button>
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
  const fullSec = Math.max(60, (Number(exam.duration_min) || 15) * 60);
  const remSec = (savedState && savedState.secondsRemaining > 0) ? savedState.secondsRemaining : fullSec;
  const elapSec = (savedState && savedState.secondsElapsed >= 0) ? savedState.secondsElapsed : 0;
  startTimer(remSec, elapSec);
}

function saveActiveExamState() {
  if (!state.activeExam) return;
  const mcq_answers = {};
  (state.activeExam.questions || []).forEach(q => {
    if (q.type === 'mcq') {
      const ch = document.querySelector(`input[name="mcq_${q.q_no}"]:checked`);
      if (ch) mcq_answers[String(q.q_no)] = ch.value;
    }
  });
  localStorage.setItem('active_exam_state', JSON.stringify({
    exam_id: state.activeExam.exam_id,
    mcq_answers,
    secondsRemaining: state.secondsRemaining,
    secondsElapsed: state.secondsElapsed,
    questionTimes: state.questionTimes,
    questionMeta: state.questionMeta,
  }));
}

async function restoreInterruptedExam(serverInProgress) {
  if (state.activeExam) return;
  let saved = null;
  try { saved = JSON.parse(localStorage.getItem('active_exam_state') || 'null'); } catch (_) {}
  const targetId = (saved && saved.exam_id) || (serverInProgress && serverInProgress.exam_id);
  if (!targetId) return;

  try {
    const res = await fetch(`/api/exams/${targetId}`);
    if (!res.ok) return localStorage.removeItem('active_exam_state');
    const exam = await res.json();
    if (exam.status !== 'in_progress') return localStorage.removeItem('active_exam_state');
    startExamView(exam, saved && saved.exam_id === exam.exam_id ? saved : null);
    showToast('Resumed your interrupted exam automatically!');
  } catch (_) {}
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

function startTimer(totalSec, initialElapsed = 0) {
  if (state.timerInterval) clearInterval(state.timerInterval);
  state.examStartMs = Date.now() - initialElapsed * 1000;
  state.examEndMs = Date.now() + totalSec * 1000;
  state.secondsElapsed = initialElapsed;
  state.secondsRemaining = totalSec;
  updateTimerDisplay();
  saveActiveExamState();
  state.timerInterval = setInterval(() => {
    const now = Date.now();
    state.secondsElapsed = Math.max(0, Math.round((now - state.examStartMs) / 1000));
    state.secondsRemaining = Math.max(0, Math.ceil((state.examEndMs - now) / 1000));
    updateTimerDisplay();
    saveActiveExamState();
    if (state.secondsRemaining <= 0 && !state.isSubmitting) {
      clearInterval(state.timerInterval);
      showToast('Time is up! Auto-submitting your exam...');
      submitExam();
    }
  }, 1000);
}

function updateTimerDisplay() {
  const sec = Math.max(0, Number(state.secondsRemaining) || 0);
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

async function cancelActiveExam() {
  if (state.timerInterval) clearInterval(state.timerInterval);
  const examId = state.activeExam && state.activeExam.exam_id;
  localStorage.removeItem('active_exam_state');
  state.activeExam = null;
  state.activeQuestionNo = null;
  state.questionStartMs = 0;
  state.isSubmitting = false;
  document.getElementById('activeExamCard').classList.add('hidden');
  document.getElementById('examBuilder').classList.remove('hidden');
  if (examId) {
    try { await fetch(`/api/exams/${examId}/cancel`, { method: 'POST' }); } catch (_) {}
  }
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
    localStorage.removeItem('active_exam_state');
    state.activeExam = null;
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
      const exactAns = w.model_answer || w.suggested_exact_answer || '';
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
          ${exactAns ? `<div style="background:#f0fdf4;border-left:3px solid #16a34a;padding:8px 10px;margin:8px 0;"><strong>Suggested Exact CBSE Answer:</strong><div class="q-text" style="margin-top:4px;">${exactAns}</div></div>` : ''}
          ${pts ? `<div><strong>CBSE Marking Points:</strong><ul>${pts}</ul></div>` : ''}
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
  renderPaceForecast();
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

  const weeklyWrap = document.getElementById('weeklyProgressWrap');
  if (weeklyWrap) {
    const cov = getCoverageSummary();
    const pendingCount = cov.totalChapters - cov.coveredChapters;
    const jan15 = new Date('2027-01-15T23:59:59');
    const dJan = Math.max(1, Math.ceil((jan15 - new Date()) / 86400000));
    const weeksLeft = Math.max(1, (dJan / 7)).toFixed(1);
    const chaptersPerWeek = (pendingCount / Math.max(1, dJan / 7)).toFixed(1);
    const suggestedHrs = pendingCount > 45 ? '4.5–5 hrs/day' : pendingCount > 25 ? '3.5–4.5 hrs/day' : '3–3.5 hrs/day';

    const weeks = {};
    state.history.forEach(h => {
      const dt = new Date(h.completed_at || Date.now());
      const day = dt.getDay();
      const monday = new Date(dt);
      monday.setDate(dt.getDate() - ((day + 6) % 7));
      const wkKey = monday.toISOString().slice(0, 10);
      if (!weeks[wkKey]) weeks[wkKey] = { tests: 0, score: 0, max: 0, mins: 0 };
      weeks[wkKey].tests++;
      weeks[wkKey].score += (h.score || 0);
      weeks[wkKey].max += (h.max_marks || 0);
      weeks[wkKey].mins += (h.time_taken_min || 0);
    });

    let wkHtml = `<p class="hint" style="margin-bottom:8px;"><strong>Pace Target to Finish by 15-Jan-27:</strong> ${pendingCount} chapters pending over ${weeksLeft} weeks → <strong>~${chaptersPerWeek} chapters/week</strong> • Recommended study time: <strong>${suggestedHrs}</strong>.</p>`;
    const wkKeys = Object.keys(weeks).sort().reverse();
    if (!wkKeys.length) {
      wkHtml += '<p class="hint">Weekly breakdown will appear after your first completed exam.</p>';
    } else {
      wkHtml += '<table><tr><th>Week Starting</th><th>Tests</th><th>Avg Score</th><th>Total Time</th></tr>' +
        wkKeys.map(k => {
          const w = weeks[k];
          const p = w.max ? ((w.score / w.max) * 100).toFixed(1) : '0.0';
          return `<tr><td>${formatDate(k)}</td><td>${w.tests}</td><td>${p}%</td><td>${Math.round(w.mins)} min</td></tr>`;
        }).join('') + '</table>';
    }
    weeklyWrap.innerHTML = wkHtml;
  }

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
      <td>${formatDate(h.completed_at)}</td>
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
        (h.chapters || []).some(c => chapterMatches(chName, c)) ||
        (h.question_timings || []).some(qt => chapterMatches(chName, qt.chapter))
      );

      let qCount = 0;
      let qCorrect = 0;
      let timeSec = 0;
      subjHistory.forEach(h => {
        (h.question_timings || []).forEach(qt => {
          if (chapterMatches(chName, qt.chapter)) {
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
        if (pct >= 75 && attempts >= 2) {
          status = 'Mastered (2x+)';
          effort = 'Strong — quick revision before 15-Jan-27';
        } else if (pct < 65) {
          status = 'Needs Practice';
          effort = 'Weak score — repeat 2+ more targeted tests';
        } else {
          status = attempts < 2 ? '1x Done (Do 2x)' : 'In Progress';
          effort = attempts < 2 ? 'Complete at least 1 more test (2x rule)' : 'Practice more written & mixed questions';
        }
      } else if (attempts > 0 || isFullAttempted) {
        const avgEx = Math.round(matchingExams.reduce((s, e) => s + (e.percentage || 0), 0) / Math.max(1, attempts));
        avgPct = `${avgEx}%`;
        status = attempts >= 2 && avgEx >= 75 ? 'Mastered (2x+)' : 'In Progress';
        effort = attempts < 2 ? 'Do 1 more chapter drill (2x rule)' : 'Good — keep revising';
      }

      const timeStr = timeSec > 0 ? `${Math.round(timeSec / 60)}m ${timeSec % 60}s` : '-';
      rows += `<tr>
        <td>${chName}</td>
        <td>${attempts}</td>
        <td>${avgPct}</td>
        <td>${timeStr}</td>
        <td><strong>${status}</strong></td>
        <td>${effort}</td>
        <td><button class="btn btn-secondary btn-sm" onclick="openAudioSummary('${subj.replace(/'/g, "\\'")}', '${chName.replace(/'/g, "\\'")}')">Listen Summary</button></td>
      </tr>`;
    });

    const pctCov = chapters.length ? Math.round((coveredCount / chapters.length) * 100) : 0;
    html += `
      <div style="margin-bottom:22px;">
        <div class="row-between">
          <h3 style="margin:0;">${subj} (${coveredCount}/${chapters.length} chapters touched — ${pctCov}%)</h3>
        </div>
        <table>
          <tr><th>Chapter / Unit</th><th>Tests</th><th>Accuracy</th><th>Time</th><th>Status</th><th>Effort Needed</th><th>Audio</th></tr>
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
      <div class="target-item ${isDone ? 'done' : ''}" style="justify-content:space-between;align-items:center;flex-wrap:wrap;">
        <label style="display:flex;align-items:flex-start;gap:12px;margin:0;cursor:pointer;flex:1;">
          <input type="checkbox" ${isDone ? 'checked' : ''} onchange="toggleDailyTarget(${idx})" style="width:auto;margin-top:4px;" />
          <div>
            <strong>${item.subject} — ${mins} mins</strong>
            <div style="font-size:0.88rem;color:#334155;margin-top:2px;">Next Topic: <strong>${nextChapter}</strong>${weakHint}</div>
            <div style="font-size:0.82rem;color:#64748b;margin-top:2px;">${item.tip}</div>
          </div>
        </label>
        <button class="btn btn-primary btn-sm" type="button" onclick="startDailyTargetFlow('${item.subject.replace(/'/g, "\\'")}', '${nextChapter.replace(/'/g, "\\'")}')">Start Target →</button>
      </div>`;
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

const DAILY_FORMULAS = [
  {
    id: 'math_alg',
    subject: 'Mathematics',
    title: 'Real Numbers, Polynomials, Linear & Quadratic Equations, AP',
    items: [
      'Real Numbers: $\\text{HCF}(a,b) \\times \\text{LCM}(a,b) = a \\times b$',
      'Quadratic Polynomial $ax^2+bx+c$: $\\alpha+\\beta = -\\frac{b}{a}$, $\\alpha\\beta = \\frac{c}{a}$',
      'Linear Pair $a_1x+b_1y+c_1=0$, $a_2x+b_2y+c_2=0$: Intersecting ($\\frac{a_1}{a_2} \\neq \\frac{b_1}{b_2}$), Parallel ($\\frac{a_1}{a_2}=\\frac{b_1}{b_2}\\neq\\frac{c_1}{c_2}$), Coincident (all equal)',
      'Quadratic Formula: $x = \\frac{-b \\pm \\sqrt{b^2 - 4ac}}{2a}$, Discriminant $D = b^2 - 4ac$ ($D>0$ distinct real, $D=0$ equal real, $D<0$ no real)',
      'AP: $a_n = a + (n-1)d$, $S_n = \\frac{n}{2}[2a + (n-1)d] = \\frac{n}{2}(a + l)$'
    ]
  },
  {
    id: 'math_geo_trig',
    subject: 'Mathematics',
    title: 'Coordinate Geometry, Trigonometry & Circles',
    items: [
      'Distance: $d = \\sqrt{(x_2-x_1)^2 + (y_2-y_1)^2}$ | Section Formula: $(\\frac{m_1x_2+m_2x_1}{m_1+m_2}, \\frac{m_1y_2+m_2y_1}{m_1+m_2})$',
      'Identities: $\\sin^2\\theta + \\cos^2\\theta = 1$, $1 + \\tan^2\\theta = \\sec^2\\theta$, $1 + \\cot^2\\theta = \\csc^2\\theta$',
      'Standard Angles: $\\sin 30^\\circ = \\frac{1}{2}, \\sin 45^\\circ = \\frac{1}{\\sqrt{2}}, \\sin 60^\\circ = \\frac{\\sqrt{3}}{2}$; $\\tan 30^\\circ = \\frac{1}{\\sqrt{3}}, \\tan 60^\\circ = \\sqrt{3}$',
      'Circles: Tangent $\\perp$ radius at point of contact; tangents from an external point are equal in length'
    ]
  },
  {
    id: 'math_mens_stat',
    subject: 'Mathematics',
    title: 'Mensuration, Statistics & Probability',
    items: [
      'Sector: $\\text{Area} = \\frac{\\theta}{360^\\circ}\\pi r^2$, $\\text{Arc length} = \\frac{\\theta}{360^\\circ}(2\\pi r)$',
      'Cylinder: $\\text{CSA}=2\\pi rh$, $\\text{TSA}=2\\pi r(r+h)$, $V=\\pi r^2 h$ | Cone: $\\text{CSA}=\\pi rl$, $V=\\frac{1}{3}\\pi r^2 h$, $l=\\sqrt{r^2+h^2}$',
      'Sphere: $\\text{SA}=4\\pi r^2$, $V=\\frac{4}{3}\\pi r^3$ | Hemisphere: $\\text{CSA}=2\\pi r^2$, $\\text{TSA}=3\\pi r^2$, $V=\\frac{2}{3}\\pi r^3$',
      'Statistics: $\\text{Mean} = a + \\frac{\\sum f_i d_i}{\\sum f_i}$, $\\text{Mode} = l + (\\frac{f_1-f_0}{2f_1-f_0-f_2})h$, $\\text{Median} = l + (\\frac{\\frac{n}{2}-cf}{f})h$',
      'Empirical Relation: $3\\text{ Median} = \\text{Mode} + 2\\text{ Mean}$ | Probability: $P(E) + P(\\overline{E}) = 1$'
    ]
  },
  {
    id: 'sci_phy',
    subject: 'Science',
    title: 'Physics — Light & Electricity Formulas',
    items: [
      'Mirror Formula: $\\frac{1}{f} = \\frac{1}{v} + \\frac{1}{u}$, $m = -\\frac{v}{u} = \\frac{h_i}{h_o}$ | Lens Formula: $\\frac{1}{f} = \\frac{1}{v} - \\frac{1}{u}$, $m = \\frac{v}{u}$',
      'Power of Lens: $P = \\frac{1}{f\\text{ (in m)}}$ (Dioptre, D) | Snell’s Law: $n = \\frac{\\sin i}{\\sin r} = \\frac{c}{v}$',
      'Electricity: $I = \\frac{Q}{t}$, $V = \\frac{W}{Q}$, $V = IR$, $R = \\rho\\frac{l}{A}$',
      'Resistors: Series $R_s = R_1 + R_2 + \\dots$ | Parallel $\\frac{1}{R_p} = \\frac{1}{R_1} + \\frac{1}{R_2} + \\dots$',
      'Power & Heat: $P = VI = I^2R = \\frac{V^2}{R}$, $H = I^2Rt$, $1\\text{ kWh} = 3.6 \\times 10^6\\text{ J}$'
    ]
  },
  {
    id: 'sci_chem_bio',
    subject: 'Science',
    title: 'Chemistry Equations & Biology Key Processes',
    items: [
      'Common Salts: Bleaching Powder ($\\text{CaOCl}_2$), Baking Soda ($\\text{NaHCO}_3$), Washing Soda ($\\text{Na}_2\\text{CO}_3 \\cdot 10\\text{H}_2\\text{O}$), POP ($\\text{CaSO}_4 \\cdot \\frac{1}{2}\\text{H}_2\\text{O}$)',
      'Reactivity Series: K > Na > Ca > Mg > Al > Zn > Fe > Pb > [H] > Cu > Hg > Ag > Au',
      'Carbon: Alkane ($C_nH_{2n+2}$), Alkene ($C_nH_{2n}$), Alkyne ($C_nH_{2n-2}$); Esterification & Saponification reactions',
      'Biology: Photosynthesis ($6\\text{CO}_2 + 6\\text{H}_2\\text{O} \\to \\text{C}_6\\text{H}_{12}\\text{O}_6 + 6\\text{O}_2$), Aerobic vs Anaerobic respiration, Reflex arc, Mendel’s Monohybrid (3:1) & Dihybrid (9:3:3:1) ratios'
    ]
  },
  {
    id: 'sst_key',
    subject: 'Social Science',
    title: 'History Dates, Map Items & Civics/Eco Key Facts',
    items: [
      'History Dates: 1815 Congress of Vienna | 1919 Rowlatt Act & Jallianwala Bagh | 1920 Non-Cooperation | 1930 Dandi March (Civil Disobedience) | 1942 Quit India',
      'Geography Maps: Major Dams (Bhakra Nangal, Hirakud, Sardar Sarovar, Tehri), Iron/Steel Plants, Major Ports & Airports (Ch 7 Lifelines is Map-Only)',
      'Civics: 3 Lists (Union, State, Concurrent), 73rd/74th Amendments (Local Govt), Criteria of a recognised National vs State Party',
      'Economics: Per Capita Income, HDI (Income + Education + Health), Formal vs Informal Credit (RBI supervision), Globalisation factors (Tech & Liberalisation)'
    ]
  },
  {
    id: 'eng_gram',
    subject: 'English',
    title: 'Grammar Rules & Writing Formats',
    items: [
      'Reported Speech: Present $\\to$ Past; "will" $\\to$ "would", "can" $\\to$ "could"; "today" $\\to$ "that day", "tomorrow" $\\to$ "the next day"',
      'Subject-Verb Concord: "Each/Every/Neither/Either" take singular verb; "A number of" takes plural, "The number of" takes singular',
      'Formal Letter: Sender Address $\\to$ Date $\\to$ Receiver Address $\\to$ Subject $\\to$ Salutation $\\to$ Body (3 paras) $\\to$ Complimentary Close',
      'Analytical Paragraph: 100–120 words, 1 single paragraph: Topic sentence $\\to$ Data comparison/trends $\\to$ Concluding overview'
    ]
  },
  {
    id: 'it_402',
    subject: 'IT',
    title: 'IT (402) Key Commands, Calc Functions & SQL',
    items: [
      'Writer: Styles & Formatting (F11), Fill Format Mode, Mail Merge, Table of Contents (based on Heading styles)',
      'Calc: Consolidate, Subtotals, Goal Seek, Solver, Scenarios, Macros (Tools $\\to$ Macros)',
      'DBMS/SQL: Primary Key (unique + NOT NULL), Foreign Key, SELECT ... FROM ... WHERE ... ORDER BY ...; INSERT, UPDATE, DELETE',
      'Workplace Safety (Unit 4): Ergonomics, Fire classes (A/B/C/D), First-aid & Evacuation procedures'
    ]
  }
];

function onFormulaSubjectChange() {
  const subj = (document.getElementById('formulaSubjectFilter') || {}).value || 'ALL';
  const chSel = document.getElementById('formulaChapterFilter');
  if (chSel) {
    chSel.innerHTML = '<option value="ALL">All Chapters (Mixed)</option>';
    DAILY_FORMULAS.forEach(sec => {
      if (subj === 'ALL' || sec.subject === subj) {
        const opt = document.createElement('option');
        opt.value = sec.id;
        opt.textContent = `[${sec.subject}] ${sec.title}`;
        chSel.appendChild(opt);
      }
    });
  }
  renderFormulas();
}

function renderFormulas() {
  const container = document.getElementById('formulasContainer');
  if (!container) return;
  const filter = (document.getElementById('formulaSubjectFilter') || {}).value || 'ALL';
  const chFilter = (document.getElementById('formulaChapterFilter') || {}).value || 'ALL';
  const todayKey = `formulas_${new Date().toISOString().slice(0, 10)}`;
  const doneMap = JSON.parse(localStorage.getItem(todayKey) || '{}');

  let html = '';
  DAILY_FORMULAS.forEach(sec => {
    if (filter !== 'ALL' && sec.subject !== filter) return;
    if (chFilter !== 'ALL' && sec.id !== chFilter) return;
    const isDone = !!doneMap[sec.id];
    html += `
      <div class="q-card ${isDone ? 'q-right' : ''}" style="margin-top:14px;">
        <div class="row-between">
          <strong>[${sec.subject}] ${sec.title}</strong>
          <label style="display:flex;align-items:center;gap:6px;margin:0;cursor:pointer;">
            <input type="checkbox" ${isDone ? 'checked' : ''} onchange="toggleFormulaDrill('${sec.id}')" style="width:auto;" />
            <span>Revised Today</span>
          </label>
        </div>
        <ul style="margin:10px 0 0;padding-left:20px;line-height:1.7;">
          ${sec.items.map(it => `<li>${it}</li>`).join('')}
        </ul>
      </div>`;
  });
  container.innerHTML = html;
  renderMath(container);
}

let currentDrillMcqs = [];

async function startFormulaMcqDrill() {
  const btn = document.getElementById('startDrillBtn');
  const box = document.getElementById('drillMcqContainer');
  btn.disabled = true;
  btn.textContent = 'Generating 5 MCQs...';
  const subj = (document.getElementById('formulaSubjectFilter') || {}).value || 'ALL';
  const chId = (document.getElementById('formulaChapterFilter') || {}).value || 'ALL';
  const chObj = DAILY_FORMULAS.find(f => f.id === chId);
  const chLabel = chObj ? chObj.title : 'ALL';

  try {
    const res = await fetch('/api/drill/mcqs', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ subject: subj, chapter: chLabel, count: 5 }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.detail || 'Failed');
    currentDrillMcqs = data.mcqs || [];
    let html = '';
    currentDrillMcqs.forEach(q => {
      const opts = (q.options || []).map((opt, idx) => {
        const letter = ['A', 'B', 'C', 'D'][idx] || opt.charAt(0);
        return `<label class="mcq-opt"><input type="radio" name="drill_${q.q_no}" value="${letter}" /> ${opt}</label>`;
      }).join('');
      html += `
        <div class="q-card" id="drillcard_${q.q_no}">
          <div class="q-head"><span>Q${q.q_no}</span><span>${q.subject || ''}</span></div>
          <div class="q-text">${q.question_text}</div>
          ${opts}
          <div id="drillfb_${q.q_no}" class="hidden" style="margin-top:8px;font-size:0.88rem;"></div>
        </div>`;
    });
    html += `<button class="btn btn-primary" onclick="checkFormulaMcqDrill()">Check Answers</button>`;
    box.innerHTML = html;
    renderMath(box);
  } catch (err) {
    showToast('Error: ' + err.message);
  } finally {
    btn.disabled = false;
    btn.textContent = 'Start 5-MCQ Daily Drill';
  }
}

function checkFormulaMcqDrill() {
  let score = 0;
  currentDrillMcqs.forEach(q => {
    const chosen = document.querySelector(`input[name="drill_${q.q_no}"]:checked`);
    const ans = chosen ? chosen.value.toUpperCase() : '';
    const right = (q.correct_option || '').toUpperCase();
    const ok = ans && ans === right;
    if (ok) score++;
    const card = document.getElementById(`drillcard_${q.q_no}`);
    const fb = document.getElementById(`drillfb_${q.q_no}`);
    if (card) card.className = `q-card ${ok ? 'q-right' : 'q-wrong'}`;
    if (fb) {
      fb.classList.remove('hidden');
      fb.innerHTML = `<strong>${ok ? 'Correct!' : `Incorrect (Correct: ${right})`}</strong> — ${q.explanation || ''}`;
    }
  });
  showToast(`Daily Formula Drill Score: ${score} / ${currentDrillMcqs.length}`);
}

function toggleFormulaDrill(id) {
  const todayKey = `formulas_${new Date().toISOString().slice(0, 10)}`;
  const doneMap = JSON.parse(localStorage.getItem(todayKey) || '{}');
  doneMap[id] = !doneMap[id];
  localStorage.setItem(todayKey, JSON.stringify(doneMap));
  renderFormulas();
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
      ${g.weekly_plan_recommendation ? `<p><strong>Weekly &amp; Daily Time Needed:</strong> ${g.weekly_plan_recommendation}</p>` : ''}
      <p><strong>Speed Insight:</strong> ${g.speed_insight}</p>
      <strong>Priority Actions:</strong>
      <ul>${(g.priority_actions || []).map(a => `<li>${a}</li>`).join('')}</ul>
      ${subjList ? `<strong>Subject-Wise Analysis &amp; Next Steps:</strong><ul>${subjList}</ul>` : ''}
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
    state.uploads.map(u => `<tr><td>${formatDate(u.uploaded_at)}</td><td>${u.subject}</td><td>${u.relative_path}</td><td>${u.remarks || '-'}</td></tr>`).join('') +
    '</table>';
}

function renderDateSheet() {
  const rows = state.profile.date_sheet || [];
  let html = '<table><tr><th>Date</th><th>Subject</th><th>Code</th><th>Timing</th><th>Max Marks</th><th>Gap</th></tr>';
  rows.forEach(r => {
    html += `<tr><td>${formatDate(r.date)}</td><td><strong>${r.subject}</strong></td><td>${r.code}</td><td>${r.time}</td><td>${r.max_marks}</td><td>${r.gap_note}</td></tr>`;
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

async function startDailyTargetFlow(subject, chapter) {
  const box = document.getElementById('targetGuidedFlow');
  box.classList.remove('hidden');
  box.innerHTML = `<p>Loading basics &amp; key pointers for <strong>${subject} — ${chapter}</strong>...</p>`;
  box.scrollIntoView({ behavior: 'smooth' });

  try {
    const res = await fetch('/api/chapters/briefing', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ subject, chapter }),
    });
    const b = await res.json();
    if (!res.ok) throw new Error(b.detail || 'Failed to load briefing');

    box.innerHTML = `
      <div class="row-between">
        <h3 style="margin:0;">Step 1: Basics &amp; Key Pointers — ${subject} (${chapter})</h3>
        <button class="btn btn-secondary btn-sm" onclick="document.getElementById('targetGuidedFlow').classList.add('hidden')">Close</button>
      </div>
      <p style="margin-top:10px;">${b.overview || ''}</p>
      <strong>Key Concepts &amp; Formulas:</strong>
      <ul>${(b.key_concepts || []).map(c => `<li>${c}</li>`).join('')}</ul>
      <strong>Board Exam Tips:</strong>
      <ul>${(b.exam_tips || []).map(t => `<li>${t}</li>`).join('')}</ul>
      <div class="row-gap">
        <button class="btn btn-primary btn-lg" onclick="launchTargetExam('${subject.replace(/'/g, "\\'")}', '${chapter.replace(/'/g, "\\'")}')">Step 2: Generate &amp; Start Practice Test →</button>
      </div>
    `;
    renderMath(box);
  } catch (err) {
    box.innerHTML = `<p style="color:#dc2626;">Error: ${err.message}</p>`;
  }
}

async function launchTargetExam(subject, chapter) {
  document.querySelector('.tab[data-tab="examTab"]').click();
  const subjSel = document.getElementById('subjectSelect');
  subjSel.value = subject;
  onSubjectChange();

  document.querySelectorAll('#chapterList input[type="checkbox"]').forEach(cb => {
    cb.checked = (cb.value === chapter);
  });
  document.getElementById('qMcq').value = 5;
  document.getElementById('qVsa').value = 2;
  document.getElementById('qSa').value = 2;
  document.getElementById('qCase').value = 1;
  document.getElementById('qLa').value = 1;
  recalcMarks();
  await generateExam();
}

let audioState = {
  paragraphs: [],
  idx: 0,
  playing: false,
  paused: false,
  rate: 1.0,
  voiceURI: '',
  open: false,
};

function renderPaceForecast() {
  const el = document.getElementById('paceForecastCard');
  if (!el) return;
  const cov = getCoverageSummary();
  const totalCh = cov.totalChapters || 1;
  const doneCh = cov.coveredChapters || 0;
  const pendingCh = Math.max(0, totalCh - doneCh);

  const now = new Date();
  const jan15 = new Date('2027-01-15T23:59:59');
  const daysLeft = Math.max(1, Math.ceil((jan15 - now) / 86400000));

  // Estimate current pace from first recorded exam (minimum 1 day elapsed)
  let firstMs = now.getTime();
  state.history.forEach(h => {
    const t = new Date(h.completed_at || now).getTime();
    if (!isNaN(t) && t < firstMs) firstMs = t;
  });
  const elapsedDays = Math.max(1, Math.ceil((now.getTime() - firstMs) / 86400000));
  const currentRatePerDay = doneCh / elapsedDays;
  const requiredRatePerDay = pendingCh / daysLeft;

  const pctDone = Math.round((doneCh / totalCh) * 100);
  const projectedPctAtJan31 = Math.min(100, Math.round(((doneCh + currentRatePerDay * daysLeft) / totalCh) * 100));
  const onTrack = projectedPctAtJan31 >= 95;

  // Daily hours needed assuming ~2.2 hrs per chapter (including 2x practice + formulas + old papers)
  const dailyHoursNeeded = Math.min(6.0, Math.max(3.0, (pendingCh * 2.2) / daysLeft)).toFixed(1);

  const boostMsg = onTrack
    ? `Awesome momentum! At your current pace (~${(currentRatePerDay * 7).toFixed(1)} chapters/week), you are projected to reach <strong>${projectedPctAtJan31}%</strong> by 15-Jan-27. Keep spending <strong>${dailyHoursNeeded} hrs/day</strong> to lock 2x revision!`
    : `Wake-up Push: At your current pace (${doneCh} chapters in ${elapsedDays} day${elapsedDays > 1 ? 's' : ''}), you would only reach <strong>${projectedPctAtJan31}%</strong> by 15-Jan-27! Spend <strong>${dailyHoursNeeded} hrs/day</strong> (${(requiredRatePerDay * 7).toFixed(1)} chapters/week) to hit <strong>100%</strong> with 2x practice. You can easily catch up starting today!`;

  const w = 520, h = 180, pad = 32;
  const x0 = pad, x1 = w - pad;
  const yBottom = h - pad, yTop = 20;
  const yNow = yBottom - ((pctDone / 100) * (yBottom - yTop));
  const yProj = yBottom - ((projectedPctAtJan31 / 100) * (yBottom - yTop));
  const y50 = yBottom - 0.5 * (yBottom - yTop);
  const y75 = yBottom - 0.75 * (yBottom - yTop);

  let subjBars = '';
  Object.entries(state.syllabus).forEach(([subj, meta]) => {
    const chTotal = (meta.chapters || []).length || 1;
    const chPend = (cov.pendingBySubject[subj] || []).length;
    const chDone = chTotal - chPend;
    const p = Math.round((chDone / chTotal) * 100);
    subjBars += `
      <div style="margin-top:8px;">
        <div class="row-between" style="font-size:0.82rem;"><span><strong>${subj}</strong></span><span>${chDone}/${chTotal} (${p}%)</span></div>
        <div class="bar-track"><div class="bar-fill" style="width:${p}%;background:${p >= 75 ? '#16a34a' : p >= 30 ? '#2563eb' : '#f59e0b'};"></div></div>
      </div>`;
  });

  el.innerHTML = `
    <div class="forecast-box ${onTrack ? 'ahead' : 'behind'}">
      <div class="row-between" style="margin-bottom:8px;">
        <h3 style="margin:0;">15-Jan-27 Syllabus Completion Forecast</h3>
        <span class="badge" style="background:${onTrack ? '#16a34a' : '#dc2626'};font-size:0.85rem;padding:4px 12px;">Recommended: ${dailyHoursNeeded} hrs / day</span>
      </div>
      <p style="margin:0 0 12px;font-size:0.92rem;">${boostMsg}</p>
      <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:16px;align-items:center;">
        <div>
          <svg viewBox="0 0 ${w} ${h}" style="width:100%;max-width:520px;background:#ffffff;border:1px solid #cbd5e1;border-radius:10px;box-shadow:0 2px 6px rgba(0,0,0,0.04);">
            <defs>
              <linearGradient id="targetGrad" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stop-color="#22c55e" stop-opacity="0.22"/>
                <stop offset="100%" stop-color="#22c55e" stop-opacity="0.02"/>
              </linearGradient>
              <linearGradient id="paceGrad" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stop-color="${onTrack ? '#2563eb' : '#ef4444'}" stop-opacity="0.25"/>
                <stop offset="100%" stop-color="${onTrack ? '#2563eb' : '#ef4444'}" stop-opacity="0.02"/>
              </linearGradient>
            </defs>
            <line x1="${x0}" y1="${y50}" x2="${x1}" y2="${y50}" stroke="#f1f5f9" stroke-width="1" />
            <line x1="${x0}" y1="${y75}" x2="${x1}" y2="${y75}" stroke="#f1f5f9" stroke-width="1" />
            <line x1="${x0}" y1="${yBottom}" x2="${x1}" y2="${yBottom}" stroke="#94a3b8" />
            <line x1="${x0}" y1="${yTop}" x2="${x0}" y2="${yBottom}" stroke="#94a3b8" />
            <polygon points="${x0},${yNow} ${x1},${yTop} ${x1},${yBottom} ${x0},${yBottom}" fill="url(#targetGrad)" />
            <polygon points="${x0},${yNow} ${x1},${yProj} ${x1},${yBottom} ${x0},${yBottom}" fill="url(#paceGrad)" />
            <line x1="${x0}" y1="${yNow}" x2="${x1}" y2="${yTop}" stroke="#16a34a" stroke-width="3" stroke-dasharray="7,4" />
            <line x1="${x0}" y1="${yNow}" x2="${x1}" y2="${yProj}" stroke="${onTrack ? '#2563eb' : '#dc2626'}" stroke-width="3.5" />
            <circle cx="${x0}" cy="${yNow}" r="5" fill="#0f172a" />
            <circle cx="${x1}" cy="${yTop}" r="5" fill="#16a34a" />
            <circle cx="${x1}" cy="${yProj}" r="5" fill="${onTrack ? '#2563eb' : '#dc2626'}" />
            <text x="${x0}" y="${h - 10}" font-size="11" font-weight="700" fill="#334155">Today (${pctDone}%)</text>
            <text x="${x1 - 78}" y="${h - 10}" font-size="11" font-weight="700" fill="#334155">15-Jan-27</text>
            <text x="${x1 - 105}" y="${yTop - 5}" font-size="11" font-weight="700" fill="#15803d">Required: 100%</text>
            <text x="${x1 - 135}" y="${Math.min(yBottom - 8, yProj + 16)}" font-size="11" font-weight="700" fill="${onTrack ? '#1d4ed8' : '#b91c1c'}">Current Pace: ${projectedPctAtJan31}%</text>
          </svg>
        </div>
        <div>${subjBars}</div>
      </div>
    </div>
  `;
}

async function openAudioSummary(subject, chapter) {
  stopAudioSummary();
  const player = document.getElementById('audioSummaryPlayer');
  player.classList.remove('hidden');
  audioState.open = true;
  let elapsed = 0;
  player.innerHTML = `
    <p><strong>Preparing Indian Female Teacher Audio Lesson:</strong> ${subject} — ${chapter}</p>
    <p id="audioGenTimer" class="hint">Generating script &amp; natural voice... 0s elapsed (usually ~15–25s first time, instant thereafter)</p>
    <div class="bar-track"><div id="audioGenBar" class="bar-fill" style="width:12%;"></div></div>
  `;
  player.scrollIntoView({ behavior: 'smooth' });

  const genTimer = setInterval(() => {
    elapsed++;
    const tEl = document.getElementById('audioGenTimer');
    const bEl = document.getElementById('audioGenBar');
    if (tEl) tEl.textContent = `Generating script & natural Indian female voice... ${elapsed}s elapsed`;
    if (bEl) bEl.style.width = `${Math.min(92, 12 + elapsed * 3)}%`;
  }, 1000);

  try {
    const res = await fetch('/api/chapters/audio-summary', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ subject, chapter }),
    });
    clearInterval(genTimer);
    const data = await res.json();
    if (!res.ok) throw new Error(data.detail || 'Failed to load summary');

    audioState.paragraphs = data.spoken_paragraphs || [];
    audioState.idx = 0;
    audioState.playing = false;
    audioState.paused = false;

    const pointersHtml = (data.key_pointers || []).map(p => `<li>${p}</li>`).join('');
    if (data.audio_url) {
      player.innerHTML = `
        <div class="row-between">
          <div>
            <strong>Spoken Chapter Summary (Indian Teacher — Prabhat): ${subject} — ${data.chapter || chapter}</strong>
            <div class="hint" style="margin:2px 0 0;">Drag the bar to skip anywhere • Press <strong>Spacebar</strong> to Pause / Resume</div>
          </div>
          <div class="row-gap" style="margin-top:0;align-items:center;">
            <label style="display:flex;align-items:center;gap:6px;margin:0;font-size:0.82rem;">
              Speed: <span id="audioSpeedLbl">1.0x</span>
              <input id="audioRateSlider" type="range" min="0.75" max="1.6" step="0.05" value="1.0" oninput="setNativeAudioRate(+this.value)" style="width:95px;" />
            </label>
            <button class="btn btn-secondary btn-sm" onclick="seekNativeAudio(-15)">◀ -15s</button>
            <button id="audioPlayPauseBtn" class="btn btn-primary btn-sm" onclick="toggleAudioPause()">Pause</button>
            <button class="btn btn-secondary btn-sm" onclick="seekNativeAudio(15)">+15s ▶</button>
            <button class="btn btn-secondary btn-sm" onclick="closeAudioSummary()">Close</button>
          </div>
        </div>
        <audio id="nativeAudioPlayer" controls autoplay src="${data.audio_url}" style="width:100%;margin-top:10px;"></audio>
        <details style="margin-top:10px;" open>
          <summary style="cursor:pointer;font-weight:700;">Important Pointers (${(data.key_pointers || []).length})</summary>
          <ul style="margin-top:6px;">${pointersHtml}</ul>
        </details>
        <details style="margin-top:8px;">
          <summary style="cursor:pointer;font-weight:700;">Read Full Spoken Script</summary>
          <div style="margin-top:6px;line-height:1.6;">${audioState.paragraphs.map((p, i) => `<p id="audiop_${i}">${p}</p>`).join('')}</div>
        </details>
      `;
      const aud = document.getElementById('nativeAudioPlayer');
      if (aud) {
        aud.onplay = () => { const b = document.getElementById('audioPlayPauseBtn'); if (b) b.textContent = 'Pause'; };
        aud.onpause = () => { const b = document.getElementById('audioPlayPauseBtn'); if (b) b.textContent = 'Play'; };
      }
      return;
    }

    const voices = (window.speechSynthesis && window.speechSynthesis.getVoices()) || [];
    const preferred = getIndianTeacherVoice();
    audioState.voiceURI = preferred ? preferred.voiceURI : '';
    const voiceOpts = voices
      .filter(v => (v.lang || '').startsWith('en'))
      .map(v => `<option value="${v.voiceURI}" ${v.voiceURI === audioState.voiceURI ? 'selected' : ''}>${v.name} (${v.lang})</option>`)
      .join('');

    player.innerHTML = `
      <div class="row-between">
        <div>
          <strong>Spoken Chapter Summary: ${subject} — ${data.chapter || chapter}</strong>
          <div class="hint" style="margin:2px 0 0;">Press <strong>Spacebar</strong> anytime to Pause / Resume</div>
        </div>
        <div class="row-gap" style="margin-top:0;align-items:center;">
          <select id="audioVoiceSelect" onchange="changeAudioVoice(this.value)" style="width:auto;max-width:210px;padding:5px 8px;">${voiceOpts || '<option>Default Voice</option>'}</select>
          <select id="audioRateSelect" onchange="changeAudioRate(+this.value)" style="width:auto;padding:5px 8px;">
            <option value="0.75">0.75x (Slow)</option>
            <option value="0.9">0.9x</option>
            <option value="1" selected>1.0x (Normal)</option>
            <option value="1.15">1.15x</option>
            <option value="1.25">1.25x (Fast)</option>
            <option value="1.5">1.5x</option>
          </select>
          <button class="btn btn-secondary btn-sm" onclick="jumpAudioSection(-1)">◀ Back</button>
          <button id="audioPlayPauseBtn" class="btn btn-primary btn-sm" onclick="toggleAudioPause()">Play</button>
          <button class="btn btn-secondary btn-sm" onclick="jumpAudioSection(1)">Forward ▶</button>
          <button class="btn btn-secondary btn-sm" onclick="restartAudioSummary()">Restart</button>
          <button class="btn btn-secondary btn-sm" onclick="closeAudioSummary()">Close</button>
        </div>
      </div>
      <div id="audioStatusLine" class="hint" style="margin-top:8px;font-weight:600;">Ready to play (${audioState.paragraphs.length} sections)</div>
      <div class="bar-track" style="margin-top:6px;"><div id="audioProgressBar" class="bar-fill" style="width:0%;"></div></div>
      <details style="margin-top:10px;" open>
        <summary style="cursor:pointer;font-weight:700;">Important Pointers (${(data.key_pointers || []).length})</summary>
        <ul style="margin-top:6px;">${pointersHtml}</ul>
      </details>
      <details style="margin-top:8px;">
        <summary style="cursor:pointer;font-weight:700;">Read Full Spoken Script</summary>
        <div style="margin-top:6px;line-height:1.6;">${audioState.paragraphs.map((p, i) => `<p id="audiop_${i}">${p}</p>`).join('')}</div>
      </details>
    `;
    toggleAudioPause();
  } catch (err) {
    clearInterval(genTimer);
    player.innerHTML = `<p style="color:#dc2626;">Error: ${err.message}</p>`;
  }
}

function setNativeAudioRate(r) {
  const aud = document.getElementById('nativeAudioPlayer');
  if (aud) aud.playbackRate = r;
  const lbl = document.getElementById('audioSpeedLbl');
  if (lbl) lbl.textContent = `${r.toFixed(2).replace(/\.00$/, '.0')}x`;
}

function seekNativeAudio(deltaSec) {
  const aud = document.getElementById('nativeAudioPlayer');
  if (aud) aud.currentTime = Math.max(0, Math.min(aud.duration || 9999, aud.currentTime + deltaSec));
}

function getIndianTeacherVoice() {
  if (!window.speechSynthesis) return null;
  const voices = window.speechSynthesis.getVoices() || [];
  if (audioState.voiceURI) {
    const chosen = voices.find(v => v.voiceURI === audioState.voiceURI);
    if (chosen) return chosen;
  }
  return (
    voices.find(v => /rishi|veena|lekha|isha|sangeeta/i.test(v.name) && /enhanced|premium|natural/i.test(v.name)) ||
    voices.find(v => /rishi|veena|lekha|isha|sangeeta/i.test(v.name)) ||
    voices.find(v => v.lang === 'en-IN') ||
    voices.find(v => (v.lang || '').startsWith('en-GB')) ||
    voices.find(v => (v.lang || '').startsWith('en')) ||
    null
  );
}

function changeAudioRate(newRate) {
  audioState.rate = newRate;
  if (audioState.playing && !audioState.paused && window.speechSynthesis) {
    window.speechSynthesis.cancel();
    speakNextParagraph();
  }
}

function changeAudioVoice(uri) {
  audioState.voiceURI = uri;
  if (audioState.playing && !audioState.paused && window.speechSynthesis) {
    window.speechSynthesis.cancel();
    speakNextParagraph();
  }
}

function jumpAudioSection(delta) {
  if (!audioState.paragraphs.length) return;
  audioState.idx = Math.max(0, Math.min(audioState.paragraphs.length - 1, audioState.idx + delta));
  if (window.speechSynthesis) window.speechSynthesis.cancel();
  audioState.playing = true;
  audioState.paused = false;
  const btn = document.getElementById('audioPlayPauseBtn');
  if (btn) btn.textContent = 'Pause';
  speakNextParagraph();
}

function speakNextParagraph() {
  if (!audioState.playing || audioState.paused) return;
  const total = audioState.paragraphs.length;
  const bar = document.getElementById('audioProgressBar');
  if (audioState.idx >= total) {
    audioState.playing = false;
    const btn = document.getElementById('audioPlayPauseBtn');
    const st = document.getElementById('audioStatusLine');
    if (btn) btn.textContent = 'Play';
    if (st) st.textContent = 'Finished summary!';
    if (bar) bar.style.width = '100%';
    return;
  }
  const st = document.getElementById('audioStatusLine');
  if (st) st.textContent = `Speaking section ${audioState.idx + 1} of ${total}...`;
  if (bar) bar.style.width = `${Math.round(((audioState.idx + 1) / total) * 100)}%`;

  const utt = new SpeechSynthesisUtterance(audioState.paragraphs[audioState.idx]);
  const voice = getIndianTeacherVoice();
  if (voice) utt.voice = voice;
  utt.lang = (voice && voice.lang) || 'en-IN';
  utt.pitch = 1.0;
  utt.rate = audioState.rate || 1.0;
  utt.onend = () => {
    if (audioState.playing && !audioState.paused) {
      audioState.idx++;
      setTimeout(speakNextParagraph, 350);
    }
  };
  window.speechSynthesis.speak(utt);
}

function startVoiceQuestion() {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SR) {
    showToast('Voice input is supported in Chrome / Safari. You can also type your question below.');
    return;
  }
  const btn = document.getElementById('micBtn');
  const rec = new SR();
  rec.lang = 'en-IN';
  rec.interimResults = false;
  btn.textContent = 'Listening... Speak now';
  btn.disabled = true;
  rec.onresult = (e) => {
    const transcript = (e.results[0] && e.results[0][0] && e.results[0][0].transcript) || '';
    document.getElementById('tutorQuestionInput').value = transcript;
    btn.textContent = 'Speak Question';
    btn.disabled = false;
    if (transcript.trim()) askTutor();
  };
  rec.onerror = (e) => {
    btn.textContent = 'Speak Question';
    btn.disabled = false;
    showToast('Mic error: ' + (e.error || 'Please allow microphone access'));
  };
  rec.onend = () => {
    btn.textContent = 'Speak Question';
    btn.disabled = false;
  };
  rec.start();
}

async function askTutor() {
  const q = (document.getElementById('tutorQuestionInput').value || '').trim();
  const subj = (document.getElementById('tutorSubject') || {}).value || 'General';
  if (!q) return showToast('Please speak or type a question first.');

  const btn = document.getElementById('askTutorBtn');
  const box = document.getElementById('tutorAnswerBox');
  btn.disabled = true;
  btn.textContent = 'Thinking...';
  try {
    const res = await fetch('/api/tutor/ask', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ question: q, subject: subj }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.detail || 'Failed');

    box.classList.remove('hidden');
    box.innerHTML = `
      <p><strong>Answer:</strong></p>
      <div class="q-text">${data.display_answer || ''}</div>
      ${data.quick_tip ? `<p style="margin-top:8px;"><strong>CBSE Tip:</strong> ${data.quick_tip}</p>` : ''}
    `;
    renderMath(box);

    if (window.speechSynthesis && data.spoken_answer) {
      window.speechSynthesis.cancel();
      const utt = new SpeechSynthesisUtterance(data.spoken_answer);
      const v = getIndianTeacherVoice();
      if (v) utt.voice = v;
      utt.lang = (v && v.lang) || 'en-IN';
      utt.rate = 0.95;
      window.speechSynthesis.speak(utt);
    }
  } catch (err) {
    showToast('Error: ' + err.message);
  } finally {
    btn.disabled = false;
    btn.textContent = 'Get Answer';
  }
}

function toggleAudioPause() {
  const aud = document.getElementById('nativeAudioPlayer');
  if (aud) {
    if (aud.paused) aud.play();
    else aud.pause();
    return;
  }
  if (!window.speechSynthesis || !audioState.paragraphs.length) return;
  const btn = document.getElementById('audioPlayPauseBtn');
  const st = document.getElementById('audioStatusLine');
  if (!audioState.playing) {
    window.speechSynthesis.cancel();
    audioState.playing = true;
    audioState.paused = false;
    if (btn) btn.textContent = 'Pause';
    speakNextParagraph();
  } else if (!audioState.paused) {
    window.speechSynthesis.pause();
    audioState.paused = true;
    if (btn) btn.textContent = 'Resume';
    if (st) st.textContent = `Paused at section ${audioState.idx + 1} of ${audioState.paragraphs.length} (Press Spacebar to resume)`;
  } else {
    window.speechSynthesis.resume();
    audioState.paused = false;
    if (btn) btn.textContent = 'Pause';
    if (st) st.textContent = `Speaking section ${audioState.idx + 1} of ${audioState.paragraphs.length}...`;
  }
}

function restartAudioSummary() {
  if (!window.speechSynthesis) return;
  window.speechSynthesis.cancel();
  audioState.idx = 0;
  audioState.playing = true;
  audioState.paused = false;
  const btn = document.getElementById('audioPlayPauseBtn');
  if (btn) btn.textContent = 'Pause';
  speakNextParagraph();
}

function stopAudioSummary() {
  const aud = document.getElementById('nativeAudioPlayer');
  if (aud) { aud.pause(); aud.currentTime = 0; }
  if (window.speechSynthesis) window.speechSynthesis.cancel();
  audioState.playing = false;
  audioState.paused = false;
}

function closeAudioSummary() {
  stopAudioSummary();
  audioState.open = false;
  const player = document.getElementById('audioSummaryPlayer');
  if (player) player.classList.add('hidden');
}

document.addEventListener('keydown', (e) => {
  if (e.code === 'Space' && audioState.open) {
    const tag = (document.activeElement && document.activeElement.tagName) || '';
    if (!['INPUT', 'TEXTAREA', 'SELECT', 'BUTTON'].includes(tag)) {
      e.preventDefault();
      toggleAudioPause();
    }
  }
});

bootstrap();
