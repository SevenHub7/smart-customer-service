const express = require('express');
const { v4: uuidv4 } = require('uuid');
const db = require('../db/database');
const router = express.Router();

// ── Intent definitions ──────────────────────────────────
const INTENT_RULES = [
  { intent: 'refund', keywords: ['退货','退款','退钱','不想要','退回','退掉','换货','退换','七天无理由','七天','7天'], label: '退款/退货' },
  { intent: 'order', keywords: ['订单','物流','快递','发货','查询','运单','到哪','修改地址','查一下','追踪','包裹','收货'], label: '查询订单' },
  { intent: 'tech', keywords: ['故障','坏了','不能用','报错','问题','技术','维修','保修','重置','密码','解锁','无法','打不开','死机','蓝屏'], label: '技术支持' },
  { intent: 'complaint', keywords: ['投诉','差评','失望','垃圾','骗子','举报','工商','消协','12315'], label: '投诉' },
  { intent: 'payment', keywords: ['支付','付款','怎么付','微信支付','支付宝','银行卡','分期','免息','花呗','白条','信用卡'], label: '支付咨询' },
  { intent: 'invoice', keywords: ['发票','开票','电子发票','纸质发票','增值税'], label: '发票相关' },
  { intent: 'greeting', keywords: ['你好','您好','hi','hello','嗨','在吗','早上好','下午好','晚上好'], label: '问候' },
  { intent: 'thanks', keywords: ['谢谢','感谢','辛苦了','太好了','满意','棒','完美','好的谢谢'], label: '致谢' },
  { intent: 'bye', keywords: ['再见','拜拜','bye','没事了','就这样','结束'], label: '结束对话' },
];

const SENTIMENT_POS = ['谢谢','感谢','满意','太好了','棒','完美','不错','赞','厉害','优秀','好的'];
const SENTIMENT_NEG = ['生气','失望','垃圾','骗子','太差','差评','投诉','举报','不满','糟糕','恶心','坑'];

function detectSentiment(text) {
  let score = 0;
  for (const w of SENTIMENT_POS) if (text.includes(w)) score++;
  for (const w of SENTIMENT_NEG) if (text.includes(w)) score--;
  return score > 0 ? 'positive' : score < 0 ? 'negative' : 'neutral';
}

function recognizeIntent(text) {
  const lower = text.toLowerCase();
  let bestIntent = 'unknown', bestScore = 0, bestLabel = '未知';
  for (const rule of INTENT_RULES) {
    let score = 0;
    for (const kw of rule.keywords) { if (lower.includes(kw)) score++; }
    if (score > bestScore) { bestScore = score; bestIntent = rule.intent; bestLabel = rule.label; }
  }
  return { intent: bestIntent, label: bestLabel, confidence: bestScore > 0 ? Math.min(bestScore / 3, 1) : 0 };
}

// ── FAQ matching ────────────────────────────────────────
function matchFAQ(text) {
  const faqs = db.data.faq;
  let bestMatch = null, bestScore = 0;
  for (const faq of faqs) {
    let score = 0;
    for (const ch of text) { if (faq.question.includes(ch)) score += 0.5; }
    const keywords = faq.keywords.split(',').filter(Boolean);
    for (const kw of keywords) { if (text.includes(kw.trim())) score += 2; }
    const normalized = score / Math.max(faq.question.length, 1);
    if (normalized > bestScore && normalized > 0.3) { bestScore = normalized; bestMatch = faq; }
  }
  return bestMatch;
}

