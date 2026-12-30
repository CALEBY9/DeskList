(function (root, factory) {
  let Dates = root.DeskListDates;
  let Parser = root.DeskListParser;
  let Store = root.DeskListStore;
  if (!Dates && typeof require === 'function') Dates = require('./dates');
  if (!Parser && typeof require === 'function') Parser = require('./parser');
  if (!Store && typeof require === 'function') Store = require('./store');
  const api = factory(Dates, Parser, Store);
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
  root.DeskListImporters = api;
})(typeof globalThis !== 'undefined' ? globalThis : window, function (Dates, Parser, Store) {
  'use strict';

  /**
   * RFC 4180 compliant CSV parser (handles quoted fields, escaped quotes, and embedded newlines).
   */
  function parseCSV(text) {
    const src = String(text || '').replace(/^\uFEFF/, '');
    const rows = [];
    let row = [];
    let field = '';
    let inQuotes = false;

    for (let i = 0; i < src.length; i++) {
      const ch = src[i];
      if (inQuotes) {
        if (ch === '"') {
          if (src[i + 1] === '"') {
            field += '"';
            i++;
          } else {
            inQuotes = false;
          }
        } else {
          field += ch;
        }
      } else if (ch === '"') {
        inQuotes = true;
      } else if (ch === ',') {
        row.push(field);
        field = '';
      } else if (ch === '\r') {
        if (src[i + 1] === '\n') i++;
        row.push(field);
        rows.push(row);
        row = [];
        field = '';
      } else if (ch === '\n') {
        row.push(field);
        rows.push(row);
        row = [];
        field = '';
      } else {
        field += ch;
      }
    }
    if (field.length > 0 || row.length > 0) {
      row.push(field);
      rows.push(row);
    }
    return rows.filter((r) => r.some((cell) => String(cell || '').trim() !== ''));
  }

  function extractDateAndTime(raw, isAllDay) {
    const s = String(raw || '').trim();
    if (!s) return { date: '', time: '' };
    // ISO timestamp with explicit timezone offset (+0000, +08:00, Z): convert to local timezone accurately
    if (/\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2})?(?:Z|[+-]\d{2}:?\d{2})$/.test(s)) {
      const normalized = s.replace(/([+-]\d{2})(\d{2})$/, '$1:$2');
      const d = new Date(normalized);
      if (!isNaN(d.getTime())) {
        const date = Dates.fmtDate(d);
        const hhmm = `${Dates.pad2(d.getHours())}:${Dates.pad2(d.getMinutes())}`;
        return { date, time: isAllDay ? '' : (hhmm === '00:00' ? '' : hhmm) };
      }
    }
    // Plain local YYYY-MM-DD HH:MM or YYYY/MM/DD
    const m = s.match(/(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:[T\s](\d{1,2}):(\d{2}))?/);
    if (m) {
      const date = `${m[1]}-${Dates.pad2(Number(m[2]))}-${Dates.pad2(Number(m[3]))}`;
      const time = !isAllDay && m[4] ? `${Dates.pad2(Number(m[4]))}:${m[5]}` : '';
      return { date, time: time === '00:00' && /T00:00:00/.test(s) ? '' : time };
    }
    // ICS format: YYYYMMDD or YYYYMMDDTHHMMSS(Z)
    const ics = s.match(/^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2}))?/);
    if (ics) {
      return {
        date: `${ics[1]}-${ics[2]}-${ics[3]}`,
        time: !isAllDay && ics[4] ? `${ics[4]}:${ics[5]}` : '',
      };
    }
    return { date: '', time: '' };
  }

  function parseTickTickReminder(rawReminder, isAllDay) {
    const s = String(rawReminder || '').trim();
    if (!s) return { remind: false, remindOffset: null, allDayTime: '' };
    // Negative offset before due time: TRIGGER:-PT15M, TRIGGER:-PT1H, TRIGGER:-P1D
    const neg = s.match(/TRIGGER:-P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?/i);
    if (neg) {
      const mins = (Number(neg[1] || 0) * 1440) + (Number(neg[2] || 0) * 60) + Number(neg[3] || 0);
      return { remind: true, remindOffset: mins, allDayTime: '' };
    }
    // Positive clock offset for all-day task: TRIGGER:P0DT8H30M0S -> 08:30 on due date
    const pos = s.match(/TRIGGER:P0DT(\d+)H(\d+)M/i);
    if (pos && isAllDay) {
      return {
        remind: true,
        remindOffset: 0,
        allDayTime: `${Dates.pad2(Number(pos[1]))}:${Dates.pad2(Number(pos[2]))}`,
      };
    }
    return { remind: true, remindOffset: 0, allDayTime: '' };
  }

  function mapRRuleToRepeat(rrule) {
    const s = String(rrule || '').toUpperCase();
    if (!s) return '';
    const intMatch = s.match(/INTERVAL=(\d+)/);
    const interval = intMatch ? Math.max(1, parseInt(intMatch[1], 10)) : 1;
    if (/BYDAY=MO,TU,WE,TH,FR/.test(s)) return 'weekdays';
    if (/FREQ=DAILY/.test(s)) return interval > 1 ? `custom:${interval}:days` : 'daily';
    if (/FREQ=WEEKLY/.test(s)) return interval > 1 ? `custom:${interval}:weeks` : 'weekly';
    if (/FREQ=MONTHLY/.test(s)) return interval > 1 ? `custom:${interval}:months` : 'monthly';
    if (/FREQ=YEARLY/.test(s)) return interval > 1 ? `custom:${interval}:years` : 'yearly';
    return '';
  }

  function mapRepeatText(raw) {
    const s = String(raw || '').trim();
    if (!s || s === '不重复') return '';
    if (/FREQ=/i.test(s)) return mapRRuleToRepeat(s);
    if (/每天|每日|daily/i.test(s)) return 'daily';
    if (/工作日|weekday/i.test(s)) return 'weekdays';
    if (/每周|weekly/i.test(s)) return 'weekly';
    if (/每月|monthly/i.test(s)) return 'monthly';
    if (/每年|yearly/i.test(s)) return 'yearly';
    return '';
  }

  function mapPriority(raw) {
    const s = String(raw || '').trim().toLowerCase();
    if (!s || s === '0' || s === '无' || s === '无优先级' || s === 'none') return 0;
    if (s === '5' || s === '3' || s.includes('高') || s === 'high') return 3;
    if (s === '3' || s === '2' || s.includes('中') || s === 'medium') return 2;
    if (s === '1' || s.includes('低') || s === 'low') return 1;
    return 0;
  }

  /**
   * Parses TickTick official backup CSV (which may have metadata lines before header)
   * OR DeskList exported CSV OR generic CSV with Title/Date/List/Tags/Notes columns.
   */
  function previewFromCSV(csvText) {
    const rows = parseCSV(csvText);
    if (!rows.length) throw new Error('CSV 内容为空');

    // Locate header row (TickTick official CSV starts with 6 comment/meta rows before "Folder Name,List Name,Title...")
    let headerIdx = -1;
    for (let i = 0; i < Math.min(rows.length, 15); i++) {
      const joined = rows[i].map((c) => String(c || '').trim().toLowerCase());
      if (
        joined.includes('title') ||
        joined.includes('任务标题') ||
        joined.includes('标题') ||
        joined.includes('内容')
      ) {
        headerIdx = i;
        break;
      }
    }
    if (headerIdx < 0) {
      throw new Error('未识别到 CSV 表头（需要包含 Title / 任务标题 / 标题 / 内容 列）');
    }

    const headers = rows[headerIdx].map((h) => String(h || '').trim().toLowerCase());
    const col = (...names) => {
      for (const n of names) {
        const idx = headers.indexOf(n.toLowerCase());
        if (idx >= 0) return idx;
      }
      return -1;
    };

    const iTitle = col('title', '任务标题', '标题', '内容');
    const iList = col('list name', '清单', '分类', 'list');
    const iDue = col('due date', '日期', '截止日期', 'date');
    const iStart = col('start date', '开始日期');
    const iTime = col('时间', 'time');
    const iPrio = col('priority', '优先级');
    const iTags = col('tags', '标签');
    const iRepeat = col('repeat', '重复');
    const iStatus = col('status', '状态');
    const iContent = col('content', '备注', '描述', 'notes');
    const iChecklist = col('is check list');
    const iReminder = col('reminder', '提醒');
    const iAllDay = col('is all day');

    const isTickTick = headers.includes('list name') && headers.includes('priority');
    const items = [];

    for (let r = headerIdx + 1; r < rows.length; r++) {
      const line = rows[r];
      const title = String(line[iTitle] || '').trim();
      if (!title) continue;

      const listName = iList >= 0 ? String(line[iList] || '').trim() : '';
      const isAllDay = iAllDay >= 0 && String(line[iAllDay] || '').trim().toLowerCase() === 'true';
      const rawDue = iDue >= 0 ? line[iDue] : '';
      const rawStart = iStart >= 0 ? line[iStart] : '';
      const parsedDue = extractDateAndTime(rawDue || rawStart, isAllDay);
      const parsedStart = rawStart && rawDue && rawStart !== rawDue ? extractDateAndTime(rawStart, isAllDay) : { date: '', time: '' };
      const remInfo = iReminder >= 0 ? parseTickTickReminder(line[iReminder], isAllDay) : { remind: false, remindOffset: null, allDayTime: '' };
      let time = iTime >= 0 && line[iTime] ? String(line[iTime]).trim().slice(0, 5) : (parsedDue.time || remInfo.allDayTime);
      let date = parsedDue.date;
      let endDate = '';
      if (parsedStart.date && parsedDue.date && parsedStart.date < parsedDue.date) {
        date = parsedStart.date;
        endDate = parsedDue.date;
      }

      let priority = 0;
      if (iPrio >= 0) {
        const pv = String(line[iPrio] || '').trim();
        if (isTickTick && /^\d+$/.test(pv)) {
          // TickTick CSV uses 0=none, 1=low, 3=medium, 5=high
          const n = Number(pv);
          priority = n >= 5 ? 3 : n >= 3 ? 2 : n >= 1 ? 1 : 0;
        } else {
          priority = mapPriority(pv);
        }
      }

      let status = 'active';
      if (iStatus >= 0) {
        const sv = String(line[iStatus] || '').trim().toLowerCase();
        if (sv === '2' || sv === '1' || sv === '已完成' || sv === 'done' || sv === 'completed') status = 'done';
        else if (sv === '-1' || sv === '已放弃' || sv === 'abandoned') status = 'abandoned';
      }

      const tagNames = iTags >= 0 && line[iTags]
        ? String(line[iTags]).split(/[;；,，\s]+/).map((x) => x.replace(/^#/, '').trim()).filter(Boolean)
        : [];

      const rawNotes = iContent >= 0 ? String(line[iContent] || '') : '';
      const subtasks = [];
      let notes = rawNotes;
      const hasCheckGlyphs = (iChecklist >= 0 && String(line[iChecklist]).trim() === 'Y') || /^[▫▪]/m.test(rawNotes);
      if (hasCheckGlyphs && rawNotes) {
        const keepLines = [];
        for (const nl of rawNotes.split(/\r?\n/)) {
          const trimmed = nl.trim();
          if (trimmed.startsWith('▫') || trimmed.startsWith('▪')) {
            subtasks.push({
              id: Store.uid('st'),
              title: trimmed.slice(1).trim(),
              done: trimmed.startsWith('▪'),
            });
          } else if (trimmed) {
            keepLines.push(nl);
          }
        }
        notes = keepLines.join('\n');
      }

      const repeat = iRepeat >= 0 ? mapRepeatText(line[iRepeat]) : '';

      items.push({
        title: title.slice(0, 200),
        notes,
        date,
        time,
        endDate,
        listName,
        tagNames,
        priority,
        status,
        repeat,
        remind: remInfo.remind,
        remindOffset: remInfo.remindOffset,
        subtasks,
      });
    }
    return items;
  }

  /**
   * Parses RFC 5545 .ics iCalendar VEVENT entries into task drafts.
   */
  function previewFromICS(icsText) {
    // Unfold folded lines per RFC 5545 (CRLF + space/tab)
    const unfolded = String(icsText || '').replace(/\r?\n[ \t]/g, '');
    const blocks = unfolded.split(/BEGIN:VEVENT/i).slice(1);
    if (!blocks.length) throw new Error('ICS 文件中未找到 VEVENT 日程');

    const items = [];
    for (const block of blocks) {
      const body = block.split(/END:VEVENT/i)[0] || '';
      const getField = (name) => {
        const re = new RegExp(`^${name}(?:;[^:]*)?:(.*)$`, 'im');
        const m = body.match(re);
        return m ? m[1].trim() : '';
      };

      const rawSummary = getField('SUMMARY').replace(/\\n/g, ' ').replace(/\\,/g, ',');
      if (!rawSummary) continue;

      let title = rawSummary;
      let status = 'active';
      let listName = getField('CATEGORIES').split(',')[0].trim();

      // Clean exported "[清单] [已完成] ..." prefix if present
      const prefixMatch = title.match(/^\[([^\]]+)\]\s*(?:\[(已完成)\]\s*)?(.*)$/);
      if (prefixMatch) {
        if (!listName) listName = prefixMatch[1];
        if (prefixMatch[2]) status = 'done';
        title = prefixMatch[3].trim() || rawSummary;
      }

      const start = extractDateAndTime(getField('DTSTART'));
      const end = extractDateAndTime(getField('DTEND'));
      const notes = getField('DESCRIPTION').replace(/\\n/g, '\n').replace(/\\,/g, ',');
      const repeat = mapRRuleToRepeat(getField('RRULE'));

      let endDate = '';
      if (start.date && end.date && end.date > start.date) {
        // Exclusive all-day DTEND is next day -> only treat as range if > 1 day apart
        if (Dates.diffDays(end.date, start.date) > 1) {
          endDate = Dates.addDaysStr(end.date, -1);
        }
      }

      items.push({
        title: title.slice(0, 200),
        notes,
        date: start.date,
        time: start.time,
        endDate,
        listName,
        tagNames: [],
        priority: 0,
        status,
        repeat,
        remind: !!start.time,
        remindOffset: start.time ? 0 : null,
        subtasks: [],
      });
    }
    return items;
  }

  /**
   * Parses plain text / Markdown checklists / bullet lists / natural-language lines.
   * Indented sub-bullets under a task become subtasks automatically!
   */
  function previewFromPlainText(rawText, opts) {
    const options = opts || {};
    const lists = Array.isArray(options.lists) ? options.lists : [];
    const lines = String(rawText || '').split(/\r?\n/);
    const items = [];

    for (const rawLine of lines) {
      if (!rawLine.trim()) continue;
      const indent = (rawLine.match(/^(\s*)/) || ['', ''])[1].length;
      let clean = rawLine.trim();
      let status = 'active';

      // Markdown checkbox: - [x] / - [ ] / * [x]
      const mdCheck = clean.match(/^(?:[-*+•]|\d+[.)、])\s*\[([ xX✓√])\]\s*(.+)$/);
      if (mdCheck) {
        status = mdCheck[1].trim() ? 'done' : 'active';
        clean = mdCheck[2].trim();
      } else {
        // Bullet or numbered list prefix
        clean = clean.replace(/^(?:[-*+•▪▫]|\d+[.)、])\s+/, '').trim();
      }
      if (!clean) continue;

      // Indented child bullet attaches as subtask to previous task
      if (indent >= 2 && items.length > 0) {
        items[items.length - 1].subtasks.push({
          id: Store.uid('st'),
          title: clean.slice(0, 160),
          done: status === 'done',
        });
        continue;
      }

      const parsed = Parser.parseQuickInput(clean, { lists, now: options.now });
      const title = parsed.title || clean;
      items.push({
        title: title.slice(0, 200),
        notes: '',
        date: parsed.date || options.defaultDate || '',
        time: parsed.time || '',
        endDate: '',
        listId: parsed.listId || '',
        listName: parsed.listName || '',
        tagNames: parsed.tagNames || [],
        priority: parsed.priority !== null ? parsed.priority : 0,
        status,
        repeat: parsed.repeat || '',
        remind: !!parsed.time,
        remindOffset: parsed.time ? 0 : null,
        subtasks: [],
      });
    }
    return items;
  }

  /**
   * Commits previewed draft items into `state` with list/tag auto-creation and deduplication.
   */
  function commitImportedDrafts(state, drafts, opts) {
    const options = opts || {};
    const fallbackListId = options.defaultListId || 'inbox';
    const fallbackDate = options.defaultDate || '';
    const extraTagIds = Array.isArray(options.defaultTagIds) ? options.defaultTagIds : [];

    let added = 0;
    let skipped = 0;
    const now = Date.now();

    for (const d of drafts || []) {
      const title = String(d.title || '').trim().slice(0, 200);
      if (!title) {
        skipped++;
        continue;
      }
      const date = d.date || fallbackDate || '';
      if (state.tasks.some((x) => x.status !== 'trash' && x.title === title && x.date === date)) {
        skipped++;
        continue;
      }

      let listId = d.listId || '';
      if (!listId && d.listName) {
        if (d.listName === '收集箱' || d.listName.toLowerCase() === 'inbox') {
          listId = 'inbox';
        } else {
          const found = state.lists.find((l) => l.name === d.listName);
          listId = found ? found.id : Store.ensureListByName(state, d.listName).id;
        }
      }
      if (!listId) listId = fallbackListId;

      const tagIds = extraTagIds.slice();
      for (const tn of d.tagNames || []) {
        const tg = Store.ensureTagByName(state, tn);
        if (tg && !tagIds.includes(tg.id)) tagIds.push(tg.id);
      }

      state.tasks.unshift(
        Store.normalizeTask(
          {
            id: Store.uid('t'),
            title,
            notes: d.notes || '',
            date,
            time: d.time || '',
            endDate: d.endDate || '',
            endTime: d.endTime || '',
            remind: !!d.remind,
            remindOffset: d.remindOffset !== undefined ? d.remindOffset : null,
            repeat: d.repeat || '',
            listId,
            tags: tagIds,
            priority: d.priority || 0,
            status: d.status || 'active',
            subtasks: d.subtasks || [],
            createdAt: now,
            updatedAt: now,
          },
          fallbackListId
        )
      );
      added++;
    }
    return { added, skipped };
  }

  return {
    parseCSV,
    previewFromCSV,
    previewFromICS,
    previewFromPlainText,
    commitImportedDrafts,
  };
});
