const express = require('express');
const db = require('../db/database');
const router = express.Router();

// ── Helper: find conversation by id ─────────────────────
function findConv(id) {
  return db.data.conversations.find(c => c.id === id) || null;
}

// ── Get all conversations ───────────────────────────────
router.get('/conversations', (req, res) => {
  const { status, page = 1, limit = 20 } = req.query;
  let convs = [...db.data.conversations];
  if (status && status !== 'all') {
    convs = convs.filter(c => c.status === status);
  }
  const total = convs.length;
  convs.sort((a, b) => b.updated_at.localeCompare(a.updated_at));
  const offset = (page - 1) * limit;
  const paged = convs.slice(offset, offset + Number(limit));

  const data = paged.map(c => {
    const msgs = db.data.messages.filter(m => m.conversation_id === c.id);
    const userMsgs = msgs.filter(m => m.role === 'user');
    const lastMsg = userMsgs.length > 0 ? userMsgs[userMsgs.length - 1] : null;
    return { ...c, last_user_message: lastMsg ? lastMsg.content : '', message_count: msgs.length };
  });

  res.json({ total, page: Number(page), limit: Number(limit), data });
});

// ── Get single conversation with messages ───────────────
router.get('/conversations/:id', (req, res) => {
  const conv = findConv(req.params.id);
  if (!conv) return res.status(404).json({ error: '对话不存在' });
  const messages = db.data.messages
    .filter(m => m.conversation_id === req.params.id)
    .sort((a, b) => a.created_at.localeCompare(b.created_at));
  res.json({ ...conv, messages });
});

// ── FAQ CRUD ────────────────────────────────────────────
router.get('/faq', (req, res) => {
  const { category } = req.query;
  let faqs = [...db.data.faq];
  if (category) faqs = faqs.filter(f => f.category === category);
  faqs.sort((a, b) => b.updated_at.localeCompare(a.updated_at));
  res.json(faqs);
});

router.post('/faq', (req, res) => {
  const { question, answer, keywords = '', category = 'general' } = req.body;
  if (!question || !answer) return res.status(400).json({ error: '问题和答案不能为空' });
  const result = db.prepare('INSERT INTO faq (question, answer, keywords, category) VALUES (?, ?, ?, ?)').run(question, answer, keywords, category);
  res.json({ id: result.lastInsertRowid, question, answer, keywords, category });
});

router.put('/faq/:id', (req, res) => {
  const { question, answer, keywords, category } = req.body;
  const id = Number(req.params.id);
  const faq = db.data.faq.find(f => f.id === id);
  if (!faq) return res.status(404).json({ error: 'FAQ不存在' });
  if (question) faq.question = question;
  if (answer) faq.answer = answer;
  if (keywords !== undefined) faq.keywords = keywords;
  if (category) faq.category = category;
  faq.updated_at = db._now();
  db._save();
  res.json({ success: true });
});

router.delete('/faq/:id', (req, res) => {
  const id = Number(req.params.id);
  const before = db.data.faq.length;
  db.data.faq = db.data.faq.filter(f => f.id !== id);
  db._save();
  if (db.data.faq.length === before) return res.status(404).json({ error: 'FAQ不存在' });
  res.json({ success: true });
});

// ── Statistics ──────────────────────────────────────────
router.get('/stats', (req, res) => {
  const convs = db.data.conversations;
  const totalConversations = convs.length;
  const activeConversations = convs.filter(c => c.status === 'active').length;
  const transferredConversations = convs.filter(c => c.is_transferred === 1).length;
  const closedConversations = convs.filter(c => c.status === 'closed').length;

  // Satisfaction stats
  const rated = convs.filter(c => c.satisfaction !== null);
  const satisfactionDist = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
  let totalRating = 0;
  for (const c of rated) {
    satisfactionDist[c.satisfaction] = (satisfactionDist[c.satisfaction] || 0) + 1;
    totalRating += c.satisfaction;
  }
  const ratingCount = rated.length;
  const avgSatisfaction = ratingCount > 0 ? (totalRating / ratingCount).toFixed(2) : null;

  // Intent distribution
  const intentMap = {};
  for (const c of convs) {
    intentMap[c.intent] = (intentMap[c.intent] || 0) + 1;
  }
  const intents = Object.entries(intentMap)
    .map(([intent, count]) => ({ intent, count }))
    .sort((a, b) => b.count - a.count);

  // Daily conversation trend
  const dailyMap = {};
  for (const c of convs) {
    const date = c.created_at.slice(0, 10);
    dailyMap[date] = (dailyMap[date] || 0) + 1;
  }
  const dailyTrend = Object.entries(dailyMap)
    .map(([date, count]) => ({ date, count }))
    .sort((a, b) => a.date.localeCompare(b.date));

  // Rates
  const resolutionRate = totalConversations > 0 ? ((closedConversations / totalConversations) * 100).toFixed(1) : 0;
  const transferRate = totalConversations > 0 ? ((transferredConversations / totalConversations) * 100).toFixed(1) : 0;

  res.json({
    overview: { totalConversations, activeConversations, transferredConversations, closedConversations, avgSatisfaction, ratingCount, resolutionRate, transferRate },
    satisfaction: { distribution: satisfactionDist, average: avgSatisfaction, total: ratingCount },
    intents,
    dailyTrend,
  });
});

module.exports = router;