// ── Response templates ──────────────────────────────────
const RESPONSES = {
  greeting: [
    '您好！欢迎来到智能客服中心。我是您的AI客服助手，很高兴为您服务！请问有什么可以帮您的？',
    '您好！我是智能客服助手，随时准备为您解答问题。请问您需要什么帮助？',
  ],
  thanks: ['不客气！很高兴能帮到您。如果还有其他问题，随时可以问我哦！', '谢谢您的认可！祝您生活愉快！'],
  bye: ['感谢您的咨询，祝您生活愉快！如果后续有任何问题，欢迎随时联系我们。再见！', '再见！希望我的回答对您有帮助，期待下次为您服务！'],
  refund: `好的，我了解到您有退款/退货方面的需求。以下是我们的退货政策：

📦 **退货政策**
• 7天内无理由退货（商品未拆封、保持原包装）
• 质量问题30天内可退换，运费由商家承担
• 非质量问题退货运费需买家承担

请问您退货的原因是？
1. 商品质量问题
2. 不喜欢/不想要了
3. 尺寸/规格不合适
4. 其他原因

您可以直接回复数字或描述具体情况。`,
  refund_follow: `收到！质量问题退货流程如下：

✅ **退货流程**
1. 请拍摄商品瑕疵照片作为凭证
2. 在"我的订单"中申请退货退款
3. 审核通过后我们会安排快递上门取件
4. 仓库收到商品后3个工作日内退款至原支付账户

退货地址：广东省深圳市宝安区新安街道xxx号
联系电话：400-xxx-xxxx

请问还需要其他帮助吗？`,
  order: `好的，我来帮您了解订单相关的信息。以下是常见问题：

📋 **订单服务**
• **查询物流**：在"我的订单"中点击对应订单可查看实时物流
• **修改地址**：未发货前可免费修改，请在订单详情页操作
• **发货时间**：正常24小时内发货，48小时内物流更新

请问您具体需要哪方面的帮助？
1. 查询物流进度
2. 修改收货地址
3. 了解发货时间
4. 其他订单问题`,
  order_follow: `好的！您可以通过以下方式查询订单物流：

🚚 **物流查询方式**
1. 登录账号 → 我的订单 → 点击"查看物流"
2. 复制运单号到快递公司官网查询
3. 关注快递公司公众号，输入运单号查询

如果显示已签收但您未收到包裹，请先联系快递员确认，或联系客服帮您处理。请问还有其他问题吗？`,
  tech: `好的，我了解到您遇到了技术问题。我来帮您排查：

🔧 **技术支持**
请问您遇到的是哪类问题？
1. 设备无法开机/死机
2. 软件报错/功能异常
3. 忘记密码/需要重置
4. 保修/维修咨询
5. 其他技术问题

请描述您遇到的具体问题，或选择对应的数字编号。`,
  tech_follow: `收到您的反馈！以下是建议的解决方案：

💡 **排查步骤**
1. 尝试重启设备（长按电源键10秒）
2. 检查是否为最新版本固件
3. 恢复出厂设置（注意备份数据）

如果以上步骤无法解决，我们可以为您：
• 安排远程技术支持（工作日 9:00-18:00）
• 安排寄修服务（保修期内免费）

请问需要帮您安排人工技术支持吗？`,
  complaint: `非常抱歉给您带来了不好的体验！我理解您的感受，您的反馈对我们非常重要。

🙏 我已经将您的问题标记为**高优先级**，将立即为您转接人工客服专员处理。

在等待期间，您可以先描述一下具体情况，这样人工客服可以更快地为您解决问题。`,
  payment: `好的，以下是我们的支付相关说明：

💳 **支付方式**
• 微信支付 / 支付宝
• 银行卡（借记卡、信用卡）
• 货到付款（部分地区）
• 分期付款：满500元可享3/6/12期免息（花呗、京东白条）

请问您想了解哪方面的详情？`,
  invoice: `好的，以下是发票相关说明：

🧾 **发票服务**
• 下单时可在结算页选择"开具发票"
• 默认开具电子发票（发送至您的注册邮箱）
• 也支持纸质发票和增值税专用发票
• 已下单用户可在"订单详情"中补开发票

请问您需要开具什么类型的发票？`,
  unknown: `抱歉，我暂时无法完全理解您的问题。让我尝试帮您：

🤔 您可以尝试：
1. 换一种方式描述您的问题
2. 从以下常见问题中选择：退货退款、查询订单、技术支持、支付咨询
3. 输入"转人工"让我为您转接人工客服

请问您需要哪方面的帮助？`,
};

function getResponse(intent, ctx) {
  if (['greeting', 'thanks', 'bye'].includes(intent)) {
    const arr = RESPONSES[intent];
    return arr[Math.floor(Math.random() * arr.length)];
  }
  if (intent === 'refund' && ctx.hasRefundContext) return RESPONSES.refund_follow;
  if (intent === 'order' && ctx.hasOrderContext) return RESPONSES.order_follow;
  if (intent === 'tech' && ctx.hasTechContext) return RESPONSES.tech_follow;
  return RESPONSES[intent] || RESPONSES.unknown;
}

// ── Helper: update conversation ─────────────────────────
function updateConv(id, patch) {
  const conv = db.data.conversations.find(c => c.id === id);
  if (conv) { Object.assign(conv, patch, { updated_at: db._now() }); db._save(); }
}

