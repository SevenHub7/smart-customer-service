/* ═══════════════════════════════════════════════════════
   Smart Customer Service Agent — Frontend Logic
   ═══════════════════════════════════════════════════════ */

const API = '/api';
let conversationId = null;
let chatCharts = {};

// ── DOM refs ────────────────────────────────────────────
const $chatView     = document.getElementById('chat-view');
const $adminView    = document.getElementById('admin-view');
const $messages     = document.getElementById('chat-messages');
const $form         = document.getElementById('chat-form');
const $input        = document.getElementById('chat-input');
const $quickReplies = document.getElementById('quick-replies');
const $ratingPanel  = document.getElementById('rating-panel');
const $adminLink    = document.getElementById('admin-link');
const $backToChat   = document.getElementById('back-to-chat');

// ── Real-time refresh state ─────────────────────────────
let refreshTimer = null;
let refreshCountdown = null;
let refreshInterval = 10; // seconds
let isRefreshing = false;
let lastRefreshTime = null;
let refreshEnabled = true;
let countdownRemaining = 0;

// ── Router ──────────────────────────────────────────────
function route() {
  const hash = location.hash;
  if (hash.startsWith('#admin')) {
    $chatView.classList.add('hidden');
    $adminView.classList.remove('hidden');
    loadDashboard();
    startAutoRefresh();
  } else {
    $adminView.classList.add('hidden');
    $chatView.classList.remove('hidden');
    stopAutoRefresh();
  }
}
window.addEventListener('hashchange', route);

$adminLink.addEventListener('click', () => { location.hash = '#admin'; });
$backToChat.addEventListener('click', (e) => { e.preventDefault(); location.hash = '#chat'; });

// Sidebar nav
document.querySelectorAll('.sidebar-nav .nav-item').forEach(el => {
  el.addEventListener('click', (e) => {
    e.preventDefault();
    document.querySelectorAll('.sidebar-nav .nav-item').forEach(n => n.classList.remove('active'));
    el.classList.add('active');
    const tab = el.dataset.tab;
    document.querySelectorAll('.tab-content').forEach(t => t.classList.remove('active'));
    document.getElementById('tab-' + tab).classList.add('active');
    if (tab === 'dashboard') loadDashboard();
    if (tab === 'conversations') loadConversations();
    if (tab === 'knowledge') loadFAQs();
    // Reset refresh timer on tab switch for immediate feedback
    resetAutoRefreshTimer();
  });
});

// ═══════════════════════════════════════════════════════
//  CHAT MODULE
// ═══════════════════════════════════════════════════════

$form.addEventListener('submit', (e) => {
  e.preventDefault();
  const text = $input.value.trim();
  if (!text) return;
  $input.value = '';
  sendMessage(text);
});

// Quick reply click
$quickReplies.addEventListener('click', (e) => {
  if (e.target.classList.contains('quick-reply')) {
    sendMessage(e.target.textContent);
  }
});

// Rating stars
document.querySelectorAll('.stars span').forEach(star => {
  star.addEventListener('click', () => {
    const rating = Number(star.dataset.rating);
    submitRating(rating);
  });
});

async function sendMessage(text) {
  // Add user message to UI
  appendMessage('user', text);
  showTyping();
  clearQuickReplies();

  try {
    const res = await fetch(`${API}/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: text, conversationId }),
    });
    const data = await res.json();
    conversationId = data.conversationId;
    removeTyping();
    appendMessage('assistant', data.reply);
    showQuickReplies(data.quickReplies || []);

    // Show system message for transfer
    if (data.isTransferred) {
      appendMessage('system', '已为您转接人工客服，请稍候...');
      showRating();
    }

    // Show intent badge
    if (data.intent && data.intent !== 'unknown') {
      const badge = document.createElement('div');
      badge.className = 'message system';
      badge.innerHTML = `<div class="bubble">识别意图：${data.intentLabel}（置信度 ${Math.round(data.confidence * 100)}%）</div>`;
      // Don't append intent badge to keep UI clean — only for debugging
    }
  } catch (err) {
    removeTyping();
    appendMessage('assistant', '抱歉，网络出现问题，请稍后重试。');
  }
}

function appendMessage(role, content) {
  const div = document.createElement('div');
  div.className = `message ${role}`;
  if (role === 'user') {
    div.innerHTML = `<div class="bubble"><p>${escapeHtml(content)}</p></div>`;
  } else if (role === 'assistant') {
    div.innerHTML = `<div class="avatar bot-avatar">🤖</div><div class="bubble">${formatContent(content)}</div>`;
  } else {
    div.innerHTML = `<div class="bubble">${escapeHtml(content)}</div>`;
  }
  $messages.appendChild(div);
  $messages.scrollTop = $messages.scrollHeight;
}

function showTyping() {
  const div = document.createElement('div');
  div.className = 'message assistant';
  div.id = 'typing-msg';
  div.innerHTML = `<div class="avatar bot-avatar">🤖</div><div class="bubble"><div class="typing-indicator"><span></span><span></span><span></span></div></div>`;
  $messages.appendChild(div);
  $messages.scrollTop = $messages.scrollHeight;
}

function removeTyping() {
  const el = document.getElementById('typing-msg');
  if (el) el.remove();
}

function showQuickReplies(replies) {
  $quickReplies.innerHTML = replies
    .map(r => `<button class="quick-reply">${escapeHtml(r)}</button>`)
    .join('');
}

function clearQuickReplies() {
  $quickReplies.innerHTML = '';
}

function showRating() {
  $ratingPanel.classList.remove('hidden');
}

async function submitRating(rating) {
  try {
    await fetch(`${API}/chat/rate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ conversationId, rating }),
    });
    $ratingPanel.innerHTML = `<p>感谢您的评价！祝您生活愉快 😊</p>`;
  } catch (err) {
    console.error('Rating failed', err);
  }
}

