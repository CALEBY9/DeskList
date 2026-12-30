'use strict';

/**
 * Main-process reminder evaluator & free WeChat Webhook/Push dispatcher.
 * Supports:
 * - pushplus   : PushPlus 推送加 (personal WeChat, free 200/day)
 * - wxpusher   : WxPusher 极简推送 SPT (personal WeChat, free open-source)
 * - wecom      : 企业微信群机器人 Webhook (official free unlimited)
 * - serverchan : Server酱 Turbo (personal WeChat, free 5/day)
 * - custom     : Generic JSON Webhook (Feishu / DingTalk / custom)
 */
const http = require('http');
const https = require('https');
const { URL } = require('url');
const Dates = require('../src/dates');
const Store = require('../src/store');

const CATCHUP_WINDOW_MS = 12 * 60 * 60 * 1000; // 12h wake-from-sleep catchup

function parseDueTimestampMs(dateStr, timeStr) {
  if (!dateStr || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return null;
  const [y, m, d] = dateStr.split('-').map(Number);
  const [hh, mm] = (timeStr && /^\d{2}:\d{2}$/.test(timeStr) ? timeStr : '09:00').split(':').map(Number);
  return new Date(y, m - 1, d, hh, mm, 0, 0).getTime();
}

/**
 * Pure function returning all active tasks whose reminder or snooze is currently due.
 */
function findDueReminders(state, nowMs) {
  if (!state || !Array.isArray(state.tasks)) return [];
  const now = Number.isFinite(nowMs) ? nowMs : Date.now();
  const due = [];

  for (const t of state.tasks) {
    if (!t || t.status !== 'active') continue;

    // 1. Snoozed reminder takes precedence
    if (Number.isFinite(Number(t.snoozeUntil)) && Number(t.snoozeUntil) > 0) {
      const snoozeMs = Number(t.snoozeUntil);
      const snoozeStamp = `snooze:${snoozeMs}`;
      if (now >= snoozeMs && t.remindedAt !== snoozeStamp) {
        due.push({ task: t, stamp: snoozeStamp, reason: 'snooze' });
      }
      continue;
    }

    // 2. Scheduled due reminder
    if (!t.date) continue;
    const offset =
      t.remindOffset !== undefined && t.remindOffset !== null && t.remindOffset !== ''
        ? Number(t.remindOffset)
        : t.remind
        ? 0
        : null;
    if (offset === null) continue;

    const dueMs = parseDueTimestampMs(t.date, t.time);
    if (!dueMs) continue;
    const triggerMs = dueMs - offset * 60000;
    const stamp = `${t.date} ${t.time || '09:00'}@${offset}`;

    if (now >= triggerMs && now - triggerMs <= CATCHUP_WINDOW_MS && t.remindedAt !== stamp) {
      due.push({ task: t, stamp, reason: 'scheduled' });
    }
  }
  return due;
}

function formatTaskSummary(task, listName) {
  const prio = (Store.PRIORITY_META[task.priority || 0] || Store.PRIORITY_META[0]).label;
  const dueText = task.date ? `${task.date}${task.time ? ' ' + task.time : ''}` : '未设定日期';
  const repText = task.repeat ? Dates.formatRepeatLabel(task.repeat) : '不重复';
  const remText = Dates.formatRemindLabel(task.remindOffset != null ? task.remindOffset : 0);
  const subDone = (task.subtasks || []).filter((s) => s.done).length;
  const subTotal = (task.subtasks || []).length;

  const lines = [
    `**任务**：${task.title}`,
    `**时间**：${dueText}（${remText}）`,
    `**清单**：${listName || '收集箱'} · **优先级**：${prio}`,
  ];
  if (task.repeat) lines.push(`**重复**：${repText}`);
  if (subTotal > 0) {
    lines.push(`**子任务**：${subDone}/${subTotal}`);
    for (const s of task.subtasks.slice(0, 6)) {
      lines.push(`- [${s.done ? 'x' : ' '}] ${s.title}`);
    }
  }
  if (task.notes) {
    lines.push(`**备注**：${String(task.notes).slice(0, 300)}`);
  }
  return {
    title: `DeskList 待办提醒：${task.title}`,
    markdown: lines.join('\n'),
    plain: lines.map((l) => l.replace(/\*\*/g, '')).join('\n'),
  };
}

/**
 * Builds the HTTP request descriptor for the chosen free WeChat notification channel.
 */
function buildWeChatRequest(channel, secret, task, listName) {
  const ch = String(channel || 'none').trim().toLowerCase();
  const key = String(secret || '').trim();
  if (ch === 'none' || !key) return null;

  const msg = formatTaskSummary(task, listName);

  if (ch === 'pushplus') {
    return {
      url: 'https://www.pushplus.plus/send',
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
      body: JSON.stringify({
        token: key,
        title: msg.title,
        content: msg.markdown,
        template: 'markdown',
      }),
    };
  }

  if (ch === 'wxpusher') {
    return {
      url: 'https://wxpusher.zjiecode.com/api/send/message/simple-push',
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
      body: JSON.stringify({
        content: msg.markdown,
        summary: msg.title.slice(0, 96),
        contentType: 3, // Markdown
        spt: key,
      }),
    };
  }

  if (ch === 'wecom') {
    const endpoint = /^https?:\/\//i.test(key)
      ? key
      : `https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=${encodeURIComponent(key)}`;
    return {
      url: endpoint,
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
      body: JSON.stringify({
        msgtype: 'markdown',
        markdown: {
          content: `### ${msg.title}\n${msg.markdown}`,
        },
      }),
    };
  }

  if (ch === 'serverchan') {
    const endpoint = /^https?:\/\//i.test(key)
      ? key
      : `https://sctapi.ftqq.com/${encodeURIComponent(key)}.send`;
    return {
      url: endpoint,
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
      body: JSON.stringify({
        title: msg.title.slice(0, 32),
        desp: msg.markdown,
      }),
    };
  }

  if (ch === 'custom') {
    if (!/^https?:\/\//i.test(key)) {
      throw new Error('自定义 Webhook 必须是 http:// 或 https:// 开头的完整 URL');
    }
    return {
      url: key,
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
      body: JSON.stringify({
        title: msg.title,
        content: msg.plain,
        markdown: msg.markdown,
        task: {
          id: task.id,
          title: task.title,
          date: task.date,
          time: task.time,
          list: listName || '收集箱',
          priority: task.priority || 0,
        },
        timestamp: new Date().toISOString(),
      }),
    };
  }

  return null;
}

function postJson(reqSpec, timeoutMs) {
  return new Promise((resolve) => {
    let parsed;
    try {
      parsed = new URL(reqSpec.url);
    } catch (err) {
      resolve({ ok: false, message: '推送地址格式无效' });
      return;
    }

    const transport = parsed.protocol === 'http:' ? http : https;
    const payloadBuf = Buffer.from(reqSpec.body, 'utf8');
    const req = transport.request(
      {
        hostname: parsed.hostname,
        port: parsed.port || (parsed.protocol === 'http:' ? 80 : 443),
        path: parsed.pathname + parsed.search,
        method: 'POST',
        headers: Object.assign({}, reqSpec.headers, {
          'Content-Length': payloadBuf.length,
        }),
        timeout: timeoutMs || 10000,
      },
      (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          const raw = Buffer.concat(chunks).toString('utf8');
          let ok = res.statusCode >= 200 && res.statusCode < 300;
          let detail = `HTTP ${res.statusCode}`;
          try {
            const j = JSON.parse(raw);
            if (typeof j.errcode === 'number') {
              ok = ok && j.errcode === 0;
              detail = j.errmsg || detail;
            } else if (typeof j.code === 'number') {
              // PushPlus returns 200, WxPusher returns 1000, ServerChan returns 0
              ok = ok && (j.code === 0 || j.code === 200 || j.code === 1000);
              detail = j.msg || j.message || detail;
            }
          } catch (_) {
            // Non-JSON 2xx response accepted for generic webhooks
          }
          resolve({ ok, statusCode: res.statusCode, message: ok ? '微信推送成功' : `推送失败：${detail}` });
        });
      }
    );

    req.on('timeout', () => {
      req.destroy();
      resolve({ ok: false, message: '推送超时，请检查网络连接' });
    });
    req.on('error', (err) => {
      resolve({ ok: false, message: `网络错误：${err.message}` });
    });
    req.write(payloadBuf);
    req.end();
  });
}

async function sendWeChatReminder(wechatCfg, task, listName) {
  const cfg = wechatCfg || {};
  let reqSpec;
  try {
    reqSpec = buildWeChatRequest(cfg.channel, cfg.secret, task, listName);
  } catch (err) {
    return { ok: false, skipped: false, message: err.message };
  }
  if (!reqSpec) {
    return { ok: false, skipped: true, message: '未开启微信推送或未填写密钥' };
  }
  const res = await postJson(reqSpec, 10000);
  return Object.assign({ skipped: false }, res);
}

module.exports = {
  parseDueTimestampMs,
  findDueReminders,
  formatTaskSummary,
  buildWeChatRequest,
  sendWeChatReminder,
};
