const API_BASE = window.location.origin + '/api';
let currentUser = null;
let cachedAnalytics = null;
let cachedQuestions = [];
let cachedResults = [];
let cachedSessionLogs = [];
let cachedStudentData = null;

// ═══════════════════════════════════════
//  AUTH
// ═══════════════════════════════════════
async function handleLogin(e) {
    e.preventDefault();
    const username = document.getElementById('login-username').value.trim();
    const password = document.getElementById('login-password').value.trim();
    const errorEl = document.getElementById('login-error');
    const btn = document.getElementById('login-btn');
    btn.disabled = true;
    btn.querySelector('span').textContent = 'Signing in...';
    errorEl.textContent = '';
    try {
        const res = await fetch(`${API_BASE}/auth/login`, {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ username, password })
        });
        const data = await res.json();
        if (!res.ok || !data.success) throw new Error(data.error || 'Login failed.');
        currentUser = data.user;
        localStorage.setItem('dl_user', JSON.stringify(currentUser));
        showDashboard();
    } catch (err) { errorEl.textContent = err.message; }
    finally { btn.disabled = false; btn.querySelector('span').textContent = 'Sign In'; }
    return false;
}

function handleLogout() {
    currentUser = null;
    localStorage.removeItem('dl_user');
    document.getElementById('dashboard').classList.add('hidden');
    document.getElementById('login-screen').classList.remove('hidden');
    document.getElementById('login-username').value = '';
    document.getElementById('login-password').value = '';
    // Reset nav visibility
    document.querySelectorAll('.student-only').forEach(el => el.style.display = 'none');
    document.querySelectorAll('.instructor-only').forEach(el => el.style.display = 'flex');
}

function showDashboard() {
    document.getElementById('login-screen').classList.add('hidden');
    document.getElementById('dashboard').classList.remove('hidden');
    if (currentUser) {
        document.getElementById('user-name').textContent = currentUser.name;
        document.getElementById('user-role-label').textContent = currentUser.role === 'instructor' ? 'Instructor' : 'Student';
        const initials = currentUser.name.split(' ').map(n => n[0]).join('').slice(0, 2).toUpperCase();
        document.getElementById('user-avatar').textContent = initials;
    }
    applyRoleUI();
    refreshData();
}

function applyRoleUI() {
    const isStudent = currentUser && currentUser.role === 'student';
    // Show/hide nav items based on role
    document.querySelectorAll('.instructor-only').forEach(el => el.style.display = isStudent ? 'none' : 'flex');
    document.querySelectorAll('.student-only').forEach(el => el.style.display = isStudent ? 'flex' : 'none');
    // Navigate to correct default section
    if (isStudent) {
        switchSection('my-progress');
    } else {
        switchSection('overview');
    }
}

// ═══════════════════════════════════════
//  NAV
// ═══════════════════════════════════════
function switchSection(sectionName) {
    document.querySelectorAll('.content-section').forEach(s => s.classList.add('hidden'));
    const target = document.getElementById(`section-${sectionName}`);
    if (target) target.classList.remove('hidden');
    document.querySelectorAll('.nav-item').forEach(n => n.classList.remove('active'));
    const navItem = document.querySelector(`.nav-item[data-section="${sectionName}"]`);
    if (navItem) navItem.classList.add('active');
    const titles = { overview:'Overview', students:'Student Performance', questions:'Question Bank', sessions:'Session Logs', results:'Quiz Results', 'my-progress':'My Progress', 'my-results':'My Results' };
    document.getElementById('section-title').textContent = titles[sectionName] || 'Dashboard';
    document.getElementById('sidebar').classList.remove('open');
}

function toggleSidebar() { document.getElementById('sidebar').classList.toggle('open'); }

// ═══════════════════════════════════════
//  DATA
// ═══════════════════════════════════════
function getHeaders() {
    return { 'Content-Type':'application/json', 'X-User-Role': currentUser?.role||'', 'X-User-Id': currentUser?.id||'' };
}