// ═══════════════════════════════════════════════════════
//  ADMIN MODULE
// ═══════════════════════════════════════════════════════

async function loadDashboard() {
  try {
    const res = await fetch(`${API}/admin/stats`);
    const data = await res.json();
    renderStatsCards(data.overview);
    renderDailyChart(data.dailyTrend);
    renderIntentChart(data.intents);
    renderSatisfactionChart(data.satisfaction);
    renderKPIs(data.overview);
  } catch (err) {
    console.error('Failed to load dashboard', err);
  }
}

function renderStatsCards(o) {
  document.getElementById('stats-cards').innerHTML = `
    <div class="stat-card"><div class="label">总对话数</div><div class="value">${o.totalConversations}</div></div>
    <div class="stat-card success"><div class="label">进行中</div><div class="value">${o.activeConversations}</div></div>
    <div class="stat-card warning"><div class="label">已转人工</div><div class="value">${o.transferredConversations}</div></div>
    <div class="stat-card"><div class="label">平均满意度</div><div class="value">${o.avgSatisfaction || '—'} / 5</div></div>
  `;
}

function renderDailyChart(trend) {
  const ctx = document.getElementById('chart-daily');
  if (chatCharts.daily) chatCharts.daily.destroy();
  chatCharts.daily = new Chart(ctx, {
    type: 'line',
    data: {
      labels: trend.map(r => r.date.slice(5)),
      datasets: [{
        label: '对话数',
        data: trend.map(r => r.count),
        borderColor: '#4f46e5',
        backgroundColor: 'rgba(79,70,229,.1)',
        fill: true,
        tension: .3,
      }],
    },
    options: { responsive: true, plugins: { legend: { display: false } }, scales: { y: { beginAtZero: true, ticks: { stepSize: 1 } } } },
  });
}

function renderIntentChart(intents) {
  const ctx = document.getElementById('chart-intents');
  if (chatCharts.intents) chatCharts.intents.destroy();
  const labelMap = { greeting:'问候', refund:'退款/退货', order:'查询订单', tech:'技术支持', complaint:'投诉', payment:'支付', invoice:'发票', unknown:'未知', thanks:'致谢', bye:'结束' };
  chatCharts.intents = new Chart(ctx, {
    type: 'doughnut',
    data: {
      labels: intents.map(r => labelMap[r.intent] || r.intent),
      datasets: [{
        data: intents.map(r => r.count),
        backgroundColor: ['#4f46e5','#22c55e','#f59e0b','#ef4444','#8b5cf6','#06b6d4','#ec4899','#64748b','#14b8a6','#f97316'],
      }],
    },
    options: { responsive: true, plugins: { legend: { position: 'bottom', labels: { boxWidth: 12, font: { size: 11 } } } } },
  });
}

function renderSatisfactionChart(sat) {
  const ctx = document.getElementById('chart-satisfaction');
  if (chatCharts.satisfaction) chatCharts.satisfaction.destroy();
  chatCharts.satisfaction = new Chart(ctx, {
    type: 'bar',
    data: {
      labels: ['1星','2星','3星','4星','5星'],
      datasets: [{
        label: '评价数',
        data: [sat.distribution[1], sat.distribution[2], sat.distribution[3], sat.distribution[4], sat.distribution[5]],
        backgroundColor: ['#ef4444','#f97316','#f59e0b','#84cc16','#22c55e'],
        borderRadius: 6,
      }],
    },
    options: { responsive: true, plugins: { legend: { display: false } }, scales: { y: { beginAtZero: true, ticks: { stepSize: 1 } } } },
  });
}

