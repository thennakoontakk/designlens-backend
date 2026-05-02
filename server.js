/**
 * DesignLens AR — Assessment & Analytics Server
 * ================================================
 * REST API backend for the Immersive VR Design Challenge Quiz.
 * Manages user authentication, question bank, quiz results,
 * session logs, and analytics for the Instructor Dashboard.
 * 
 * Architecture: Express.js + JSON file-based persistence
 */

const express = require('express');
const cors = require('cors');
const fs = require('fs');
const path = require('path');
const { v4: uuidv4 } = require('uuid');

const app = express();
const PORT = process.env.PORT || 3000;
const DB_PATH = path.join(__dirname, 'data', 'db.json');

// ═══════════════════════════════════════
//  MIDDLEWARE
// ═══════════════════════════════════════
app.use(cors());
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true }));

// Serve the Instructor Dashboard
app.use(express.static(path.join(__dirname, 'public')));

// ═══════════════════════════════════════
//  DATABASE HELPERS
// ═══════════════════════════════════════
function readDB() {
    try {
        const raw = fs.readFileSync(DB_PATH, 'utf-8');
        return JSON.parse(raw);
    } catch (err) {
        console.error('Error reading database:', err.message);
        return { users: [], questions: [], results: [], sessionLogs: [] };
    }
}

function writeDB(data) {
    try {
        fs.writeFileSync(DB_PATH, JSON.stringify(data, null, 2), 'utf-8');
    } catch (err) {
        console.error('Error writing database:', err.message);
    }
}

// Simple auth middleware for instructor-only routes
function requireInstructor(req, res, next) {
    const authHeader = req.headers['x-user-role'];
    if (authHeader !== 'instructor') {
        return res.status(403).json({ error: 'Instructor access required.' });
    }
    next();
}

// ═══════════════════════════════════════
//  AUTH ENDPOINTS
// ═══════════════════════════════════════

// POST /api/auth/login
app.post('/api/auth/login', (req, res) => {
    const { username, password } = req.body;
    if (!username || !password) {
        return res.status(400).json({ error: 'Username and password are required.' });
    }

    const db = readDB();
    const user = db.users.find(u => u.username === username && u.password === password);

    if (!user) {
        return res.status(401).json({ error: 'Invalid credentials.' });
    }

    res.json({
        success: true,
        user: {
            id: user.id,
            username: user.username,
            name: user.name,
            role: user.role
        }
    });
});

// POST /api/auth/register
app.post('/api/auth/register', (req, res) => {
    const { username, password, name, role } = req.body;
    if (!username || !password || !name) {
        return res.status(400).json({ error: 'Username, password, and name are required.' });
    }

    const db = readDB();
    const exists = db.users.find(u => u.username === username);
    if (exists) {
        return res.status(409).json({ error: 'Username already exists.' });
    }

    const newUser = {
        id: role === 'student' ? username : `instructor_${uuidv4().slice(0, 6)}`,
        username,
        password,
        name,
        role: role || 'student',
        createdAt: new Date().toISOString()
    };

    db.users.push(newUser);
    writeDB(db);

    res.status(201).json({
        success: true,
        user: { id: newUser.id, username: newUser.username, name: newUser.name, role: newUser.role }
    });
});

// GET /api/auth/users — list all students (instructor only)
app.get('/api/auth/users', requireInstructor, (req, res) => {
    const db = readDB();
    const students = db.users
        .filter(u => u.role === 'student')
        .map(u => ({ id: u.id, username: u.username, name: u.name, role: u.role, createdAt: u.createdAt }));
    res.json(students);
});

// DELETE /api/auth/users/:id — delete a student (instructor only)
app.delete('/api/auth/users/:id', requireInstructor, (req, res) => {
    const db = readDB();
    const index = db.users.findIndex(u => u.id === req.params.id && u.role === 'student');

    if (index === -1) {
        return res.status(404).json({ error: 'Student not found.' });
    }

    // Also remove their results and logs if needed (optional, but cleaner)
    db.results = db.results.filter(r => r.studentId !== req.params.id);
    db.sessionLogs = db.sessionLogs.filter(l => l.studentId !== req.params.id);

    db.users.splice(index, 1);
    writeDB(db);
    res.json({ success: true, message: 'Student deleted successfully.' });
});

// ═══════════════════════════════════════
//  QUESTION BANK ENDPOINTS
// ═══════════════════════════════════════