async function refreshData() {
    try {
        const isStudent = currentUser && currentUser.role === 'student';
        if (isStudent) {
            const studentId = currentUser.id || currentUser.username;
            const [studentData, myResults] = await Promise.all([
                fetch(`${API_BASE}/analytics/student/${studentId}`, { headers: getHeaders() }).then(r => r.json()),
                fetch(`${API_BASE}/results?studentId=${studentId}`, { headers: getHeaders() }).then(r => r.json())
            ]);
            cachedStudentData = studentData;
            cachedResults = myResults;
            renderStudentProgress();
            renderMyResults();
        } else {
            const [analytics, questions, results, logs] = await Promise.all([
                fetch(`${API_BASE}/analytics/summary`, { headers: getHeaders() }).then(r => r.json()),
                fetch(`${API_BASE}/questions`, { headers: getHeaders() }).then(r => r.json()),
                fetch(`${API_BASE}/results`, { headers: getHeaders() }).then(r => r.json()),
                fetch(`${API_BASE}/session-logs`, { headers: getHeaders() }).then(r => r.json())
            ]);
            cachedAnalytics = analytics; cachedQuestions = questions; cachedResults = results; cachedSessionLogs = logs;
            
            // Wrap renders in try-catch so one failure doesn't break everything
            try { renderOverview(); } catch (e) { console.error('Error rendering Overview:', e); }
            try { renderStudents(); } catch (e) { console.error('Error rendering Students:', e); }
            try { renderQuestions(); } catch (e) { console.error('Error rendering Questions:', e); }
            try { renderSessionLogs(); } catch (e) { console.error('Error rendering Session Logs:', e); }
            try { renderAllResults(); } catch (e) { console.error('Error rendering All Results:', e); }
        }
        showToast('Dashboard data refreshed');
    } catch (err) { console.error(err); showToast('Failed to fetch data.', true); }
}

// ═══════════════════════════════════════
//  STUDENT PORTAL RENDER
// ═══════════════════════════════════════
function renderStudentProgress() {
    if (!cachedStudentData) return;
    const d = cachedStudentData;
    const el = id => document.getElementById(id);
    el('sp-sessions').textContent = d.totalSessions || 0;
    el('sp-accuracy').textContent = (d.avgAccuracy || 0) + '%';
    el('sp-best').textContent = d.bestScore || 0;
    el('sp-difficulty').textContent = d.highestDifficulty || 'Easy';
    el('sp-total-score').textContent = d.totalScore || 0;
    el('sp-total-qs').textContent = d.totalQuestions || 0;
    el('sp-avg-time').textContent = (d.avgResponseTime || 0) + 's';
    // Learning status
    const acc = parseFloat(d.avgAccuracy) || 0;
    let status = 'Getting Started 🌱';
    if (d.totalSessions >= 5 && acc >= 80) status = 'Expert Designer ⭐';
    else if (d.totalSessions >= 3 && acc >= 60) status = 'Progressing Well 📈';
    else if (d.totalSessions >= 1) status = 'Active Learner 📚';
    el('sp-status').textContent = status;
    // Welcome name
    const welcome = document.getElementById('student-welcome');
    if (welcome && d.student) welcome.querySelector('h2').textContent = `Welcome back, ${d.student.name}! 👋`;
    // Charts
    renderStudentProgressionChart(d.difficultyProgression || []);
    renderStudentCategoryChart(d.categoryPerformance || {});
}

function renderStudentProgressionChart(progression) {
    const canvas = document.getElementById('chart-sp-progression');
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!progression.length) {
        clearCanvas(ctx, canvas, 'Complete quizzes in the AR app to see your score progression');
        return;
    }
    const labels = progression.map(p => `S${p.session}`);
    const values = progression.map(p => p.score);
    const colors = progression.map(p => p.difficulty === 'Hard' ? '#EF4444' : p.difficulty === 'Medium' ? '#F59E0B' : '#10B981');
    drawBarChart(ctx, canvas, { labels, values, colors });
}

function renderStudentCategoryChart(cats) {
    const canvas = document.getElementById('chart-sp-categories');
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    const labels = Object.keys(cats);
    const values = Object.values(cats);
    if (!labels.length) { clearCanvas(ctx, canvas, 'No category data yet'); return; }
    const colors = ['#8B5CF6','#EF4444','#F59E0B','#06B6D4','#10B981','#3B82F6'];
    drawBarChart(ctx, canvas, { labels, values, colors });
}