function renderKPIs(o) {
  document.getElementById('kpi-list').innerHTML = `
    <div class="kpi-item"><span class="kpi-label">解决率</span><span class="kpi-value">${o.resolutionRate}%</span></div>
    <div class="kpi-item"><span class="kpi-label">转人工率</span><span class="kpi-value">${o.transferRate}%</span></div>
    <div class="kpi-item"><span class="kpi-label">评价总数</span><span class="kpi-value">${o.ratingCount}</span></div>
    <div class="kpi-item"><span class="kpi-label">已关闭对话</span><span class="kpi-value">${o.closedConversations}</span></div>
  `;
}

// ── Conversations ───────────────────────────────────────
async function loadConversations() {
  const status = document.getElementById('filter-status').value;
  try {
    const res = await fetch(`${API}/admin/conversations?status=${status}`);
    const data = await res.json();
    renderConversationList(data.data);
  } catch (err) {
    console.error('Failed to load conversations', err);
  }
}

document.getElementById('filter-status').addEventListener('change', loadConversations);

function renderConversationList(convs) {
  const intentMap = { greeting:'问候', refund:'退款/退货', order:'查询订单', tech:'技术支持', complaint:'投诉', payment:'支付', invoice:'发票', unknown:'未知', thanks:'致谢', bye:'结束' };
  document.getElementById('conv-list').innerHTML = convs.map(c => `
    <div class="conv-item" data-id="${c.id}">
      <div class="conv-info">
        <div class="conv-id">${c.id.slice(0, 8)}...</div>
        <div class="conv-msg">${escapeHtml(c.last_user_message || '（无消息）')}</div>
        <span class="conv-badge ${c.status}">${c.status === 'active' ? '进行中' : c.status === 'transferred' ? '已转人工' : '已关闭'}</span>
      </div>
      <div class="conv-meta">
        <div>${c.created_at}</div>
        <div>${c.message_count} 条消息</div>
        <div>意图：${intentMap[c.intent] || c.intent}</div>
        ${c.satisfaction ? `<div>评分：${'⭐'.repeat(c.satisfaction)}</div>` : ''}
      </div>
    </div>
  `).join('') || '<p style="color:var(--text-muted);padding:20px">暂无对话记录</p>';

  // Click to view detail
  document.querySelectorAll('.conv-item').forEach(el => {
    el.addEventListener('click', () => loadConversationDetail(el.dataset.id));
  });
}

async function loadConversationDetail(id) {
  try {
    const res = await fetch(`${API}/admin/conversations/${id}`);
    const data = await res.json();
    document.getElementById('conv-list').classList.add('hidden');
    document.querySelector('.filter-bar').classList.add('hidden');
    const $detail = document.getElementById('conv-detail');
    $detail.classList.remove('hidden');
    document.getElementById('conv-messages').innerHTML = `
      <h3 style="margin-bottom:12px">对话 ${id.slice(0,8)}...</h3>
      <p style="font-size:.82rem;color:var(--text-muted);margin-bottom:16px">
        状态：${data.status} | 意图：${data.intent} | 消息数：${data.messages?.length || 0}
        ${data.satisfaction ? ' | 评分：' + '⭐'.repeat(data.satisfaction) : ''}
        ${data.is_transferred ? ' | <span style="color:var(--warning)">已转人工</span>' : ''}
      </p>
      <div class="conv-messages-detail">
        ${(data.messages || []).map(m => `
          <div class="conv-msg-item ${m.role}">
            <div>${formatContent(m.content)}</div>
            <div class="msg-meta">${m.created_at}${m.intent ? ' · 意图: ' + m.intent : ''}</div>
          </div>
        `).join('')}
      </div>
    `;
  } catch (err) {
    console.error('Failed to load detail', err);
  }
}

document.getElementById('conv-back').addEventListener('click', () => {
  document.getElementById('conv-detail').classList.add('hidden');
  document.getElementById('conv-list').classList.remove('hidden');
  document.querySelector('.filter-bar').classList.remove('hidden');
});