// GET /api/questions/version — returns latest updatedAt for cheap sync check
app.get('/api/questions/version', (req, res) => {
    const db = readDB();
    const latest = db.questions.reduce((max, q) => {
        const t = q.updatedAt || q.createdAt || '';
        return t > max ? t : max;
    }, '');
    res.json({ version: latest, count: db.questions.length });
});

// GET /api/questions — get all questions (with optional filters)
app.get('/api/questions', (req, res) => {
    const db = readDB();
    let questions = db.questions;

    if (req.query.category) {
        questions = questions.filter(q => q.category === req.query.category);
    }
    if (req.query.difficulty) {
        questions = questions.filter(q => q.difficulty === req.query.difficulty);
    }

    res.json(questions);
});

// POST /api/questions — add a new question (instructor only)
app.post('/api/questions', requireInstructor, (req, res) => {
    const { questionText, options, correctAnswerIndex, feedback, difficulty, category } = req.body;

    if (!questionText || !options || correctAnswerIndex === undefined || !difficulty || !category) {
        return res.status(400).json({ error: 'All question fields are required.' });
    }

    const db = readDB();
    const newQuestion = {
        id: `q${String(db.questions.length + 1).padStart(3, '0')}_${uuidv4().slice(0, 4)}`,
        questionText,
        options,
        correctAnswerIndex: parseInt(correctAnswerIndex),
        feedback: feedback || '',
        difficulty,
        category,
        createdBy: req.headers['x-user-id'] || 'instructor_001',
        createdAt: new Date().toISOString()
    };

    db.questions.push(newQuestion);
    writeDB(db);

    res.status(201).json({ success: true, question: newQuestion });
});

// PUT /api/questions/:id — update a question (instructor only)
app.put('/api/questions/:id', requireInstructor, (req, res) => {
    const db = readDB();
    const index = db.questions.findIndex(q => q.id === req.params.id);

    if (index === -1) {
        return res.status(404).json({ error: 'Question not found.' });
    }

    const { questionText, options, correctAnswerIndex, feedback, difficulty, category } = req.body;
    if (questionText) db.questions[index].questionText = questionText;
    if (options) db.questions[index].options = options;
    if (correctAnswerIndex !== undefined) db.questions[index].correctAnswerIndex = parseInt(correctAnswerIndex);
    if (feedback !== undefined) db.questions[index].feedback = feedback;
    if (difficulty) db.questions[index].difficulty = difficulty;
    if (category) db.questions[index].category = category;
    db.questions[index].updatedAt = new Date().toISOString();

    writeDB(db);
    res.json({ success: true, question: db.questions[index] });
});

// DELETE /api/questions/:id — delete a question (instructor only)
app.delete('/api/questions/:id', requireInstructor, (req, res) => {
    const db = readDB();
    const index = db.questions.findIndex(q => q.id === req.params.id);

    if (index === -1) {
        return res.status(404).json({ error: 'Question not found.' });
    }

    db.questions.splice(index, 1);
    writeDB(db);
    res.json({ success: true, message: 'Question deleted.' });
});

// ═══════════════════════════════════════
//  QUIZ RESULTS ENDPOINTS
// ═══════════════════════════════════════

// POST /api/results — submit quiz results from AR/VR client
app.post('/api/results', (req, res) => {
    const db = readDB();

    const result = {
        id: `r_${uuidv4().slice(0, 8)}`,
        studentId: req.body.student_id || req.body.studentId || 'unknown',
        studentName: req.body.student_name || req.body.studentName || 'Unknown',
        score: parseInt(req.body.score) || 0,
        totalQuestions: parseInt(req.body.total_questions || req.body.totalQuestions) || 0,
        accuracy: parseFloat(req.body.accuracy) || 0,
        averageResponseTime: parseFloat(req.body.avg_response_time || req.body.averageResponseTime) || 0,
        sessionDuration: parseFloat(req.body.session_duration || req.body.sessionDuration) || 0,
        difficultyReached: req.body.difficulty_reached || req.body.difficultyReached || 'Easy',
        sessionType: req.body.session_type || req.body.sessionType || 'AR',
        timestamp: req.body.timestamp || new Date().toISOString(),
        receivedAt: new Date().toISOString()
    };

    db.results.push(result);
    writeDB(db);

    console.log(`[Result] ${result.studentName} scored ${result.score}/${result.totalQuestions} (${result.accuracy}%)`);
    res.status(201).json({ success: true, result });
});