function renderMyResults() {
    const tbody = document.getElementById('my-results-body');
    if (!tbody) return;
    if (!cachedResults || !cachedResults.length) {
        tbody.innerHTML = '<tr><td colspan="9" class="empty-state">No quiz results yet. Complete quizzes in the AR app to see your history here.</td></tr>';
        return;
    }
    tbody.innerHTML = cachedResults.map((r, i) => `<tr>
        <td>#${cachedResults.length - i}</td>
        <td>${r.score}</td><td>${r.totalQuestions}</td>
        <td>${parseFloat(r.accuracy).toFixed(1)}%</td>
        <td>${parseFloat(r.averageResponseTime).toFixed(1)}s</td>
        <td>${parseFloat(r.sessionDuration).toFixed(0)}s</td>
        <td><span class="badge badge-${r.difficultyReached?.toLowerCase()}">${r.difficultyReached}</span></td>
        <td><span class="badge badge-ar">${r.sessionType || 'AR'}</span></td>
        <td>${formatDate(r.receivedAt || r.timestamp)}</td>
    </tr>`).join('');
}

// ═══════════════════════════════════════
//  INSTRUCTOR RENDERS
// ═══════════════════════════════════════
function renderOverview() {
    if (!cachedAnalytics) return;
    const o = cachedAnalytics.overview;
    document.getElementById('stat-students').textContent = o.totalStudents || 0;
    document.getElementById('stat-sessions').textContent = o.totalSessions || 0;
    document.getElementById('stat-accuracy').textContent = (o.avgAccuracy || 0) + '%';
    document.getElementById('stat-questions').textContent = o.totalQuestions || 0;
    renderResultsTable('results-body-overview', cachedResults.slice(0, 10));
    renderDifficultyChart();
    renderCategoryChart();
}

function renderResultsTable(tbodyId, results) {
    const tbody = document.getElementById(tbodyId);
    if (!results || !results.length) {
        tbody.innerHTML = '<tr><td colspan="7" class="empty-state">No results yet.</td></tr>';
        return;
    }
    tbody.innerHTML = results.map(r => `<tr>
        <td><strong>${escapeHtml(r.studentName || r.studentId)}</strong><br><small style="color:var(--text-muted)">${r.studentId}</small></td>
        <td>${r.score}/${r.totalQuestions}</td>
        <td>${parseFloat(r.accuracy).toFixed(1)}%</td>
        <td>${parseFloat(r.averageResponseTime).toFixed(1)}s</td>
        <td><span class="badge badge-${r.difficultyReached?.toLowerCase()}">${r.difficultyReached}</span></td>
        <td><span class="badge badge-ar">${r.sessionType || 'AR'}</span></td>
        <td>${formatDate(r.receivedAt || r.timestamp)}</td>
    </tr>`).join('');
}

function renderStudents() {
    if (!cachedAnalytics) return;
    const students = cachedAnalytics.studentBreakdown || [];
    const tbody = document.getElementById('students-body');
    if (!students.length) { tbody.innerHTML = '<tr><td colspan="7" class="empty-state">No student data available yet.</td></tr>'; return; }
    tbody.innerHTML = students.map(s => `<tr class="clickable-row">
        <td onclick="showStudentDetail('${s.studentId}')"><strong>${escapeHtml(s.studentId)}</strong></td>
        <td onclick="showStudentDetail('${s.studentId}')">${escapeHtml(s.studentName)}</td>
        <td onclick="showStudentDetail('${s.studentId}')">${s.sessions}</td>
        <td onclick="showStudentDetail('${s.studentId}')">${s.bestScore}</td>
        <td onclick="showStudentDetail('${s.studentId}')">${s.avgAccuracy}%</td>
        <td onclick="showStudentDetail('${s.studentId}')"><span class="badge badge-${s.highestDifficulty?.toLowerCase()}">${s.highestDifficulty}</span></td>
        <td onclick="showStudentDetail('${s.studentId}')">${formatDate(s.lastSession)}</td>
        <td>
            <button class="btn btn-danger btn-sm" onclick="deleteStudent('${s.studentId}')">Delete</button>
        </td>
    </tr>`).join('');
}

