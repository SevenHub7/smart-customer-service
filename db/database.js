const fs = require('fs');
const path = require('path');

// Support configurable data directory for cloud deployment (e.g. Railway volume)
const DATA_DIR = process.env.DATA_DIR || __dirname;
const DB_PATH = path.join(DATA_DIR, 'chatbot.json');

// Ensure data directory exists
if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

// ── Lightweight JSON database ───────────────────────────
class JsonDB {
  constructor(filePath) {
    this.path = filePath;
    this.data = { faq: [], conversations: [], messages: [], _seq: { faq: 1, messages: 1 } };
    this._load();
  }

  _load() {
    try {
      if (fs.existsSync(this.path)) {
        this.data = JSON.parse(fs.readFileSync(this.path, 'utf-8'));
        if (!this.data._seq) this.data._seq = { faq: 1, messages: 1 };
      }
    } catch { /* start fresh */ }
  }

  _save() {
    fs.writeFileSync(this.path, JSON.stringify(this.data, null, 2), 'utf-8');
  }

  // ── Table-like access ───────────────────────────────
  _table(name) { return this.data[name] || (this.data[name] = []); }

  // ── Prepare-style API (mimics better-sqlite3) ──────
  prepare(sql) {
    const self = this;
    return {
      run(...params) { return self._execRun(sql, params); },
      get(...params) { return self._execGet(sql, params); },
      all(...params) { return self._execAll(sql, params); },
    };
  }

  // ── SQL-like execution engine ───────────────────────
  _execRun(sql, params) {
    const s = sql.trim();
    // INSERT INTO faq ...
    if (/INSERT INTO faq/i.test(s)) {
      const id = this.data._seq.faq++;
      const row = { id, question: params[0], answer: params[1], keywords: params[2] || '', category: params[3] || 'general', created_at: this._now(), updated_at: this._now() };
      this.data.faq.push(row);
      this._save();
      return { lastInsertRowid: id, changes: 1 };
    }
    // INSERT INTO conversations ...
    if (/INSERT INTO conversations/i.test(s)) {
      const row = { id: params[0], user_id: 'anonymous', status: params[1] || 'active', intent: params[2] || 'greeting', satisfaction: null, is_transferred: 0, created_at: this._now(), updated_at: this._now() };
      this.data.conversations.push(row);
      this._save();
      return { changes: 1 };
    }
    // INSERT INTO messages ...
    if (/INSERT INTO messages/i.test(s)) {
      const id = this.data._seq.messages++;
      const row = { id, conversation_id: params[0], role: params[1], content: params[2], intent: params[3] || '', confidence: params[4] || 0, created_at: this._now() };
      this.data.messages.push(row);
      this._save();
      return { changes: 1 };
    }
    // UPDATE conversations SET ...
    if (/UPDATE conversations/i.test(s)) {
      let changes = 0;
      // Find which conversation to update
      const whereId = params[params.length - 1];
      for (const c of this.data.conversations) {
        if (c.id === whereId) {
          // Parse SET clause
          if (s.includes('is_transferred')) { c.is_transferred = 1; }
          if (s.includes('satisfaction')) { c.satisfaction = params[0]; }
          if (s.includes('status = ?')) { c.status = params[0]; }
          if (s.includes("status = 'active'") || s.includes("status = 'transferred'")) {
            // status is hardcoded in the SQL
            const m = s.match(/status\s*=\s*'(\w+)'/);
            if (m) c.status = m[1];
          }
          if (s.includes('intent = ?')) { c.intent = params[s.includes('satisfaction') ? 1 : 0]; }
          c.updated_at = this._now();
          changes++;
        }
      }
      this._save();
      return { changes };
    }
    // UPDATE faq SET ...
    if (/UPDATE faq/i.test(s)) {
      const id = Number(params[params.length - 1]);
      for (const f of this.data.faq) {
        if (f.id === id) {
          if (params[0] !== null && params[0] !== undefined) f.question = params[0];
          if (params[1] !== null && params[1] !== undefined) f.answer = params[1];
          if (params[2] !== null && params[2] !== undefined) f.keywords = params[2];
          if (params[3] !== null && params[3] !== undefined) f.category = params[3];
          f.updated_at = this._now();
          this._save();
          return { changes: 1 };
        }
      }
      return { changes: 0 };
    }
    // DELETE FROM faq WHERE id = ?
    if (/DELETE FROM faq/i.test(s)) {
      const id = Number(params[0]);
      const before = this.data.faq.length;
      this.data.faq = this.data.faq.filter(f => f.id !== id);
      this._save();
      return { changes: before - this.data.faq.length };
    }
    return { changes: 0 };
  }

  _execGet(sql, params) {
    const s = sql.trim();
    // SELECT COUNT(*) FROM conversations
    if (/SELECT COUNT\(\*\).*FROM conversations/i.test(s)) {
      let rows = this.data.conversations;
      if (s.includes('WHERE')) {
        if (s.includes("status = 'active'")) rows = rows.filter(r => r.status === 'active');
        if (s.includes("is_transferred = 1")) rows = rows.filter(r => r.is_transferred === 1);
        if (s.includes("status = 'closed'")) rows = rows.filter(r => r.status === 'closed');
        if (s.includes('satisfaction IS NOT NULL')) rows = rows.filter(r => r.satisfaction !== null);
      }
      return { c: rows.length };
    }
    // SELECT satisfaction, COUNT(*) ... GROUP BY satisfaction
    if (/SELECT satisfaction.*GROUP BY satisfaction/i.test(s)) {
      const map = {};
      for (const c of this.data.conversations) {
        if (c.satisfaction !== null) {
          map[c.satisfaction] = (map[c.satisfaction] || 0) + 1;
        }
      }
      return Object.entries(map).map(([k, v]) => ({ satisfaction: Number(k), count: v }));
    }
    return null;
  }