// ── Knowledge Base ──────────────────────────────────────
async function loadFAQs() {
  try {
    const res = await fetch(`${API}/admin/faq`);
    const faqs = await res.json();
    const catMap = { general:'通用', refund:'退款/退货', order:'订单', tech:'技术支持', payment:'支付' };
    document.getElementById('faq-list').innerHTML = faqs.map(f => `
      <div class="faq-item">
        <div>
          <div class="faq-q">${escapeHtml(f.question)}</div>
          <div class="faq-a">${escapeHtml(f.answer)}</div>
          <div class="faq-tags">
            <span class="faq-tag">${catMap[f.category] || f.category}</span>
            ${f.keywords ? f.keywords.split(',').slice(0,3).map(k => `<span class="faq-tag" style="background:#f0fdf4;color:#166534">${k.trim()}</span>`).join('') : ''}
          </div>
        </div>
        <div class="faq-actions">
          <button onclick="editFAQ(${f.id})">编辑</button>
          <button class="delete" onclick="deleteFAQ(${f.id})">删除</button>
        </div>
      </div>
    `).join('');
  } catch (err) {
    console.error('Failed to load FAQs', err);
  }
}

// FAQ modal
const $modal = document.getElementById('faq-modal');
const $faqForm = document.getElementById('faq-form');

document.getElementById('add-faq-btn').addEventListener('click', () => {
  document.getElementById('faq-modal-title').textContent = '添加 FAQ';
  $faqForm.reset();
  document.getElementById('faq-id').value = '';
  $modal.classList.remove('hidden');
});

document.getElementById('faq-cancel').addEventListener('click', () => {
  $modal.classList.add('hidden');
});

$faqForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const id = document.getElementById('faq-id').value;
  const body = {
    question: document.getElementById('faq-question').value,
    answer: document.getElementById('faq-answer').value,
    keywords: document.getElementById('faq-keywords').value,
    category: document.getElementById('faq-category').value,
  };
  try {
    if (id) {
      await fetch(`${API}/admin/faq/${id}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    } else {
      await fetch(`${API}/admin/faq`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    }
    $modal.classList.add('hidden');
    loadFAQs();
  } catch (err) {
    console.error('Failed to save FAQ', err);
  }
});

window.editFAQ = async (id) => {
  try {
    const res = await fetch(`${API}/admin/faq`);
    const faqs = await res.json();
    const faq = faqs.find(f => f.id === id);
    if (!faq) return;
    document.getElementById('faq-modal-title').textContent = '编辑 FAQ';
    document.getElementById('faq-id').value = faq.id;
    document.getElementById('faq-question').value = faq.question;
    document.getElementById('faq-answer').value = faq.answer;
    document.getElementById('faq-keywords').value = faq.keywords;
    document.getElementById('faq-category').value = faq.category;
    $modal.classList.remove('hidden');
  } catch (err) {
    console.error('Failed to load FAQ', err);
  }
};

window.deleteFAQ = async (id) => {
  if (!confirm('确定要删除这条 FAQ 吗？')) return;
  try {
    await fetch(`${API}/admin/faq/${id}`, { method: 'DELETE' });
    loadFAQs();
  } catch (err) {
    console.error('Failed to delete FAQ', err);
  }
};

// ═══════════════════════════════════════════════════════
//  REAL-TIME REFRESH MODULE
// ═══════════════════════════════════════════════════════

let _refreshListenersBound = false;

function getActiveTab() {
  const active = document.querySelector('.sidebar-nav .nav-item.active');
  return active ? active.dataset.tab : 'dashboard';
}

function setRefreshStatus(state, text) {
  const indicator = document.querySelector('.status-indicator');
  const statusText = document.querySelector('.refresh-status .status-text');
  if (indicator) {
    indicator.className = 'status-indicator ' + state;
  }
  if (statusText && text) statusText.textContent = text;
}

function updateRefreshTime() {
  const $time = document.getElementById('refresh-time');
  if (!$time || !lastRefreshTime) return;
  const diff = Math.floor((Date.now() - lastRefreshTime.getTime()) / 1000);
  if (diff < 3) $time.textContent = '刚刚更新';
  else if (diff < 60) $time.textContent = diff + ' 秒前';
  else if (diff < 3600) $time.textContent = Math.floor(diff / 60) + ' 分钟前';
  else $time.textContent = Math.floor(diff / 3600) + ' 小时前';
}

function flashElement(selector) {
  const el = document.querySelector(selector);
  if (!el) return;
  el.classList.remove('data-flash');
  void el.offsetWidth; // force reflow
  el.classList.add('data-flash');
  setTimeout(() => el.classList.remove('data-flash'), 500);
}

async function doRefresh() {
  if (isRefreshing) return;
  isRefreshing = true;

  const $btn = document.getElementById('manual-refresh-btn');
  const $toolbar = document.getElementById('refresh-toolbar');
  if ($btn) $btn.classList.add('spinning');
  if ($toolbar) $toolbar.classList.add('refreshing');

  try {
    const tab = getActiveTab();
    if (tab === 'dashboard') {
      await loadDashboard();
      flashElement('#stats-cards');
    } else if (tab === 'conversations') {
      // Don't refresh if user is viewing a conversation detail
      const detailVisible = !document.getElementById('conv-detail').classList.contains('hidden');
      if (!detailVisible) {
        await loadConversations();
        flashElement('#conv-list');
      }
    } else if (tab === 'knowledge') {
      await loadFAQs();
      flashElement('#faq-list');
    }

    lastRefreshTime = new Date();
    updateRefreshTime();
    setRefreshStatus('live', '实时连接');
  } catch (err) {
    console.error('Refresh failed', err);
    setRefreshStatus('offline', '连接断开');
  } finally {
    isRefreshing = false;
    if ($btn) $btn.classList.remove('spinning');
    if ($toolbar) $toolbar.classList.remove('refreshing');
  }
}

function startCountdown() {
  if (refreshCountdown) clearInterval(refreshCountdown);
  countdownRemaining = refreshInterval;

  // Create progress bar if not exists
  let $progress = document.querySelector('.refresh-progress');
  if (!$progress) {
    $progress = document.createElement('div');
    $progress.className = 'refresh-progress';
    document.getElementById('refresh-toolbar').appendChild($progress);
  }
  $progress.style.width = '100%';
  $progress.style.transition = 'none';

  refreshCountdown = setInterval(() => {
    countdownRemaining--;
    updateRefreshTime();
    // Update progress bar width
    const pct = (countdownRemaining / refreshInterval) * 100;
    $progress.style.width = pct + '%';
  }, 1000);
}

function startAutoRefresh() {
  // Bind UI listeners only once
  if (!_refreshListenersBound) {
    _refreshListenersBound = true;

    const $toggle = document.getElementById('auto-refresh-toggle');
    const $interval = document.getElementById('refresh-interval');
    const $manualBtn = document.getElementById('manual-refresh-btn');

    $toggle.addEventListener('change', () => {
      refreshEnabled = $toggle.checked;
      if (refreshEnabled) {
        resetAutoRefreshTimer();
        setRefreshStatus('live', '实时连接');
      } else {
        stopAutoRefresh();
        setRefreshStatus('paused', '已暂停');
      }
    });

    $interval.addEventListener('change', () => {
      refreshInterval = Number($interval.value);
      if (refreshEnabled) resetAutoRefreshTimer();
    });

    $manualBtn.addEventListener('click', () => {
      doRefresh().then(() => {
        if (refreshEnabled) resetAutoRefreshTimer();
      });
    });
  }

  if (!refreshEnabled) return;

  // Start the periodic refresh
  if (refreshTimer) clearInterval(refreshTimer);
  refreshTimer = setInterval(() => {
    doRefresh();
  }, refreshInterval * 1000);

  startCountdown();
  setRefreshStatus('live', '实时连接');
}

function stopAutoRefresh() {
  if (refreshTimer) { clearInterval(refreshTimer); refreshTimer = null; }
  if (refreshCountdown) { clearInterval(refreshCountdown); refreshCountdown = null; }
  const $progress = document.querySelector('.refresh-progress');
  if ($progress) $progress.style.width = '0%';
}

function resetAutoRefreshTimer() {
  stopAutoRefresh();
  if (refreshEnabled && location.hash.startsWith('#admin')) {
    startAutoRefresh();
  }
}

// Update relative time every second globally
setInterval(updateRefreshTime, 1000);

// ═══════════════════════════════════════════════════════
//  UTILITIES
// ═══════════════════════════════════════════════════════

function escapeHtml(text) {
  const div = document.createElement('div');
  div.textContent = text;
  return div.innerHTML;
}

function formatContent(text) {
  // Convert markdown-like formatting to HTML
  let html = escapeHtml(text);
  // Bold: **text**
  html = html.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
  // Bullet points: • or -
  html = html.replace(/^[\s]*[•\-]\s+(.+)$/gm, '<li>$1</li>');
  html = html.replace(/(<li>.*<\/li>)/s, '<ul>$1</ul>');
  // Numbered lists
  html = html.replace(/^(\d+)\.\s+(.+)$/gm, '<li>$2</li>');
  // Line breaks
  html = html.replace(/\n/g, '<br>');
  return html;
}

// ── Init ────────────────────────────────────────────────
route();