function openStudentModal() {
    document.getElementById('student-modal').classList.remove('hidden');
    document.getElementById('student-form').reset();
}

function closeStudentModal() {
    document.getElementById('student-modal').classList.add('hidden');
}

async function handleStudentSubmit(e) {
    e.preventDefault();
    const payload = {
        username: document.getElementById('s-username').value.trim(),
        name: document.getElementById('s-name').value.trim(),
        password: document.getElementById('s-password').value.trim(),
        role: 'student'
    };
    try {
        const res = await fetch(`${API_BASE}/auth/register`, {
            method: 'POST', headers: getHeaders(), body: JSON.stringify(payload)
        });
        if (!res.ok) throw new Error((await res.json()).error || 'Registration failed.');
        closeStudentModal();
        showToast('Student registered successfully');
        await refreshData();
    } catch (err) { showToast(err.message, true); }
    return false;
}

async function deleteStudent(id) {
    if (!confirm(`Are you sure you want to delete student ${id}? This will also delete their quiz results.`)) return;
    try {
        const res = await fetch(`${API_BASE}/auth/users/${id}`, { method: 'DELETE', headers: getHeaders() });
        if (!res.ok) throw new Error((await res.json()).error || 'Failed to delete student.');
        showToast('Student deleted');
        await refreshData();
    } catch (err) { showToast(err.message, true); }
}

function showStudentDetail(studentId) {
    const student = cachedAnalytics?.studentBreakdown?.find(s => s.studentId === studentId);
    if (!student) return;
    document.getElementById('student-detail').classList.remove('hidden');
    document.getElementById('detail-student-name').textContent = `${student.studentName} (${student.studentId})`;
    document.getElementById('detail-stats').innerHTML = `
        <div class="detail-stat"><div class="value">${student.sessions}</div><div class="label">Sessions</div></div>
        <div class="detail-stat"><div class="value">${student.bestScore}</div><div class="label">Best Score</div></div>
        <div class="detail-stat"><div class="value">${student.avgAccuracy}%</div><div class="label">Avg Accuracy</div></div>
        <div class="detail-stat"><div class="value">${student.highestDifficulty}</div><div class="label">Highest Level</div></div>
        <div class="detail-stat"><div class="value">${student.totalScore}</div><div class="label">Total Score</div></div>
        <div class="detail-stat"><div class="value">${student.totalQuestions}</div><div class="label">Total Qs</div></div>`;
    renderStudentHistoryChart(cachedResults.filter(r => r.studentId === studentId));
}

function closeStudentDetail() { document.getElementById('student-detail').classList.add('hidden'); }

function renderQuestions(questions) {
    const data = questions || cachedQuestions;
    const tbody = document.getElementById('questions-body');
    if (!data || !data.length) { tbody.innerHTML = '<tr><td colspan="6" class="empty-state">No questions found.</td></tr>'; return; }
    tbody.innerHTML = data.map(q => `<tr>
        <td><small style="color:var(--text-muted)">${q.id}</small></td>
        <td style="max-width:300px">${escapeHtml(q.questionText)}</td>
        <td>${q.category}</td>
        <td><span class="badge badge-${q.difficulty?.toLowerCase()}">${q.difficulty}</span></td>
        <td>${q.options?.length || 0}</td>
        <td><div class="table-actions">
            <button class="btn btn-outline btn-sm" onclick="editQuestion('${q.id}')">Edit</button>
            <button class="btn btn-danger btn-sm" onclick="deleteQuestion('${q.id}')">Delete</button>
        </div></td>
    </tr>`).join('');
}

function filterQuestions() {
    const cat = document.getElementById('filter-category').value;
    const diff = document.getElementById('filter-difficulty').value;
    let filtered = cachedQuestions;
    if (cat) filtered = filtered.filter(q => q.category === cat);
    if (diff) filtered = filtered.filter(q => q.difficulty === diff);
    renderQuestions(filtered);
}