  _execAll(sql, params) {
    const s = sql.trim();

    // SELECT * FROM faq
    if (/SELECT \* FROM faq/i.test(s)) {
      let rows = [...this.data.faq];
      if (s.includes('WHERE category')) {
        rows = rows.filter(f => f.category === params[0]);
      }
      return rows.sort((a, b) => b.updated_at.localeCompare(a.updated_at));
    }

    // SELECT * FROM messages WHERE conversation_id = ?
    if (/SELECT \* FROM messages WHERE conversation_id/i.test(s)) {
      const convId = params[0];
      let rows = this.data.messages.filter(m => m.conversation_id === convId);
      if (s.includes('DESC')) rows.reverse();
      if (s.includes('LIMIT')) {
        const limitMatch = s.match(/LIMIT\s+(\d+)/i);
        if (limitMatch) rows = rows.slice(0, Number(limitMatch[1]));
      }
      return rows;
    }

    // Complex conversation query with last_user_message
    if (/SELECT c\.\*/i.test(s) && s.includes('last_user_message')) {
      let convs = [...this.data.conversations];
      // Apply status filter
      const hasWhere = s.includes('WHERE c.status = ?');
      if (hasWhere && params.length > 0) {
        convs = convs.filter(c => c.status === params[0]);
      }
      // Sort by updated_at DESC
      convs.sort((a, b) => b.updated_at.localeCompare(a.updated_at));
      // Add computed fields
      convs = convs.map(c => {
        const msgs = this.data.messages.filter(m => m.conversation_id === c.id);
        const userMsgs = msgs.filter(m => m.role === 'user');
        const lastMsg = userMsgs.length > 0 ? userMsgs[userMsgs.length - 1] : null;
        return { ...c, last_user_message: lastMsg ? lastMsg.content : '', message_count: msgs.length };
      });
      // Pagination
      const limitIdx = params.length - 2;
      const offsetIdx = params.length - 1;
      const limit = Number(params[limitIdx]) || 20;
      const offset = Number(params[offsetIdx]) || 0;
      return convs.slice(offset, offset + limit);
    }

    // SELECT intent, COUNT(*) FROM conversations GROUP BY intent
    if (/SELECT intent.*GROUP BY intent/i.test(s)) {
      const map = {};
      for (const c of this.data.conversations) {
        map[c.intent] = (map[c.intent] || 0) + 1;
      }
      return Object.entries(map).map(([intent, count]) => ({ intent, count })).sort((a, b) => b.count - a.count);
    }

    // Daily trend
    if (/DATE\(created_at\).*FROM conversations/i.test(s)) {
      const map = {};
      for (const c of this.data.conversations) {
        const date = c.created_at.slice(0, 10);
        map[date] = (map[date] || 0) + 1;
      }
      return Object.entries(map).map(([date, count]) => ({ date, count })).sort((a, b) => a.date.localeCompare(b.date));
    }

    return [];
  }

  _now() {
    return new Date().toISOString().replace('T', ' ').slice(0, 19);
  }
}

const db = new JsonDB(DB_PATH);

// ── Seed default FAQ data ───────────────────────────────
if (db.data.faq.length === 0) {
  const seedData = [
    ['你们支持7天无理由退货吗？', '支持的，请在收到商品7天内申请退款。商品需保持原包装和配件完整。', '退货,退款,7天,无理由,退换', 'refund'],
    ['运费由谁承担？', '非人为损坏的质量问题由商家承担运费；非质量问题的退换需买家承担运费。', '运费,承担,快递费', 'refund'],
    ['发货需要多长时间？', '正常情况下24小时内发货，48小时内会有物流更新。偏远地区可能需要额外1-2天。', '发货,时间,多久,快递', 'order'],
    ['支持哪些支付方式？', '支持微信支付、支付宝、银行卡（借记卡/信用卡）以及货到付款。', '支付,付款,怎么付,微信,支付宝', 'order'],
    ['如何查询物流信息？', '您可以在"我的订单"页面点击对应订单查看实时物流信息，也可以通过快递公司官网用运单号查询。', '物流,查询,快递,运单', 'order'],
    ['你们有实体店吗？', '目前我们只支持线上购买，全国均可配送。线上享受与实体店相同的售后保障。', '实体店,线下,门店', 'general'],
    ['可以修改订单地址吗？', '未发货前可以免费修改收货地址。请进入"我的订单"自行修改，或联系客服协助处理。', '修改,地址,订单', 'order'],
    ['退货地址在哪里？', '退货地址：广东省深圳市宝安区新安街道xxx号 warehouse，联系电话：400-xxx-xxxx。请使用顺丰或圆通寄回。', '退货地址,寄回,退回', 'refund'],
    ['产品保修期是多久？', '所有电子产品享受12个月官方保修，配件类6个月。保修期内非人为损坏免费维修或更换。', '保修,质保,warranty,维修', 'tech'],
    ['如何重置设备密码？', '请长按设备电源键10秒进行硬重置，然后按照屏幕提示重新设置密码。如仍无法解决请联系技术支持。', '重置,密码,忘记,解锁', 'tech'],
    ['支持分期付款吗？', '支持！我们与花呗、京东白条合作，订单满500元可享3/6/12期免息分期。', '分期,免息,花呗,白条', 'order'],
    ['如何申请发票？', '下单时可在结算页选择"开具发票"，支持电子发票（默认）和纸质发票。已下单的可在订单详情中补开。', '发票,开票,电子发票', 'order'],
  ];
  const insertFaq = db.prepare('INSERT INTO faq (question, answer, keywords, category) VALUES (?, ?, ?, ?)');
  for (const r of seedData) insertFaq.run(...r);
}

module.exports = db;
