(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
  root.DeskListDates = api;
})(typeof globalThis !== 'undefined' ? globalThis : window, function () {
  'use strict';

  const WEEK_CN = ['一', '二', '三', '四', '五', '六', '日'];
  const WEEK_JS = ['日', '一', '二', '三', '四', '五', '六'];
  const LUNAR_DAYS = [
    '初一', '初二', '初三', '初四', '初五', '初六', '初七', '初八', '初九', '初十',
    '十一', '十二', '十三', '十四', '十五', '十六', '十七', '十八', '十九', '二十',
    '廿一', '廿二', '廿三', '廿四', '廿五', '廿六', '廿七', '廿八', '廿九', '三十',
  ];
  const LUNAR_MONTHS = ['正月', '二月', '三月', '四月', '五月', '六月', '七月', '八月', '九月', '十月', '冬月', '腊月'];
  const SOLAR_FEST = {
    '1-1': '元旦',
    '2-14': '情人节',
    '3-8': '妇女节',
    '4-5': '清明',
    '5-1': '劳动节',
    '6-1': '儿童节',
    '8-1': '建军节',
    '9-10': '教师节',
    '10-1': '国庆节',
    '12-25': '圣诞节',
  };

  let lunarFmt = null;
  try {
    lunarFmt = new Intl.DateTimeFormat('zh-CN-u-ca-chinese', { month: 'numeric', day: 'numeric' });
  } catch (_) {
    lunarFmt = null;
  }

  function pad2(n) {
    return String(n).padStart(2, '0');
  }

  function fmtDate(d) {
    return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
  }

  function parseDate(s) {
    if (!s || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
    const [y, m, dd] = s.split('-').map(Number);
    return new Date(y, m - 1, dd);
  }

  function todayStr(now) {
    return fmtDate(now ? new Date(now) : new Date());
  }

  function addDaysDate(d, n) {
    const x = new Date(d.getFullYear(), d.getMonth(), d.getDate());
    x.setDate(x.getDate() + n);
    return x;
  }

  function addDaysStr(baseStr, n) {
    const d = parseDate(baseStr) || new Date();
    return fmtDate(addDaysDate(d, n));
  }

  function diffDays(dateStrA, dateStrB) {
    const a = parseDate(dateStrA);
    const b = parseDate(dateStrB);
    if (!a || !b) return 0;
    const ua = Date.UTC(a.getFullYear(), a.getMonth(), a.getDate());
    const ub = Date.UTC(b.getFullYear(), b.getMonth(), b.getDate());
    return Math.round((ua - ub) / 86400000);
  }

  function weekStartDate(d) {
    const x = new Date(d.getFullYear(), d.getMonth(), d.getDate());
    x.setDate(x.getDate() - ((x.getDay() + 6) % 7));
    return x;
  }

  function formatRelativeDate(dateStr, refToday) {
    if (!dateStr) return '';
    const ref = refToday || todayStr();
    const diff = diffDays(dateStr, ref);
    if (diff === 0) return '今天';
    if (diff === -1) return '昨天';
    if (diff === 1) return '明天';
    if (diff === 2) return '后天';
    const d = parseDate(dateStr);
    const r = parseDate(ref);
    if (!d) return dateStr;
    if (r && d.getFullYear() === r.getFullYear()) {
      return `${d.getMonth() + 1}月${d.getDate()}日`;
    }
    return `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日`;
  }

  function formatHeaderDate(now) {
    const d = now ? new Date(now) : new Date();
    return `${d.getMonth() + 1}月${d.getDate()}日，今天`;
  }

  function formatTimestampDay(ms, refToday) {
    if (!ms) return '';
    const d = new Date(ms);
    return formatRelativeDate(fmtDate(d), refToday);
  }

  function nextRecurrenceDate(dateStr, repeat, refToday) {
    const base = parseDate(dateStr) || parseDate(refToday || todayStr()) || new Date();
    const next = new Date(base.getFullYear(), base.getMonth(), base.getDate());
    if (typeof repeat === 'string' && repeat.startsWith('custom:')) {
      const parts = repeat.split(':');
      const interval = Math.max(1, parseInt(parts[1], 10) || 1);
      const unit = parts[2] || 'days';
      if (unit === 'days') {
        next.setDate(next.getDate() + interval);
        return fmtDate(next);
      }
      if (unit === 'weeks') {
        next.setDate(next.getDate() + interval * 7);
        return fmtDate(next);
      }
      if (unit === 'months') {
        const day = next.getDate();
        next.setDate(1);
        next.setMonth(next.getMonth() + interval);
        const lastDay = new Date(next.getFullYear(), next.getMonth() + 1, 0).getDate();
        next.setDate(Math.min(day, lastDay));
        return fmtDate(next);
      }
      if (unit === 'years') {
        const day = next.getDate();
        const month = next.getMonth();
        next.setFullYear(next.getFullYear() + interval, month, 1);
        const lastDay = new Date(next.getFullYear(), month + 1, 0).getDate();
        next.setDate(Math.min(day, lastDay));
        return fmtDate(next);
      }
    }
    switch (repeat) {
      case 'daily':
        next.setDate(next.getDate() + 1);
        return fmtDate(next);
      case 'weekdays':
        do {
          next.setDate(next.getDate() + 1);
        } while (next.getDay() === 0 || next.getDay() === 6);
        return fmtDate(next);
      case 'weekly':
        next.setDate(next.getDate() + 7);
        return fmtDate(next);
      case 'monthly': {
        const day = next.getDate();
        next.setDate(1);
        next.setMonth(next.getMonth() + 1);
        const lastDay = new Date(next.getFullYear(), next.getMonth() + 1, 0).getDate();
        next.setDate(Math.min(day, lastDay));
        return fmtDate(next);
      }
      case 'yearly': {
        const day = next.getDate();
        const month = next.getMonth();
        next.setFullYear(next.getFullYear() + 1, month, 1);
        const lastDay = new Date(next.getFullYear(), month + 1, 0).getDate();
        next.setDate(Math.min(day, lastDay));
        return fmtDate(next);
      }
      default:
        return '';
    }
  }

  function formatRepeatLabel(repeat) {
    if (!repeat) return '不重复';
    if (REPEAT_LABELS[repeat]) return REPEAT_LABELS[repeat];
    if (typeof repeat === 'string' && repeat.startsWith('custom:')) {
      const parts = repeat.split(':');
      const n = Math.max(1, parseInt(parts[1], 10) || 1);
      const unitMap = { days: '天', weeks: '周', months: '个月', years: '年' };
      return `每 ${n} ${unitMap[parts[2]] || '天'}`;
    }
    return '不重复';
  }

  const REMIND_OPTIONS = [
    { value: null, label: '无提醒' },
    { value: 0, label: '准时' },
    { value: 5, label: '提前 5 分钟' },
    { value: 15, label: '提前 15 分钟' },
    { value: 30, label: '提前 30 分钟' },
    { value: 60, label: '提前 1 小时' },
    { value: 1440, label: '提前 1 天' },
  ];

  function formatRemindLabel(offset) {
    if (offset === null || offset === undefined || offset === '') return '无提醒';
    const found = REMIND_OPTIONS.find((o) => o.value === Number(offset));
    return found ? found.label : `提前 ${offset} 分钟`;
  }

  function formatCountdownTag(dateStr, refToday) {
    if (!dateStr) return '';
    const diff = diffDays(dateStr, refToday || todayStr());
    if (diff === 0) return '今天';
    if (diff > 0) return `剩余 ${diff} 天`;
    return `已逾期 ${Math.abs(diff)} 天`;
  }

  function lunarOf(date) {
    if (!lunarFmt) return '';
    try {
      const parts = lunarFmt.formatToParts(date);
      const rawM = (parts.find((p) => p.type === 'month') || {}).value || '';
      const rawD = (parts.find((p) => p.type === 'day') || {}).value || '';
      const m = parseInt(rawM.replace(/\D/g, ''), 10);
      const d = parseInt(rawD.replace(/\D/g, ''), 10);
      if (!m || !d) return '';
      const leap = /闰/.test(rawM);
      return d === 1 ? (leap ? '闰' : '') + LUNAR_MONTHS[m - 1] : LUNAR_DAYS[d - 1];
    } catch (_) {
      return '';
    }
  }

  function subDateLabel(date) {
    return SOLAR_FEST[`${date.getMonth() + 1}-${date.getDate()}`] || lunarOf(date);
  }

  const REPEAT_LABELS = {
    '': '不重复',
    daily: '每天',
    weekdays: '工作日',
    weekly: '每周',
    monthly: '每月',
    yearly: '每年',
  };

  return {
    WEEK_CN,
    WEEK_JS,
    REPEAT_LABELS,
    REMIND_OPTIONS,
    pad2,
    fmtDate,
    parseDate,
    todayStr,
    addDaysDate,
    addDaysStr,
    diffDays,
    weekStartDate,
    formatRelativeDate,
    formatHeaderDate,
    formatTimestampDay,
    nextRecurrenceDate,
    formatRepeatLabel,
    formatRemindLabel,
    formatCountdownTag,
    lunarOf,
    subDateLabel,
  };
});