function openQuestionModal(editData) {
    document.getElementById('question-modal').classList.remove('hidden');
    document.getElementById('question-form').reset();
    document.getElementById('q-edit-id').value = '';
    document.getElementById('modal-title').textContent = 'Add New Question';
    document.getElementById('q-submit-btn').textContent = 'Add Question';
    if (editData) {
        document.getElementById('modal-title').textContent = 'Edit Question';
        document.getElementById('q-submit-btn').textContent = 'Save Changes';
        document.getElementById('q-edit-id').value = editData.id;
        document.getElementById('q-text').value = editData.questionText;
        document.getElementById('q-category').value = editData.category;
        document.getElementById('q-difficulty').value = editData.difficulty;
        document.getElementById('q-opt0').value = editData.options[0] || '';
        document.getElementById('q-opt1').value = editData.options[1] || '';
        document.getElementById('q-opt2').value = editData.options[2] || '';
        document.getElementById('q-opt3').value = editData.options[3] || '';
        document.getElementById('q-correct').value = editData.correctAnswerIndex;
        document.getElementById('q-feedback').value = editData.feedback || '';
    }
}
function closeQuestionModal() { document.getElementById('question-modal').classList.add('hidden'); }

async function handleQuestionSubmit(e) {
    e.preventDefault();
    const editId = document.getElementById('q-edit-id').value;
    const payload = {
        questionText: document.getElementById('q-text').value.trim(),
        category: document.getElementById('q-category').value,
        difficulty: document.getElementById('q-difficulty').value,
        options: [document.getElementById('q-opt0').value.trim(), document.getElementById('q-opt1').value.trim(), document.getElementById('q-opt2').value.trim(), document.getElementById('q-opt3').value.trim()],
        correctAnswerIndex: parseInt(document.getElementById('q-correct').value),
        feedback: document.getElementById('q-feedback').value.trim()
    };
    try {
        const res = await fetch(editId ? `${API_BASE}/questions/${editId}` : `${API_BASE}/questions`, {
            method: editId ? 'PUT' : 'POST', headers: getHeaders(), body: JSON.stringify(payload)
        });
        if (!res.ok) throw new Error((await res.json()).error || 'Failed.');
        closeQuestionModal();
        showToast(editId ? 'Question updated' : 'Question added');
        await refreshData();
    } catch (err) { showToast(err.message, true); }
    return false;
}

function editQuestion(id) { const q = cachedQuestions.find(q => q.id === id); if (q) openQuestionModal(q); }

async function deleteQuestion(id) {
    if (!confirm('Delete this question?')) return;
    try {
        const res = await fetch(`${API_BASE}/questions/${id}`, { method:'DELETE', headers: getHeaders() });
        if (!res.ok) throw new Error('Failed.');
        showToast('Question deleted'); await refreshData();
    } catch (err) { showToast(err.message, true); }
}

function renderSessionLogs() {
    const tbody = document.getElementById('sessions-body');
    if (!cachedSessionLogs || !cachedSessionLogs.length) {
        tbody.innerHTML = '<tr><td colspan="4" class="empty-state">No session logs yet.</td></tr>'; return;
    }
    tbody.innerHTML = cachedSessionLogs.map(log => `<tr>
        <td><small style="color:var(--text-muted)">${log.id}</small></td>
        <td><strong>${escapeHtml(log.studentId)}</strong></td>
        <td>${formatDate(log.receivedAt || log.timestamp)}</td>
        <td><button class="btn btn-outline btn-sm" onclick="viewSessionLog('${log.id}')">View</button></td>
    </tr>`).join('');
}

function viewSessionLog(logId) {
    const log = cachedSessionLogs.find(l => l.id === logId);
    if (!log) return;
    document.getElementById('session-detail').classList.remove('hidden');
    let content = '';
    try {
        const parsed = JSON.parse(log.sessionLog);
        if (parsed.logs && Array.isArray(parsed.logs)) {
            content = parsed.logs.map(l => `[${l.timestamp?.toFixed(1)||'?'}s] [${l.module||'?'}] ${l.actionType}: ${l.details}`).join('\n');
        } else content = JSON.stringify(parsed, null, 2);
    } catch { content = log.sessionLog || 'No data'; }
    document.getElementById('session-detail-content').textContent = content;
}

