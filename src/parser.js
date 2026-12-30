(function (root, factory) {
  let Dates = root.DeskListDates;
  if (!Dates && typeof require === 'function') {
    Dates = require('./dates');
  }
  const api = factory(Dates);
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
  root.DeskListParser = api;
})(typeof globalThis !== 'undefined' ? globalThis : window, function (Dates) {
  'use strict';

  const WEEKDAY_MAP = {
    '一': 1, '1': 1,
    '二': 2, '2': 2,
    '三': 3, '3': 3,
    '四': 4, '4': 4,
    '五': 5, '5': 5,
    '六': 6, '6': 6,
    '日': 7, '天': 7, '7': 7,
  };

  function resolveWeekday(targetDow, prefix, baseDate) {
    // targetDow: 1=Mon .. 7=Sun
    const curDow = baseDate.getDay() === 0 ? 7 : baseDate.getDay();
    let delta = targetDow - curDow;
    if (prefix === '下') {
      delta += 7;
    } else if (prefix === '本' || prefix === '这') {
      // keep within current week
    } else if (delta < 0) {
      delta += 7;
    }
    return Dates.fmtDate(Dates.addDaysDate(baseDate, delta));
  }

  function pad2(n) {
    return String(n).padStart(2, '0');
  }

  /**
   * Parses natural-language task input into structured fields and display tokens.
   * Example: "明天 14:30 测试重构版本 #紧急 !高 ~工作项目 每天"
   */
  function parseQuickInput(rawInput, opts) {
    const options = opts || {};
    const lists = Array.isArray(options.lists) ? options.lists : [];
    const now = options.now ? new Date(options.now) : new Date();
    const today = Dates.fmtDate(now);

    const result = {
      title: '',
      date: '',
      time: '',
      priority: null, // 0 | 1 | 2 | 3 | null
      listId: '',
      listName: '',
      tagNames: [],
      repeat: '',
      tokens: [],
    };

    if (!rawInput || !String(rawInput).trim()) return result;

    let work = String(rawInput);

    // 1. Priority: !高 !中 !低 !无 !1 !2 !3 or standalone !!! / !!
    work = work.replace(/(^|\s)[!！](高|中|低|无|紧急|重要|[1-3])(?=\s|$)/gi, (m, pre, val) => {
      const v = String(val).toLowerCase();
      let p = 0;
      let label = '无优先级';
      if (v === '高' || v === '3' || v === '紧急') { p = 3; label = '高优先级'; }
      else if (v === '中' || v === '2' || v === '重要') { p = 2; label = '中优先级'; }
      else if (v === '低' || v === '1') { p = 1; label = '低优先级'; }
      result.priority = p;
      result.tokens.push({ kind: 'priority', value: p, label });
      return pre;
    });
    if (result.priority === null) {
      work = work.replace(/(^|\s)(!{2,3})(?=\s|$)/g, (m, pre, bangs) => {
        const p = bangs.length >= 3 ? 3 : 2;
        result.priority = p;
        result.tokens.push({ kind: 'priority', value: p, label: p === 3 ? '高优先级' : '中优先级' });
        return pre;
      });
    }

    // 2. List selector: ~清单名 or @清单名
    work = work.replace(/(^|\s)[~～]([^\s#@!~～]+)/g, (m, pre, rawName) => {
      const name = rawName.trim();
      if (!name) return m;
      if (name === '收集箱' || name.toLowerCase() === 'inbox') {
        result.listId = 'inbox';
        result.listName = '收集箱';
      } else {
        const exact = lists.find((l) => l.name === name);
        const partial = exact || lists.find((l) => l.name.includes(name) || name.includes(l.name));
        if (partial) {
          result.listId = partial.id;
          result.listName = partial.name;
        } else {
          result.listId = '';
          result.listName = name;
        }
      }
      result.tokens.push({ kind: 'list', value: result.listId || result.listName, label: result.listName });
      return pre;
    });

    // 3. Tags: #标签名
    work = work.replace(/(^|\s)#([^\s#@!~～]+)/g, (m, pre, rawTag) => {
      const name = rawTag.trim();
      if (!name) return m;
      if (!result.tagNames.includes(name)) {
        result.tagNames.push(name);
        result.tokens.push({ kind: 'tag', value: name, label: '#' + name });
      }
      return pre;
    });

    // 4. Recurrence
    const repeatRules = [
      { re: /(^|\s)(每个工作日|工作日重复|工作日)(?=\s|$)/, value: 'weekdays', label: '工作日' },
      { re: /(^|\s)(每天|每日|天天|daily)(?=\s|$)/i, value: 'daily', label: '每天' },
      { re: /(^|\s)(每周|每星期|weekly)(?=\s|$)/i, value: 'weekly', label: '每周' },
      { re: /(^|\s)(每月|monthly)(?=\s|$)/i, value: 'monthly', label: '每月' },
      { re: /(^|\s)(每年|yearly)(?=\s|$)/i, value: 'yearly', label: '每年' },
    ];
    for (const rule of repeatRules) {
      if (!result.repeat && rule.re.test(work)) {
        work = work.replace(rule.re, '$1');
        result.repeat = rule.value;
        result.tokens.push({ kind: 'repeat', value: rule.value, label: rule.label });
      }
    }

    // 5. Explicit date patterns
    // 5a. YYYY-MM-DD or YYYY/MM/DD
    if (!result.date) {
      work = work.replace(/(^|\s)(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?=\s|$)/, (m, pre, y, mo, da) => {
        const yi = Number(y), mi = Number(mo), di = Number(da);
        if (mi >= 1 && mi <= 12 && di >= 1 && di <= 31) {
          result.date = `${yi}-${pad2(mi)}-${pad2(di)}`;
          result.tokens.push({ kind: 'date', value: result.date, label: Dates.formatRelativeDate(result.date, today) });
          return pre;
        }
        return m;
      });
    }
    // 5b. M月D日 / M月D号
    if (!result.date) {
      work = work.replace(/(^|\s)(\d{1,2})月(\d{1,2})[日号](?=\s|$)/, (m, pre, mo, da) => {
        const mi = Number(mo), di = Number(da);
        if (mi >= 1 && mi <= 12 && di >= 1 && di <= 31) {
          let year = now.getFullYear();
          const cand = `${year}-${pad2(mi)}-${pad2(di)}`;
          if (Dates.diffDays(cand, today) < -180) year += 1;
          result.date = `${year}-${pad2(mi)}-${pad2(di)}`;
          result.tokens.push({ kind: 'date', value: result.date, label: Dates.formatRelativeDate(result.date, today) });
          return pre;
        }
        return m;
      });
    }
    // 5c. Relative Chinese/English day keywords
    if (!result.date) {
      const relRules = [
        { re: /(^|\s)(今天|今日|today)(?=\s|$)/i, offset: 0 },
        { re: /(^|\s)(明天|明日|tomorrow)(?=\s|$)/i, offset: 1 },
        { re: /(^|\s)(后天)(?=\s|$)/, offset: 2 },
        { re: /(^|\s)(大后天)(?=\s|$)/, offset: 3 },
      ];
      for (const r of relRules) {
        if (r.re.test(work)) {
          work = work.replace(r.re, '$1');
          result.date = Dates.addDaysStr(today, r.offset);
          result.tokens.push({ kind: 'date', value: result.date, label: Dates.formatRelativeDate(result.date, today) });
          break;
        }
      }
    }
    // 5d. N天后 / N周后
    if (!result.date) {
      work = work.replace(/(^|\s)(\d{1,3})\s*(天|日|周|星期)后(?=\s|$)/, (m, pre, num, unit) => {
        const n = Number(num) * (unit === '周' || unit === '星期' ? 7 : 1);
        result.date = Dates.addDaysStr(today, n);
        result.tokens.push({ kind: 'date', value: result.date, label: Dates.formatRelativeDate(result.date, today) });
        return pre;
      });
    }
    // 5e. Weekday: (本|这|下)?(周|星期|礼拜)[一二三四五六日天1-7]
    if (!result.date) {
      work = work.replace(/(^|\s)(本|这|下)?(?:周|星期|礼拜)([一二三四五六日天1-7])(?=\s|$)/, (m, pre, scope, w) => {
        const dow = WEEKDAY_MAP[w];
        if (!dow) return m;
        result.date = resolveWeekday(dow, scope || '', now);
        result.tokens.push({ kind: 'date', value: result.date, label: Dates.formatRelativeDate(result.date, today) });
        return pre;
      });
    }

    // 6. Time: HH:MM or Chinese period + N点(半|NN分)
    work = work.replace(/(^|\s)([01]?\d|2[0-3]):([0-5]\d)(?=\s|$)/, (m, pre, hh, mm) => {
      result.time = `${pad2(Number(hh))}:${mm}`;
      result.tokens.push({ kind: 'time', value: result.time, label: result.time });
      return pre;
    });
    if (!result.time) {
      work = work.replace(
        /(^|\s)(上午|早上|清晨|中午|下午|傍晚|晚上)?(\d{1,2})点(?:(半)|(\d{1,2})分?)?(?=\s|$)/,
        (m, pre, period, hStr, half, minStr) => {
          let h = Number(hStr);
          const min = half ? 30 : minStr ? Number(minStr) : 0;
          if (h > 23 || min > 59) return m;
          if ((period === '下午' || period === '傍晚' || period === '晚上') && h < 12) {
            h += 12;
          } else if (period === '中午' && h < 11) {
            h += 12;
          }
          result.time = `${pad2(h)}:${pad2(min)}`;
          result.tokens.push({ kind: 'time', value: result.time, label: result.time });
          return pre;
        }
      );
    }

    // If user gave a time or recurrence without a date, default date to today
    if ((result.time || result.repeat) && !result.date) {
      result.date = today;
      result.tokens.push({ kind: 'date', value: today, label: '今天' });
    }

    result.title = work.replace(/\s+/g, ' ').trim();
    return result;
  }

  return { parseQuickInput };
});
