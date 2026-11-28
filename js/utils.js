/**
 * Utility helpers for dates, IDs, HTML escaping, and event recurrence.
 */

export function uid() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `id-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

export function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function toISODate(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function parseISODate(dateStr) {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(y, m - 1, d);
}

export function addDays(dateStr, days) {
  const d = parseISODate(dateStr);
  d.setDate(d.getDate() + days);
  return toISODate(d);
}

export function getWeekStart(dateStr) {
  const d = parseISODate(dateStr);
  const day = d.getDay(); // 0 = Sun, 1 = Mon ...
  const diff = day === 0 ? -6 : 1 - day;
  d.setDate(d.getDate() + diff);
  return toISODate(d);
}

export function formatDateRu(dateStr) {
  const d = parseISODate(dateStr);
  return new Intl.DateTimeFormat('ru-RU', {
    weekday: 'short',
    day: 'numeric',
    month: 'long'
  }).format(d);
}

export function formatShortDayRu(dateStr) {
  const d = parseISODate(dateStr);
  return new Intl.DateTimeFormat('ru-RU', { weekday: 'short' }).format(d);
}

export function formatWeekRangeRu(weekStartStr) {
  const start = parseISODate(weekStartStr);
  const end = parseISODate(addDays(weekStartStr, 6));
  const fmt = new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'short' });
  return `${fmt.format(start)} — ${fmt.format(end)}`;
}

/**
 * Checks whether an event occurs on targetDateStr considering its repeat rule.
 */
export function occursOnDate(event, targetDateStr) {
  if (!event.date) return false;
  if (targetDateStr < event.date) return false;
  if (event.date === targetDateStr) return true;

  const repeat = event.repeat || 'none';
  if (repeat === 'none') return false;
  if (repeat === 'daily') return true;

  const start = parseISODate(event.date);
  const target = parseISODate(targetDateStr);

  if (repeat === 'weekly') {
    return start.getDay() === target.getDay();
  }
  if (repeat === 'monthly') {
    return start.getDate() === target.getDate();
  }
  return false;
}

export function isTimestampInLastDays(isoStr, days) {
  if (!isoStr) return false;
  const ts = new Date(isoStr).getTime();
  if (Number.isNaN(ts)) return false;
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const cutoff = startOfToday - (days - 1) * 24 * 60 * 60 * 1000;
  return ts >= cutoff;
}