function renderAllResults() {
    const tbody = document.getElementById('all-results-body');
    if (!cachedResults || !cachedResults.length) {
        tbody.innerHTML = '<tr><td colspan="9" class="empty-state">No results yet.</td></tr>'; return;
    }
    tbody.innerHTML = cachedResults.map(r => `<tr>
        <td><strong>${escapeHtml(r.studentName || r.studentId)}</strong></td>
        <td>${r.score}</td><td>${r.totalQuestions}</td>
        <td>${parseFloat(r.accuracy).toFixed(1)}%</td>
        <td>${parseFloat(r.averageResponseTime).toFixed(1)}s</td>
        <td>${parseFloat(r.sessionDuration).toFixed(0)}s</td>
        <td><span class="badge badge-${r.difficultyReached?.toLowerCase()}">${r.difficultyReached}</span></td>
        <td><span class="badge badge-ar">${r.sessionType || 'AR'}</span></td>
        <td>${formatDate(r.receivedAt || r.timestamp)}</td>
    </tr>`).join('');
}

// ═══════════════════════════════════════
//  CHARTS
// ═══════════════════════════════════════
function renderDifficultyChart() {
    const canvas = document.getElementById('chart-difficulty');
    if (!canvas || !cachedAnalytics) return;
    const dist = cachedAnalytics.difficultyDistribution || { Easy:0, Medium:0, Hard:0 };
    drawBarChart(canvas.getContext('2d'), canvas, { labels:['Easy','Medium','Hard'], values:[dist.Easy,dist.Medium,dist.Hard], colors:['#10B981','#F59E0B','#EF4444'] });
}

function renderCategoryChart() {
    const canvas = document.getElementById('chart-categories');
    if (!canvas || !cachedAnalytics) return;
    const cats = cachedAnalytics.questionsByCategory || {};
    drawBarChart(canvas.getContext('2d'), canvas, { labels:Object.keys(cats), values:Object.values(cats), colors:['#8B5CF6','#EF4444','#F59E0B','#06B6D4','#10B981','#3B82F6'] });
}

function renderStudentHistoryChart(results) {
    const canvas = document.getElementById('chart-student-history');
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!results || !results.length) { clearCanvas(ctx, canvas, 'No session data'); return; }
    const sorted = [...results].reverse();
    drawBarChart(ctx, canvas, { labels:sorted.map((_,i) => `S${i+1}`), values:sorted.map(r=>r.score), colors:sorted.map(r=>r.difficultyReached==='Hard'?'#EF4444':r.difficultyReached==='Medium'?'#F59E0B':'#10B981') });
}

function clearCanvas(ctx, canvas, msg) {
    const dpr = window.devicePixelRatio || 1;
    const rect = canvas.getBoundingClientRect();
    canvas.width = rect.width * dpr; canvas.height = rect.height * dpr;
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, rect.width, rect.height);
    ctx.fillStyle = '#606070'; ctx.font = '14px Inter'; ctx.textAlign = 'center';
    ctx.fillText(msg, rect.width/2, rect.height/2);
}