// ── Chat endpoint ───────────────────────────────────────
router.post('/chat', (req, res) => {
  const { message, conversationId: existingId } = req.body;
  if (!message || !message.trim()) return res.status(400).json({ error: '消息不能为空' });

  const convId = existingId || uuidv4();
  const isNew = !existingId;
  const intentResult = recognizeIntent(message);
  const sentiment = detectSentiment(message);

  // Previous messages for multi-turn context
  const prevMessages = db.data.messages
    .filter(m => m.conversation_id === convId)
    .sort((a, b) => b.created_at.localeCompare(a.created_at))
    .slice(0, 5);

  const ctx = {
    hasRefundContext: prevMessages.some(m => m.intent === 'refund'),
    hasOrderContext: prevMessages.some(m => m.intent === 'order'),
    hasTechContext: prevMessages.some(m => m.intent === 'tech'),
  };

  // FAQ match vs intent — with multi-turn context awareness
  const faqMatch = matchFAQ(message);
  let response, responseIntent;

  // If we have an active context and the message looks like a follow-up
  // (short reply, number selection, or detail elaboration), keep context intent
  const isFollowUp = ctx.hasRefundContext || ctx.hasOrderContext || ctx.hasTechContext;
  const isShortReply = message.length <= 20;
  const isNumberSelection = /^\d/.test(message.trim());

  if (isFollowUp && (isShortReply || isNumberSelection) && intentResult.confidence < 0.6) {
    // Use context intent for follow-up messages
    const contextIntent = ctx.hasRefundContext ? 'refund' : ctx.hasOrderContext ? 'order' : 'tech';
    response = getResponse(contextIntent, ctx);
    responseIntent = contextIntent;
  } else if (faqMatch && intentResult.confidence < 0.5) {
    response = faqMatch.answer;
    responseIntent = faqMatch.category || 'general';
  } else {
    response = getResponse(intentResult.intent, ctx);
    responseIntent = intentResult.intent;
  }

  // Transfer logic
  let shouldTransfer = false;
  if (intentResult.intent === 'complaint') shouldTransfer = true;
  if (sentiment === 'negative' && intentResult.intent === 'unknown') shouldTransfer = true;
  const unknownCount = prevMessages.filter(m => m.intent === 'unknown').length;
  if (unknownCount >= 2 && intentResult.intent === 'unknown') shouldTransfer = true;
  if (message.includes('转人工') || message.includes('人工客服') || message.includes('真人')) shouldTransfer = true;

  if (shouldTransfer) {
    response += '\n\n🔔 **系统提示**：正在为您转接人工客服，请稍候...';
  }

  // Persist
  if (isNew) {
    db.prepare('INSERT INTO conversations (id, status, intent) VALUES (?, ?, ?)')
      .run(convId, shouldTransfer ? 'transferred' : 'active', intentResult.intent);
  } else {
    updateConv(convId, {
      intent: intentResult.intent,
      ...(shouldTransfer ? { is_transferred: 1, status: 'transferred' } : {}),
    });
  }

  // Save messages
  db.prepare('INSERT INTO messages (conversation_id, role, content, intent, confidence) VALUES (?, ?, ?, ?, ?)')
    .run(convId, 'user', message, intentResult.intent, intentResult.confidence);
  db.prepare('INSERT INTO messages (conversation_id, role, content, intent) VALUES (?, ?, ?, ?)')
    .run(convId, 'assistant', response, responseIntent);

  // Quick replies
  let quickReplies = [];
  if (intentResult.intent === 'unknown' || intentResult.intent === 'greeting') {
    quickReplies = ['退货退款', '查询订单', '技术支持', '转人工'];
  } else if (intentResult.intent === 'refund') {
    quickReplies = ['商品质量问题', '不想要了', '尺寸不合适', '转人工'];
  } else if (intentResult.intent === 'order') {
    quickReplies = ['查询物流', '修改地址', '发货时间', '转人工'];
  } else if (intentResult.intent === 'tech') {
    quickReplies = ['设备无法开机', '软件报错', '忘记密码', '安排人工支持'];
  }

  res.json({
    conversationId: convId,
    reply: response,
    intent: intentResult.intent,
    intentLabel: intentResult.label,
    confidence: intentResult.confidence,
    sentiment,
    isTransferred: shouldTransfer,
    quickReplies,
    faqMatched: faqMatch ? { question: faqMatch.question, answer: faqMatch.answer } : null,
  });
});

// ── Satisfaction rating ─────────────────────────────────
router.post('/chat/rate', (req, res) => {
  const { conversationId, rating } = req.body;
  if (!conversationId || rating === undefined) return res.status(400).json({ error: '缺少参数' });
  if (rating < 1 || rating > 5) return res.status(400).json({ error: '评分需在1-5之间' });
  const conv = db.data.conversations.find(c => c.id === conversationId);
  if (!conv) return res.status(404).json({ error: '对话不存在' });
  conv.satisfaction = rating;
  conv.status = 'closed';
  conv.updated_at = db._now();
  db._save();
  res.json({ success: true });
});

module.exports = router;
