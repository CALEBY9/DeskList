(function () {
  'use strict';

  const API = window.desklistAPI || null;
  const params = new URLSearchParams(location.search);

  let items = [];
  let soundMode = 'once'; // 'once' | 'repeat' | 'mute'
  let repeatTimer = null;
  let audioCtx = null;

  const PRIO_COLORS = { 0: '#4772FA', 1: '#3B82F6', 2: '#F59E0B', 3: '#EF4444' };
  const PRIO_LABELS = { 0: '', 1: '低优先级', 2: '中优先级', 3: '高优先级' };

  function esc(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function playGentleChime() {
    if (soundMode === 'mute') return;
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      audioCtx = audioCtx || new AudioCtx();
      if (audioCtx.state === 'suspended') audioCtx.resume();
      const now = audioCtx.currentTime;
      const playTone = (freq, start, dur) => {
        const osc = audioCtx.createOscillator();
        const gain = audioCtx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, start);
        gain.gain.setValueAtTime(0.001, start);
        gain.gain.exponentialRampToValueAtTime(0.16, start + 0.03);
        gain.gain.exponentialRampToValueAtTime(0.0008, start + dur);
        osc.connect(gain);
        gain.connect(audioCtx.destination);
        osc.start(start);
        osc.stop(start + dur + 0.02);
      };
      // Pleasant C5 -> E5 -> G5 soft chime
      playTone(523.25, now, 0.28);
      playTone(659.25, now + 0.14, 0.34);
      playTone(783.99, now + 0.28, 0.48);
    } catch (_) {
      // Ignore WebAudio restrictions in headless environments
    }
  }

  function configureRepeatTimer() {
    clearInterval(repeatTimer);
    repeatTimer = null;
    if (soundMode === 'repeat' && items.length > 0) {
      repeatTimer = setInterval(() => {
        if (items.length > 0) playGentleChime();
      }, 120000);
    }
  }

  function render() {
    const listEl = document.getElementById('reminder-list');
    const cntEl = document.getElementById('head-count');
    if (cntEl) cntEl.textContent = `${items.length} 条`;
    if (!listEl) return;

    listEl.innerHTML = items.map((it) => {
      const pColor = PRIO_COLORS[it.priority || 0] || '#4772FA';
      const pLabel = PRIO_LABELS[it.priority || 0] || '';
      let wxBadge = '';
      if (it.wechatStatus === 'sent') {
        wxBadge = `<span class="wx-pill ok" title="已同步推送至微信">微信已推</span>`;
      } else if (it.wechatStatus === 'pending') {
        wxBadge = `<span class="wx-pill pending">微信推送中…</span>`;
      } else if (it.wechatStatus === 'error') {
        wxBadge = `<span class="wx-pill err" title="${esc(it.wechatMsg || '')}">微信失败</span>`;
      }

      const dueStr = [it.date, it.time].filter(Boolean).join(' ');
      return `
        <div class="item" style="--pcolor:${pColor}" data-rem-id="${esc(it.id)}">
          <div class="item-top">
            <div class="item-title">${esc(it.title)}</div>
            ${wxBadge}
          </div>
          <div class="meta">
            ${dueStr ? `<span class="meta-tag">${esc(dueStr)}</span>` : ''}
            <span class="meta-tag"><span class="ring" style="--c:${esc(it.listColor || '#4772FA')}"></span>${esc(it.listName || '收集箱')}</span>
            ${pLabel ? `<span class="meta-tag" style="color:${pColor};font-weight:600;">${pLabel}</span>` : ''}
            ${it.repeatLabel ? `<span class="meta-tag">重复：${esc(it.repeatLabel)}</span>` : ''}
          </div>
          ${it.notes ? `<div class="notes">${esc(it.notes.slice(0, 180))}</div>` : ''}
          <div class="actions">
            <button type="button" class="btn btn-ack" data-ack="${esc(it.id)}">已知晓</button>
            ${!it.isTest ? `<button type="button" class="btn btn-done" data-done="${esc(it.id)}">已完成</button>` : ''}
            ${!it.isTest ? `
              <select class="snooze-sel" data-snooze="${esc(it.id)}" aria-label="稍后提醒">
                <option value="">稍后提醒…</option>
                <option value="5">5 分钟后</option>
                <option value="15">15 分钟后</option>
                <option value="30">30 分钟后</option>
                <option value="60">1 小时后</option>
              </select>
            ` : ''}
          </div>
        </div>
      `;
    }).join('');

    listEl.querySelectorAll('[data-ack]').forEach((b) => {
      b.onclick = () => {
        if (API && API.ackReminder) API.ackReminder(b.dataset.ack);
      };
    });
    listEl.querySelectorAll('[data-done]').forEach((b) => {
      b.onclick = () => {
        if (API && API.completeReminder) API.completeReminder(b.dataset.done);
      };
    });
    listEl.querySelectorAll('[data-snooze]').forEach((sel) => {
      sel.onchange = () => {
        const mins = Number(sel.value);
        if (mins > 0 && API && API.snoozeReminder) {
          API.snoozeReminder(sel.dataset.snooze, mins);
        }
        sel.value = '';
      };
    });
  }

  const ackAllBtn = document.getElementById('btn-ack-all');
  if (ackAllBtn) {
    ackAllBtn.onclick = () => {
      if (API && API.ackAllReminders) API.ackAllReminders();
    };
  }

  // Preview mode for headless visual QA screenshot
  if (params.has('preview')) {
    document.body.classList.add('preview-bg');
    items = [
      {
        id: 'demo_1',
        title: '保养：宠粉日（紫桶 359+工时 59.9 *2+机油滤芯 14.9）',
        date: '2027-02-17',
        time: '08:00',
        listName: '生活项目',
        listColor: '#EF4444',
        priority: 3,
        notes: '上次保养公里数：2.2w km，下次保养 3.1w km',
        wechatStatus: 'sent',
      },
      {
        id: 'demo_2',
        title: '10.23 姐姐 生日',
        date: '2027-10-23',
        time: '10:30',
        listName: '社交关系',
        listColor: '#EAB308',
        priority: 2,
        repeatLabel: '每年',
        wechatStatus: 'sent',
      },
    ];
    render();
    return;
  }

  if (API && API.onReminderUpdate) {
    API.onReminderUpdate((payload) => {
      if (!payload) return;
      if (payload.theme) {
        document.documentElement.setAttribute('data-theme', payload.theme === 'dark' ? 'dark' : 'light');
      }
      soundMode = payload.soundMode || 'once';
      const hadCount = items.length;
      items = Array.isArray(payload.items) ? payload.items : [];
      render();
      if (payload.playSound && items.length > 0) {
        playGentleChime();
      } else if (hadCount === 0 && items.length > 0) {
        playGentleChime();
      }
      configureRepeatTimer();
    });
  }

  if (API && API.getReminderItems) {
    API.getReminderItems().then((payload) => {
      if (!payload) return;
      if (payload.theme) {
        document.documentElement.setAttribute('data-theme', payload.theme === 'dark' ? 'dark' : 'light');
      }
      soundMode = payload.soundMode || 'once';
      items = Array.isArray(payload.items) ? payload.items : [];
      render();
      if (items.length > 0) playGentleChime();
      configureRepeatTimer();
    }).catch(() => {});
  }
})();