function drawBarChart(ctx, canvas, { labels, values, colors }) {
    const dpr = window.devicePixelRatio || 1;
    const rect = canvas.getBoundingClientRect();
    canvas.width = rect.width * dpr; canvas.height = rect.height * dpr;
    ctx.scale(dpr, dpr);
    const w = rect.width, h = rect.height;
    const pad = { top:20, right:20, bottom:40, left:45 };
    ctx.clearRect(0, 0, w, h);
    const chartW = w-pad.left-pad.right, chartH = h-pad.top-pad.bottom;
    const maxVal = Math.max(...values, 1);
    const barWidth = Math.min(chartW/labels.length*0.6, 50);
    const barGap = (chartW - barWidth*labels.length) / (labels.length+1);
    ctx.strokeStyle = 'rgba(255,255,255,0.05)'; ctx.lineWidth = 1;
    for (let i=0; i<=4; i++) {
        const y = pad.top + (chartH/4)*i;
        ctx.beginPath(); ctx.moveTo(pad.left, y); ctx.lineTo(w-pad.right, y); ctx.stroke();
        ctx.fillStyle='#606070'; ctx.font='11px Inter'; ctx.textAlign='right';
        ctx.fillText(Math.round(maxVal-(maxVal/4)*i), pad.left-8, y+4);
    }
    labels.forEach((label, i) => {
        const x = pad.left + barGap + i*(barWidth+barGap);
        const barH = (values[i]/maxVal)*chartH;
        if (barH <= 0 || barWidth <= 0) return; // Skip zero or negative bars
        
        const y = pad.top + chartH - barH;
        const r = Math.max(0, Math.min(barWidth/2, 6)); // Ensure radius is non-negative
        ctx.fillStyle = colors[i%colors.length];
        ctx.beginPath(); ctx.moveTo(x, y+r);
        ctx.arcTo(x, y, x+r, y, r); ctx.arcTo(x+barWidth, y, x+barWidth, y+r, r);
        ctx.lineTo(x+barWidth, pad.top+chartH); ctx.lineTo(x, pad.top+chartH);
        ctx.closePath(); ctx.fill();
        ctx.fillStyle='#f0f0f5'; ctx.font='bold 12px Inter'; ctx.textAlign='center';
        ctx.fillText(values[i], x+barWidth/2, y-6);
        ctx.fillStyle='#a0a0b0'; ctx.font='11px Inter';
        ctx.fillText(label, x+barWidth/2, h-pad.bottom+20);
    });
}

// ═══════════════════════════════════════
//  CSV EXPORT
// ═══════════════════════════════════════
function exportCSV() {
    if (!cachedResults || !cachedResults.length) { showToast('No results to export', true); return; }
    const headers = ['Student ID','Student Name','Score','Total Questions','Accuracy (%)','Avg Response Time (s)','Session Duration (s)','Difficulty Reached','Session Type','Timestamp'];
    const rows = cachedResults.map(r => [r.studentId, r.studentName, r.score, r.totalQuestions, parseFloat(r.accuracy).toFixed(1), parseFloat(r.averageResponseTime).toFixed(1), parseFloat(r.sessionDuration).toFixed(0), r.difficultyReached, r.sessionType||'AR', r.receivedAt||r.timestamp]);
    let csv = headers.join(',') + '\n';
    rows.forEach(row => { csv += row.map(v => `"${v}"`).join(',') + '\n'; });
    const blob = new Blob([csv], { type:'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a'); a.href = url;
    a.download = `DesignLens_Results_${new Date().toISOString().slice(0,10)}.csv`;
    a.click(); URL.revokeObjectURL(url);
    showToast('CSV exported');
}

// ═══════════════════════════════════════
//  UTILITIES
// ═══════════════════════════════════════
function showToast(message, isError = false) {
    const toast = document.getElementById('toast');
    toast.textContent = message;
    toast.className = `toast ${isError ? 'error' : ''}`;
    toast.classList.remove('hidden');
    setTimeout(() => toast.classList.add('hidden'), 3000);
}

function formatDate(dateStr) {
    if (!dateStr) return '—';
    try { return new Date(dateStr).toLocaleDateString('en-US', { month:'short', day:'numeric', year:'numeric', hour:'2-digit', minute:'2-digit' }); }
    catch { return dateStr; }
}

function escapeHtml(str) {
    if (!str) return '';
    const div = document.createElement('div'); div.textContent = str; return div.innerHTML;
}

// ═══════════════════════════════════════
//  INIT
// ═══════════════════════════════════════
document.addEventListener('DOMContentLoaded', () => {
    const saved = localStorage.getItem('dl_user');
    if (saved) {
        try {
            currentUser = JSON.parse(saved);
            if (currentUser) { showDashboard(); return; }
        } catch {}
    }
    document.getElementById('login-screen').classList.remove('hidden');
});