// GET /api/results — get results (optionally filtered by studentId)
app.get('/api/results', (req, res) => {
    const db = readDB();
    let results = db.results;

    if (req.query.studentId) {
        results = results.filter(r => r.studentId === req.query.studentId);
    }

    // Sort by timestamp descending (newest first)
    results.sort((a, b) => new Date(b.receivedAt) - new Date(a.receivedAt));

    res.json(results);
});

// ═══════════════════════════════════════
//  SESSION LOG ENDPOINTS
// ═══════════════════════════════════════

// POST /api/session-logs — submit session interaction logs
app.post('/api/session-logs', (req, res) => {
    const db = readDB();

    const log = {
        id: `sl_${uuidv4().slice(0, 8)}`,
        studentId: req.body.student_id || req.body.studentId || 'unknown',
        sessionLog: req.body.session_log || req.body.sessionLog || '{}',
        timestamp: req.body.timestamp || new Date().toISOString(),
        receivedAt: new Date().toISOString()
    };

    db.sessionLogs.push(log);
    writeDB(db);

    console.log(`[SessionLog] Received log from student: ${log.studentId}`);
    res.status(201).json({ success: true, logId: log.id });
});

// GET /api/session-logs — get session logs
app.get('/api/session-logs', (req, res) => {
    const db = readDB();
    let logs = db.sessionLogs;

    if (req.query.studentId) {
        logs = logs.filter(l => l.studentId === req.query.studentId);
    }

    logs.sort((a, b) => new Date(b.receivedAt) - new Date(a.receivedAt));
    res.json(logs);
});

// ═══════════════════════════════════════
//  ANALYTICS ENDPOINTS
// ═══════════════════════════════════════

// GET /api/analytics/summary — aggregated analytics for dashboard
app.get('/api/analytics/summary', (req, res) => {
    const db = readDB();
    const results = db.results;
    const students = db.users.filter(u => u.role === 'student');

    // Overall stats
    const totalSessions = results.length;
    const totalStudents = new Set(results.map(r => r.studentId)).size;
    const avgAccuracy = totalSessions > 0
        ? results.reduce((sum, r) => sum + r.accuracy, 0) / totalSessions
        : 0;
    const avgResponseTime = totalSessions > 0
        ? results.reduce((sum, r) => sum + r.averageResponseTime, 0) / totalSessions
        : 0;

    // Per-student breakdown
    const studentMap = {};
    
    // Initialize with all registered students
    students.forEach(u => {
        studentMap[u.id] = {
            studentId: u.id,
            studentName: u.name,
            sessions: 0,
            totalScore: 0,
            totalQuestions: 0,
            totalAccuracy: 0,
            bestScore: 0,
            lastSession: null,
            highestDifficulty: 'N/A'
        };
    });

    results.forEach(r => {
        if (!studentMap[r.studentId]) {
            studentMap[r.studentId] = {
                studentId: r.studentId,
                studentName: r.studentName,
                sessions: 0,
                totalScore: 0,
                totalQuestions: 0,
                totalAccuracy: 0,
                bestScore: 0,
                lastSession: r.receivedAt,
                highestDifficulty: 'Easy'
            };
        }
        const s = studentMap[r.studentId];
        s.sessions++;
        s.totalScore += r.score;
        s.totalQuestions += r.totalQuestions;
        s.totalAccuracy += r.accuracy;
        if (r.score > s.bestScore) s.bestScore = r.score;
        if (!s.lastSession || new Date(r.receivedAt) > new Date(s.lastSession)) s.lastSession = r.receivedAt;

        const diffOrder = { 'N/A': -1, 'Easy': 0, 'Medium': 1, 'Hard': 2 };
        if ((diffOrder[r.difficultyReached] || 0) > (diffOrder[s.highestDifficulty] || 0)) {
            s.highestDifficulty = r.difficultyReached;
        }
    });

    const studentBreakdown = Object.values(studentMap).map(s => ({
        ...s,
        avgAccuracy: s.sessions > 0 ? (s.totalAccuracy / s.sessions).toFixed(1) : '0.0'
    }));

    // Difficulty distribution
    const difficultyDist = { Easy: 0, Medium: 0, Hard: 0 };
    results.forEach(r => {
        if (difficultyDist[r.difficultyReached] !== undefined) {
            difficultyDist[r.difficultyReached]++;
        }
    });

    // Category performance (from question bank analysis)
    const categories = ['Balance', 'Contrast', 'Rhythm', 'ColorHarmony', 'Composition', 'Typography'];
    const questionsByCategory = {};
    categories.forEach(cat => {
        questionsByCategory[cat] = db.questions.filter(q => q.category === cat).length;
    });

    res.json({
        overview: {
            totalStudents,
            totalSessions,
            avgAccuracy: avgAccuracy.toFixed(1),
            avgResponseTime: avgResponseTime.toFixed(1),
            totalQuestions: db.questions.length,
            registeredStudents: students.length
        },
        studentBreakdown,
        difficultyDistribution: difficultyDist,
        questionsByCategory
    });
});

