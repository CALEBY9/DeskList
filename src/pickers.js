(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
  root.DeskListPickers = api;
})(typeof globalThis !== 'undefined' ? globalThis : window, function () {
  'use strict';

  function esc(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  /**
   * TickTick-style Visual Schedule Picker Popover:
   * - Tabs: 日期 / 时间段
   * - Quick shortcuts: 今天 / 明天 / 下周(+7) / 今晚(20:00)
   * - Mini month calendar grid (Sun-Sat)
   * - Expandable rows: 时间, 提醒, 重复 (incl. custom N days/weeks/months/years)
   * - Confirm / Clear buttons
   */
  function openSchedulePicker(ctx) {
    const {
      anchor,
      initial,
      openPopover,
      closePopover,
      onApply,
      Dates,
      Icons,
    } = ctx;

    const today = Dates.todayStr();
    const draft = {
      mode: initial && initial.endDate ? 'range' : 'date',
      date: (initial && initial.date) || '',
      endDate: (initial && initial.endDate) || '',
      time: (initial && initial.time) || '',
      endTime: (initial && initial.endTime) || '',
      remindOffset: initial && initial.remindOffset !== undefined ? initial.remindOffset : (initial && initial.remind ? 0 : null),
      repeat: (initial && initial.repeat) || '',
    };

    const initDateObj = Dates.parseDate(draft.date) || new Date();
    let viewYear = initDateObj.getFullYear();
    let viewMonth = initDateObj.getMonth();
    let expandedRow = (ctx.initialSection || ''); // '' | 'time' | 'remind' | 'repeat'

    let customN = 2;
    let customUnit = 'days';
    if (draft.repeat && draft.repeat.startsWith('custom:')) {
      const p = draft.repeat.split(':');
      customN = Math.max(1, parseInt(p[1], 10) || 2);
      customUnit = p[2] || 'days';
    }

    function buildInnerHtml() {
      const firstOfMonth = new Date(viewYear, viewMonth, 1);
      const startOffset = firstOfMonth.getDay(); // Sunday = 0 (matches TickTick 日一二三四五六)
      const gridStart = new Date(viewYear, viewMonth, 1 - startOffset);

      let daysHtml = '';
      for (let i = 0; i < 42; i++) {
        const d = Dates.addDaysDate(gridStart, i);
        const ds = Dates.fmtDate(d);
        const isOut = d.getMonth() !== viewMonth;
        const isToday = ds === today;
        const isSel = ds === draft.date || (draft.mode === 'range' && ds === draft.endDate);
        const isRange = draft.mode === 'range' && draft.date && draft.endDate && ds > draft.date && ds < draft.endDate;
        daysHtml += `<button type="button" class="dt-day${isOut ? ' out' : ''}${isToday ? ' today' : ''}${isRange ? ' in-range' : ''}${isSel ? ' selected' : ''}" data-pick-day="${ds}">${d.getDate()}</button>`;
      }

      const timePresets = ['09:00', '12:00', '14:00', '18:00', '20:00', '22:00'];
      const timeLabel = draft.time
        ? (draft.mode === 'range' && draft.endTime ? `${draft.time} - ${draft.endTime}` : draft.time)
        : '';
      const remindLabel = draft.remindOffset !== null ? Dates.formatRemindLabel(draft.remindOffset) : '';
      const repeatLabel = draft.repeat ? Dates.formatRepeatLabel(draft.repeat) : '';

      const timePanel = expandedRow === 'time' ? `
        <div class="dt-subpanel">
          <div style="display:flex;gap:6px;align-items:center;">
            <input type="time" id="dt-time-input" value="${esc(draft.time)}" style="flex:1;padding:5px 7px;border-radius:7px;border:1px solid var(--border-input);background:var(--bg-input);font-size:12px;" />
            ${draft.mode === 'range' ? `<span style="color:var(--text-muted);">-</span><input type="time" id="dt-endtime-input" value="${esc(draft.endTime)}" style="flex:1;padding:5px 7px;border-radius:7px;border:1px solid var(--border-input);background:var(--bg-input);font-size:12px;" />` : ''}
            ${draft.time ? `<button type="button" class="dt-preset-btn" id="dt-clear-time">清除</button>` : ''}
          </div>
          <div class="dt-time-presets">
            ${timePresets.map((t) => `<button type="button" class="dt-preset-btn${draft.time === t ? ' active' : ''}" data-preset-time="${t}">${t}</button>`).join('')}
          </div>
        </div>
      ` : '';

      const remindPanel = expandedRow === 'remind' ? `
        <div class="dt-subpanel">
          <div class="dt-opt-list">
            ${Dates.REMIND_OPTIONS.map((opt) => {
              const active = (opt.value === null && draft.remindOffset === null) || (opt.value !== null && Number(draft.remindOffset) === opt.value);
              return `<button type="button" class="dt-opt-item${active ? ' active' : ''}" data-pick-remind="${opt.value === null ? '' : opt.value}">
                <span>${esc(opt.label)}</span>${active ? Icons.svg('check', 13) : ''}
              </button>`;
            }).join('')}
          </div>
        </div>
      ` : '';

      const repeatOpts = [
        { v: '', l: '不重复' },
        { v: 'daily', l: '每天' },
        { v: 'weekly', l: '每周' },
        { v: 'monthly', l: '每月' },
        { v: 'yearly', l: '每年' },
        { v: 'weekdays', l: '每个工作日（周一至周五）' },
      ];
      const repeatPanel = expandedRow === 'repeat' ? `
        <div class="dt-subpanel">
          <div class="dt-opt-list">
            ${repeatOpts.map((opt) => {
              const active = draft.repeat === opt.v;
              return `<button type="button" class="dt-opt-item${active ? ' active' : ''}" data-pick-repeat="${opt.v}">
                <span>${esc(opt.l)}</span>${active ? Icons.svg('check', 13) : ''}
              </button>`;
            }).join('')}
          </div>
          <div class="dt-custom-repeat">
            <span>自定义: 每</span>
            <input type="number" id="dt-custom-n" min="1" max="365" value="${customN}" />
            <select id="dt-custom-unit">
              <option value="days"${customUnit === 'days' ? ' selected' : ''}>天</option>
              <option value="weeks"${customUnit === 'weeks' ? ' selected' : ''}>周</option>
              <option value="months"${customUnit === 'months' ? ' selected' : ''}>个月</option>
              <option value="years"${customUnit === 'years' ? ' selected' : ''}>年</option>
            </select>
            <button type="button" class="dt-preset-btn" id="dt-custom-apply">应用</button>
          </div>
        </div>
      ` : '';

      return `
        <div class="dt-picker">
          <div class="dt-tabs">
            <button type="button" class="${draft.mode === 'date' ? 'active' : ''}" data-dt-tab="date">日期</button>
            <button type="button" class="${draft.mode === 'range' ? 'active' : ''}" data-dt-tab="range">时间段</button>
          </div>

          <div class="dt-quick-icons">
            <button type="button" class="dt-qico-btn" data-dt-quick="today" title="今天">${Icons.svg('sun', 17)}<span>今天</span></button>
            <button type="button" class="dt-qico-btn" data-dt-quick="tomorrow" title="明天">${Icons.svg('sunrise', 17)}<span>明天</span></button>
            <button type="button" class="dt-qico-btn" data-dt-quick="next7" title="7天后">${Icons.svg('calPlus7', 17)}<span>下周</span></button>
            <button type="button" class="dt-qico-btn" data-dt-quick="tonight" title="今晚 20:00">${Icons.svg('moon', 17)}<span>今晚</span></button>
          </div>

          ${draft.mode === 'range' ? `
            <div class="dt-range-bar">
              <span>开始: <strong>${esc(draft.date || '未选')}</strong></span>
              <span>结束: <strong>${esc(draft.endDate || '再点一天')}</strong></span>
            </div>
          ` : ''}

          <div class="dt-cal-head">
            <span class="dt-cal-month">${viewYear}年${viewMonth + 1}月</span>
            <div class="dt-cal-nav">
              <button type="button" id="dt-prev-m" aria-label="上月">${Icons.svg('chevronLeft', 14)}</button>
              <button type="button" id="dt-go-today" title="回到本月" aria-label="回到本月" style="font-size:10px;">○</button>
              <button type="button" id="dt-next-m" aria-label="下月">${Icons.svg('chevronRight', 14)}</button>
            </div>
          </div>

          <div class="dt-cal-wd"><span>日</span><span>一</span><span>二</span><span>三</span><span>四</span><span>五</span><span>六</span></div>
          <div class="dt-cal-days">${daysHtml}</div>

          <div class="dt-rows">
            <button type="button" class="dt-row-btn${expandedRow === 'time' ? ' open' : ''}${timeLabel ? ' has-val' : ''}" data-dt-expand="time">
              ${Icons.svg('clock', 15)}<span>时间</span>
              <span class="dt-row-val">${esc(timeLabel || '')}</span>
              ${Icons.svg(expandedRow === 'time' ? 'chevronDown' : 'chevronRight', 13)}
            </button>
            ${timePanel}

            <button type="button" class="dt-row-btn${expandedRow === 'remind' ? ' open' : ''}${remindLabel ? ' has-val' : ''}" data-dt-expand="remind">
              ${Icons.svg('alarm', 15)}<span>提醒</span>
              <span class="dt-row-val">${esc(remindLabel || '')}</span>
              ${Icons.svg(expandedRow === 'remind' ? 'chevronDown' : 'chevronRight', 13)}
            </button>
            ${remindPanel}

            <button type="button" class="dt-row-btn${expandedRow === 'repeat' ? ' open' : ''}${repeatLabel ? ' has-val' : ''}" data-dt-expand="repeat">
              ${Icons.svg('repeat', 15)}<span>重复</span>
              <span class="dt-row-val">${esc(repeatLabel || '')}</span>
              ${Icons.svg(expandedRow === 'repeat' ? 'chevronDown' : 'chevronRight', 13)}
            </button>
            ${repeatPanel}
          </div>

          <div class="dt-actions">
            <button type="button" class="btn btn-primary" id="dt-confirm">确定</button>
            <button type="button" class="btn btn-secondary" id="dt-clear">清除</button>
          </div>
        </div>
      `;
    }

    let popEl = null;
    function rerender() {
      if (!popEl) return;
      popEl.innerHTML = buildInnerHtml();
      // Keep popover inside viewport vertically after subpanel expands
      const rect = popEl.getBoundingClientRect();
      if (rect.bottom > window.innerHeight - 10) {
        popEl.style.top = `${Math.max(10, window.innerHeight - rect.height - 10)}px`;
      }
      bindEvents();
    }

    function bindEvents() {
      popEl.querySelectorAll('[data-dt-tab]').forEach((b) => {
        b.onclick = () => {
          draft.mode = b.dataset.dtTab;
          if (draft.mode === 'date') { draft.endDate = ''; draft.endTime = ''; }
          else if (!draft.date) draft.date = today;
          rerender();
        };
      });

      popEl.querySelectorAll('[data-dt-quick]').forEach((b) => {
        b.onclick = () => {
          const kind = b.dataset.dtQuick;
          if (kind === 'today') draft.date = today;
          else if (kind === 'tomorrow') draft.date = Dates.addDaysStr(today, 1);
          else if (kind === 'next7') draft.date = Dates.addDaysStr(today, 7);
          else if (kind === 'tonight') { draft.date = today; draft.time = '20:00'; if (draft.remindOffset === null) draft.remindOffset = 0; }
          const d = Dates.parseDate(draft.date);
          if (d) { viewYear = d.getFullYear(); viewMonth = d.getMonth(); }
          rerender();
        };
      });

      const prevM = popEl.querySelector('#dt-prev-m');
      const nextM = popEl.querySelector('#dt-next-m');
      const goToday = popEl.querySelector('#dt-go-today');
      if (prevM) prevM.onclick = () => { viewMonth--; if (viewMonth < 0) { viewMonth = 11; viewYear--; } rerender(); };
      if (nextM) nextM.onclick = () => { viewMonth++; if (viewMonth > 11) { viewMonth = 0; viewYear++; } rerender(); };
      if (goToday) goToday.onclick = () => { const n = new Date(); viewYear = n.getFullYear(); viewMonth = n.getMonth(); draft.date = today; rerender(); };

      popEl.querySelectorAll('[data-pick-day]').forEach((b) => {
        b.onclick = () => {
          const ds = b.dataset.pickDay;
          if (draft.mode === 'range') {
            if (!draft.date || (draft.date && draft.endDate)) {
              draft.date = ds;
              draft.endDate = '';
            } else if (ds < draft.date) {
              draft.endDate = draft.date;
              draft.date = ds;
            } else if (ds === draft.date) {
              draft.endDate = '';
            } else {
              draft.endDate = ds;
            }
          } else {
            draft.date = ds;
          }
          const d = Dates.parseDate(ds);
          if (d) { viewYear = d.getFullYear(); viewMonth = d.getMonth(); }
          rerender();
        };
      });

      popEl.querySelectorAll('[data-dt-expand]').forEach((b) => {
        b.onclick = () => {
          const sec = b.dataset.dtExpand;
          expandedRow = expandedRow === sec ? '' : sec;
          rerender();
        };
      });

      const tInp = popEl.querySelector('#dt-time-input');
      if (tInp) {
        tInp.onchange = () => {
          draft.time = tInp.value;
          if (draft.time && !draft.date) draft.date = today;
          if (draft.time && draft.remindOffset === null) draft.remindOffset = 0;
          rerender();
        };
      }
      const etInp = popEl.querySelector('#dt-endtime-input');
      if (etInp) etInp.onchange = () => { draft.endTime = etInp.value; };

      const clrTime = popEl.querySelector('#dt-clear-time');
      if (clrTime) clrTime.onclick = () => { draft.time = ''; draft.endTime = ''; rerender(); };

      popEl.querySelectorAll('[data-preset-time]').forEach((b) => {
        b.onclick = () => {
          draft.time = b.dataset.presetTime;
          if (!draft.date) draft.date = today;
          if (draft.remindOffset === null) draft.remindOffset = 0;
          rerender();
        };
      });

      popEl.querySelectorAll('[data-pick-remind]').forEach((b) => {
        b.onclick = () => {
          const raw = b.dataset.pickRemind;
          draft.remindOffset = raw === '' ? null : Number(raw);
          if (draft.remindOffset !== null && !draft.date) draft.date = today;
          expandedRow = '';
          rerender();
        };
      });

      popEl.querySelectorAll('[data-pick-repeat]').forEach((b) => {
        b.onclick = () => {
          draft.repeat = b.dataset.pickRepeat;
          if (draft.repeat && !draft.date) draft.date = today;
          expandedRow = '';
          rerender();
        };
      });

      const customApply = popEl.querySelector('#dt-custom-apply');
      if (customApply) {
        customApply.onclick = () => {
          const nEl = popEl.querySelector('#dt-custom-n');
          const uEl = popEl.querySelector('#dt-custom-unit');
          customN = Math.max(1, parseInt(nEl && nEl.value, 10) || 1);
          customUnit = (uEl && uEl.value) || 'days';
          draft.repeat = `custom:${customN}:${customUnit}`;
          if (!draft.date) draft.date = today;
          expandedRow = '';
          rerender();
        };
      }

      popEl.querySelector('#dt-confirm').onclick = () => {
        const finalDate = draft.date || ((draft.time || draft.repeat || draft.remindOffset !== null) ? today : '');
        onApply({
          date: finalDate,
          endDate: draft.mode === 'range' ? draft.endDate : '',
          time: draft.time,
          endTime: draft.mode === 'range' ? draft.endTime : '',
          remind: draft.remindOffset !== null,
          remindOffset: draft.remindOffset,
          repeat: draft.repeat,
        });
        closePopover();
      };

      popEl.querySelector('#dt-clear').onclick = () => {
        onApply({
          date: '',
          endDate: '',
          time: '',
          endTime: '',
          remind: false,
          remindOffset: null,
          repeat: '',
        });
        closePopover();
      };
    }

    openPopover(anchor, buildInnerHtml(), (pop) => {
      popEl = pop;
      bindEvents();
    });
  }

  /**
   * Quick-Add `∨` Dropdown: Priority, List, Tags, Notes prefill, and External Batch Import entry.
   */
  function openQuickAddOptions(ctx) {
    const {
      anchor,
      state,
      draft,
      Store,
      Icons,
      openPopover,
      closePopover,
      onChange,
      onOpenImport,
    } = ctx;

    const allLists = [{ id: 'inbox', name: '收集箱', color: '#4772FA' }].concat(state.lists);

    function renderHtml() {
      return `
        <div class="qa-opts-pop">
          <div>
            <div class="pop-section-title" style="padding:0 0 5px;">优先级</div>
            <div class="qa-prio-row">
              ${[0, 1, 2, 3].map((p) => `
                <button type="button" class="qa-prio-btn${(draft.priority || 0) === p ? ' active' : ''}" data-qa-prio="${p}" style="color:${Store.PRIORITY_META[p].color}">
                  ${Icons.svg('flag', 12)}<span>${p === 0 ? '无' : Store.PRIORITY_META[p].short}</span>
                </button>
              `).join('')}
            </div>
          </div>

          <div>
            <div class="pop-section-title" style="padding:0 0 5px;">所属清单</div>
            <div class="qa-chips-wrap">
              ${allLists.map((l) => `
                <button type="button" class="qa-pill${draft.listId === l.id ? ' active' : ''}" data-qa-list="${esc(l.id)}">
                  <span class="ring-dot" style="--c:${esc(l.color)}"></span><span>${esc(l.name)}</span>
                </button>
              `).join('')}
            </div>
          </div>

          <div>
            <div class="pop-section-title" style="padding:0 0 5px;">标签</div>
            <div class="qa-chips-wrap">
              ${state.tags.map((tg) => {
                const on = (draft.tagIds || []).includes(tg.id);
                return `<button type="button" class="qa-pill${on ? ' active' : ''}" data-qa-tag="${esc(tg.id)}">
                  <span class="solid-dot" style="--c:${esc(tg.color)}"></span><span>${esc(tg.name)}</span>
                </button>`;
              }).join('')}
            </div>
          </div>

          <div>
            <div class="pop-section-title" style="padding:0 0 5px;">备注（可选）</div>
            <input type="text" id="qa-notes-inp" value="${esc(draft.notes || '')}" placeholder="顺手补充一条备注..." style="width:100%;padding:6px 8px;border-radius:7px;border:1px solid var(--border-input);background:var(--bg-input);font-size:12px;" />
          </div>

          <div class="pop-sep" style="margin:0;"></div>

          <button type="button" class="pop-item" id="qa-open-import" style="color:var(--accent-text);font-weight:500;">
            ${Icons.svg('upload', 14)}<span>从文本 / 滴答 CSV / ICS 批量导入…</span>
          </button>
        </div>
      `;
    }

    let popEl = null;
    function bind() {
      popEl.querySelectorAll('[data-qa-prio]').forEach((b) => {
        b.onclick = () => {
          draft.priority = Number(b.dataset.qaPrio);
          onChange();
          popEl.innerHTML = renderHtml();
          bind();
        };
      });
      popEl.querySelectorAll('[data-qa-list]').forEach((b) => {
        b.onclick = () => {
          draft.listId = draft.listId === b.dataset.qaList ? '' : b.dataset.qaList;
          onChange();
          popEl.innerHTML = renderHtml();
          bind();
        };
      });
      popEl.querySelectorAll('[data-qa-tag]').forEach((b) => {
        b.onclick = () => {
          const id = b.dataset.qaTag;
          draft.tagIds = draft.tagIds || [];
          if (draft.tagIds.includes(id)) draft.tagIds = draft.tagIds.filter((x) => x !== id);
          else draft.tagIds.push(id);
          onChange();
          popEl.innerHTML = renderHtml();
          bind();
        };
      });
      const nInp = popEl.querySelector('#qa-notes-inp');
      if (nInp) nInp.oninput = () => { draft.notes = nInp.value; onChange(); };
      const impBtn = popEl.querySelector('#qa-open-import');
      if (impBtn) impBtn.onclick = () => { closePopover(); onOpenImport(); };
    }

    openPopover(anchor, renderHtml(), (pop) => {
      popEl = pop;
      bind();
    });
  }

  /**
   * Multi-Source Importer Modal:
   * - Tab 1: Text / Markdown / Clipboard batch import with live preview
   * - Tab 2: File import (TickTick CSV, DeskList CSV, .ics Calendar, JSON, .md/.txt)
   */
  function openImportModal(ctx) {
    const {
      state,
      defaultListId,
      openModal,
      closeModal,
      onImported,
      toast,
      Dates,
      Store,
      Importers,
      Icons,
    } = ctx;

    let tab = 'text'; // 'text' | 'file'
    let rawText = '';
    let fileInfo = '';
    let fileDrafts = [];
    let fileJsonPayload = null;
    let targetListId = defaultListId || 'inbox';
    let targetDate = '';

    const allLists = [{ id: 'inbox', name: '收集箱', color: '#4772FA' }].concat(state.lists);

    function computeTextDrafts() {
      if (!rawText.trim()) return [];
      return Importers.previewFromPlainText(rawText, {
        lists: state.lists,
        defaultDate: targetDate,
      });
    }

    function renderPreviewRows(drafts) {
      if (!drafts.length) {
        return `<div style="padding:14px;text-align:center;color:var(--text-muted);font-size:12px;">暂无可导入预览，请输入或选择文件</div>`;
      }
      const rows = drafts.slice(0, 40).map((d) => {
        const meta = [];
        if (d.listName) meta.push(d.listName);
        if (d.date) meta.push(Dates.formatRelativeDate(d.date) + (d.time ? ' ' + d.time : ''));
        if (d.repeat) meta.push(Dates.formatRepeatLabel(d.repeat));
        if (d.subtasks && d.subtasks.length) meta.push(`子任务 ${d.subtasks.length}`);
        return `
          <div class="import-prev-row">
            <span class="solid-dot" style="--c:${d.priority ? Store.PRIORITY_META[d.priority].color : '#9CA3AF'}"></span>
            <span class="import-prev-title">${esc(d.title)}</span>
            <span class="import-prev-meta">${esc(meta.join(' · ') || '收集箱')}</span>
          </div>
        `;
      }).join('');
      const more = drafts.length > 40 ? `<div style="text-align:center;font-size:11px;color:var(--text-muted);padding:4px;">还有 ${drafts.length - 40} 条任务未展开</div>` : '';
      return rows + more;
    }

    function mountModal() {
      const textDrafts = tab === 'text' ? computeTextDrafts() : [];
      const activeCount = tab === 'text' ? textDrafts.length : (fileJsonPayload ? (fileJsonPayload.count || 0) : fileDrafts.length);

      const bodyHtml = `
        <div class="seg-ctrl" style="align-self:flex-start;">
          <button type="button" class="${tab === 'text' ? 'active' : ''}" data-imp-tab="text">${Icons.svg('clipboard', 13)} 文本 / 剪贴板批量导入</button>
          <button type="button" class="${tab === 'file' ? 'active' : ''}" data-imp-tab="file">${Icons.svg('fileText', 13)} 滴答 CSV / 日历 ICS / JSON 文件</button>
        </div>

        ${tab === 'text' ? `
          <div style="display:flex;flex-direction:column;gap:8px;">
            <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">
              <span style="font-size:12px;color:var(--text-secondary);">每行一条任务；支持 Markdown <code>- [ ]</code>、缩进子任务及自然语言（日期/时间/#标签/!优先级/~清单/重复）</span>
              <div style="display:flex;gap:6px;flex:none;">
                <button type="button" class="btn btn-secondary" id="imp-paste-btn" style="padding:4px 10px;font-size:12px;">粘贴剪贴板</button>
                <button type="button" class="btn btn-secondary" id="imp-sample-btn" style="padding:4px 10px;font-size:12px;">填入示例</button>
              </div>
            </div>
            <textarea id="imp-textarea" class="import-textarea" placeholder="- [ ] 明天 10:00 无人机充电 !高 ~生活项目 每周&#10;  - 检查电池电量&#10;  - 收纳桨叶&#10;- [ ] 后天 14:30 提交月度总结 #重要 ~工作项目">${esc(rawText)}</textarea>
          </div>
        ` : `
          <div class="import-dropzone" id="imp-dropzone">
            ${Icons.svg('upload', 24)}
            <div style="font-weight:600;font-size:13.5px;">点击选择文件，或将文件拖放到此处</div>
            <div style="font-size:12px;color:var(--text-muted);">支持：滴答清单官方备份 <code>.csv</code>、通用 <code>.csv</code>、日历 <code>.ics</code>、<code>.json</code> 备份、<code>.md / .txt</code></div>
            ${fileInfo ? `<div style="margin-top:4px;font-size:12px;color:var(--accent-text);font-weight:500;">${esc(fileInfo)}</div>` : ''}
            <input type="file" id="imp-file-input" accept=".csv,.ics,.json,.txt,.md,text/csv,text/calendar,application/json,text/plain" style="display:none;" />
          </div>
        `}

        <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;">
          <label style="font-size:12px;color:var(--text-secondary);display:flex;flex-direction:column;gap:4px;">默认归入清单（未指定时）
            <select id="imp-def-list" style="padding:6px 8px;border-radius:7px;border:1px solid var(--border-input);background:var(--bg-input);">
              ${allLists.map((l) => `<option value="${esc(l.id)}"${targetListId === l.id ? ' selected' : ''}>${esc(l.name)}</option>`).join('')}
            </select>
          </label>
          <label style="font-size:12px;color:var(--text-secondary);display:flex;flex-direction:column;gap:4px;">默认截止日期（未指定时，可选）
            <input type="date" id="imp-def-date" value="${esc(targetDate)}" style="padding:5px 8px;border-radius:7px;border:1px solid var(--border-input);background:var(--bg-input);" />
          </label>
        </div>

        <div>
          <div style="display:flex;justify-content:space-between;font-size:12px;color:var(--text-secondary);margin-bottom:5px;">
            <span>解析预览（自动按「标题 + 日期」去重）</span>
            <strong id="imp-count-label" style="color:var(--accent-text);">已识别 ${activeCount} 条</strong>
          </div>
          <div class="import-preview-box" id="imp-preview-box">
            ${tab === 'text' ? renderPreviewRows(textDrafts) : renderPreviewRows(fileDrafts)}
          </div>
        </div>
      `;

      const footHtml = `
        <button type="button" class="btn btn-secondary" id="imp-cancel">取消</button>
        <button type="button" class="btn btn-primary" id="imp-commit"${activeCount === 0 ? ' disabled' : ''}>确认导入 (${activeCount})</button>
      `;

      openModal('导入任务 / 其他信息导入', bodyHtml, footHtml, (layer) => {
        const modalEl = layer.querySelector('.modal');
        if (modalEl) modalEl.classList.add('modal-wide');

        layer.querySelectorAll('[data-imp-tab]').forEach((b) => {
          b.onclick = () => { tab = b.dataset.impTab; mountModal(); };
        });

        layer.querySelector('#imp-def-list').onchange = (e) => { targetListId = e.target.value; };
        layer.querySelector('#imp-def-date').onchange = (e) => {
          targetDate = e.target.value;
          if (tab === 'text') updateTextPreview(layer);
        };

        if (tab === 'text') {
          const ta = layer.querySelector('#imp-textarea');
          ta.oninput = () => { rawText = ta.value; updateTextPreview(layer); };
          layer.querySelector('#imp-paste-btn').onclick = async () => {
            try {
              const clip = await navigator.clipboard.readText();
              if (clip) { rawText = clip; ta.value = clip; updateTextPreview(layer); toast('已从剪贴板读取'); }
              else toast('剪贴板为空');
            } catch (_) {
              toast('请直接在输入框内按 Ctrl+V 粘贴');
              ta.focus();
            }
          };
          layer.querySelector('#imp-sample-btn').onclick = () => {
            rawText = [
              '- [ ] 明天 10:00 无人机充电 !高 ~生活项目 每周',
              '  - 检查电池电量',
              '  - 收纳备用桨叶',
              '- [ ] 后天 14:30 保养预约与材料核对 #紧急 ~日常事务',
              '- [x] 停车缴费 ~生活项目',
            ].join('\n');
            ta.value = rawText;
            updateTextPreview(layer);
          };
        } else {
          const dz = layer.querySelector('#imp-dropzone');
          const fi = layer.querySelector('#imp-file-input');
          const handleFile = (file) => {
            if (!file) return;
            const reader = new FileReader();
            reader.onload = () => {
              const content = String(reader.result || '');
              const name = file.name.toLowerCase();
              fileJsonPayload = null;
              fileDrafts = [];
              try {
                if (name.endsWith('.json') || content.trim().startsWith('{') || content.trim().startsWith('[')) {
                  const parsed = JSON.parse(content);
                  const src = parsed && !Array.isArray(parsed) && parsed.data ? parsed.data : parsed;
                  const arr = Array.isArray(src) ? src : (src.tasks || src.todos || []);
                  fileJsonPayload = { raw: parsed, count: arr.length };
                  fileDrafts = arr.map((t) => ({ title: t.title || '(无标题)', date: t.date || '', time: t.time || '', priority: t.priority || 0 }));
                  fileInfo = `已载入 JSON：${file.name}（${arr.length} 条记录）`;
                } else if (name.endsWith('.ics') || /BEGIN:VCALENDAR/i.test(content)) {
                  fileDrafts = Importers.previewFromICS(content);
                  fileInfo = `已解析 ICS 日历：${file.name}（${fileDrafts.length} 条日程）`;
                } else if (name.endsWith('.csv')) {
                  fileDrafts = Importers.previewFromCSV(content);
                  fileInfo = `已解析 CSV：${file.name}（${fileDrafts.length} 条任务）`;
                } else {
                  fileDrafts = Importers.previewFromPlainText(content, { lists: state.lists, defaultDate: targetDate });
                  fileInfo = `已解析文本：${file.name}（${fileDrafts.length} 条任务）`;
                }
              } catch (err) {
                fileInfo = `解析失败：${err.message}`;
                toast(fileInfo);
              }
              mountModal();
            };
            reader.readAsText(file);
          };

          dz.onclick = () => fi.click();
          fi.onchange = (e) => handleFile(e.target.files && e.target.files[0]);
          dz.ondragover = (e) => { e.preventDefault(); dz.classList.add('drag-over'); };
          dz.ondragleave = () => dz.classList.remove('drag-over');
          dz.ondrop = (e) => { e.preventDefault(); dz.classList.remove('drag-over'); handleFile(e.dataTransfer.files && e.dataTransfer.files[0]); };
        }

        layer.querySelector('#imp-cancel').onclick = closeModal;
        layer.querySelector('#imp-commit').onclick = () => {
          try {
            let res;
            if (tab === 'text') {
              const drafts = computeTextDrafts();
              if (!drafts.length) { toast('没有可导入的内容'); return; }
              res = Importers.commitImportedDrafts(state, drafts, { defaultListId: targetListId, defaultDate: targetDate });
            } else if (fileJsonPayload) {
              res = Store.importFromJSON(state, fileJsonPayload.raw);
            } else {
              if (!fileDrafts.length) { toast('请先选择有效文件'); return; }
              res = Importers.commitImportedDrafts(state, fileDrafts, { defaultListId: targetListId, defaultDate: targetDate });
            }
            closeModal();
            onImported(res);
          } catch (err) {
            toast('导入失败：' + (err.message || '格式异常'));
          }
        };
      });
    }

    function updateTextPreview(layer) {
      const drafts = computeTextDrafts();
      const box = layer.querySelector('#imp-preview-box');
      const cnt = layer.querySelector('#imp-count-label');
      const btn = layer.querySelector('#imp-commit');
      if (box) box.innerHTML = renderPreviewRows(drafts);
      if (cnt) cnt.textContent = `已识别 ${drafts.length} 条`;
      if (btn) {
        btn.textContent = `确认导入 (${drafts.length})`;
        btn.disabled = drafts.length === 0;
      }
    }

    mountModal();
  }

  return {
    openSchedulePicker,
    openQuickAddOptions,
    openImportModal,
  };
});