// GET /api/analytics/student/:studentId — student-specific analytics
app.get('/api/analytics/student/:studentId', (req, res) => {
    const db = readDB();
    const studentId = req.params.studentId;
    const studentResults = db.results.filter(r => r.studentId === studentId);
    const studentUser = db.users.find(u => u.id === studentId || u.username === studentId);

    if (studentResults.length === 0) {
        return res.json({
            student: studentUser ? { id: studentUser.id, name: studentUser.name } : { id: studentId, name: 'Unknown' },
            totalSessions: 0,
            avgAccuracy: '0.0',
            avgResponseTime: '0.0',
            bestScore: 0,
            totalScore: 0,
            totalQuestions: 0,
            highestDifficulty: 'Easy',
            recentResults: [],
            categoryPerformance: {},
            difficultyProgression: []
        });
    }

    const totalSessions = studentResults.length;
    const avgAccuracy = (studentResults.reduce((s, r) => s + r.accuracy, 0) / totalSessions).toFixed(1);
    const avgResponseTime = (studentResults.reduce((s, r) => s + r.averageResponseTime, 0) / totalSessions).toFixed(1);
    const bestScore = Math.max(...studentResults.map(r => r.score));
    const totalScore = studentResults.reduce((s, r) => s + r.score, 0);
    const totalQuestions = studentResults.reduce((s, r) => s + r.totalQuestions, 0);

    const diffOrder = { 'Easy': 0, 'Medium': 1, 'Hard': 2 };
    let highestDifficulty = 'Easy';
    studentResults.forEach(r => {
        if ((diffOrder[r.difficultyReached] || 0) > (diffOrder[highestDifficulty] || 0)) {
            highestDifficulty = r.difficultyReached;
        }
    });

    // Category performance from question bank
    const categories = ['Balance', 'Contrast', 'Rhythm', 'ColorHarmony', 'Composition', 'Typography'];
    const questionsByCategory = {};
    categories.forEach(cat => {
        questionsByCategory[cat] = db.questions.filter(q => q.category === cat).length;
    });

    // Difficulty progression over time
    const sorted = [...studentResults].sort((a, b) => new Date(a.receivedAt) - new Date(b.receivedAt));
    const difficultyProgression = sorted.map((r, i) => ({
        session: i + 1,
        score: r.score,
        total: r.totalQuestions,
        accuracy: r.accuracy,
        difficulty: r.difficultyReached,
        date: r.receivedAt
    }));

    res.json({
        student: studentUser ? { id: studentUser.id, name: studentUser.name } : { id: studentId, name: studentResults[0]?.studentName || 'Unknown' },
        totalSessions,
        avgAccuracy,
        avgResponseTime,
        bestScore,
        totalScore,
        totalQuestions,
        highestDifficulty,
        recentResults: studentResults.sort((a, b) => new Date(b.receivedAt) - new Date(a.receivedAt)).slice(0, 20),
        categoryPerformance: questionsByCategory,
        difficultyProgression
    });
});

// ═══════════════════════════════════════
//  DASHBOARD ROUTE (CATCH-ALL)
// ═══════════════════════════════════════
app.get('/', (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

// ═══════════════════════════════════════
//  SERVER START
// ═══════════════════════════════════════
app.listen(PORT, () => {
    console.log('');
    console.log('╔════════════════════════════════════════════════════╗');
    console.log('║   DesignLens AR — Assessment & Analytics Server   ║');
    console.log('╠════════════════════════════════════════════════════╣');
    console.log(`║   Server running on: http://localhost:${PORT}         ║`);
    console.log(`║   Dashboard:         http://localhost:${PORT}         ║`);
    console.log(`║   API Base:          http://localhost:${PORT}/api     ║`);
    console.log('╚════════════════════════════════════════════════════╝');
    console.log('');

    const db = readDB();
    console.log(`📦 Database loaded: ${db.users.length} users, ${db.questions.length} questions, ${db.results.length} results`);
});
