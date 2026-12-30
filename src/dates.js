// Turns phrases like "by Friday", "tomorrow" or "15 Jan" into a real date.
// Everything is relative to `today`, so tests can pin the date.

const DAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const DAY_SHORT = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july',
  'august', 'september', 'october', 'november', 'december'];
const MONTH_SHORT = MONTHS.map(m => m.slice(0, 3));

export function startOfDay(d) {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  return x;
}

export function addDays(d, n) {
  const x = startOfDay(d);
  x.setDate(x.getDate() + n);
  return x;
}

export function toISODate(d) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function parseISODate(s) {
  if (!s || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
  const [y, m, d] = s.split('-').map(Number);
  const date = new Date(y, m - 1, d);
  if (date.getFullYear() !== y || date.getMonth() !== m - 1 || date.getDate() !== d) return null;
  return date;
}

function monthIndex(word) {
  const w = word.toLowerCase();
  let i = MONTHS.indexOf(w);
  if (i === -1) i = MONTH_SHORT.indexOf(w.slice(0, 3));
  return i;
}

function dayIndex(word) {
  const w = word.toLowerCase();
  let i = DAYS.indexOf(w);
  if (i === -1) i = DAY_SHORT.indexOf(w.slice(0, 3));
  return i;
}

// A date with no year: use this year, or next year if it has already passed.
function upcomingDate(today, month, day) {
  const t = startOfDay(today);
  let d = new Date(t.getFullYear(), month, day);
  if (d.getMonth() !== month) return null; // e.g. 31 Feb
  if (d < addDays(t, -30)) d = new Date(t.getFullYear() + 1, month, day);
  return d;
}

const DAY_RE = '(monday|tuesday|wednesday|thursday|friday|saturday|sunday|mon|tues?|wed|thu(?:rs)?|fri|sat|sun)';
const MONTH_RE = '(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)';

/**
 * Finds the first due date mentioned in `text`.
 * Returns { date: 'YYYY-MM-DD', phrase } or null.
 */
export function findDueDate(text, today = new Date()) {
  const t = startOfDay(today);
  const s = ` ${text.toLowerCase()} `;
  const rules = [
    // 2027-01-15
    [/\b(\d{4})-(\d{2})-(\d{2})\b/, m => parseISODate(`${m[1]}-${m[2]}-${m[3]}`)],
    // 15/01 or 15/01/2027 (South African day/month order)
    [/\b(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\b/, m => {
      const day = +m[1], month = +m[2] - 1;
      if (month > 11 || day > 31) return null;
      if (m[3]) {
        const y = m[3].length === 2 ? 2000 + +m[3] : +m[3];
        const d = new Date(y, month, day);
        return d.getMonth() === month ? d : null;
      }
      return upcomingDate(t, month, day);
    }],
    // 15 Jan / 15th of January
    [new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?(?:\\s+of)?\\s+${MONTH_RE}\\b`), m => upcomingDate(t, monthIndex(m[2]), +m[1])],
    // Jan 15
    [new RegExp(`\\b${MONTH_RE}\\s+(\\d{1,2})(?:st|nd|rd|th)?\\b`), m => upcomingDate(t, monthIndex(m[1]), +m[2])],
    // "on the 25th" -> the next 25th
    [/\b(?:on|by|before) the (\d{1,2})(?:st|nd|rd|th)\b/, m => {
      const day = +m[1];
      let d = new Date(t.getFullYear(), t.getMonth(), day);
      if (d < t) d = new Date(t.getFullYear(), t.getMonth() + 1, day);
      return d.getDate() === day ? d : null;
    }],
    [/\bday after tomorrow\b/, () => addDays(t, 2)],
    [/\b(today|tonight|this evening|this afternoon|eod|end of (?:the )?day)\b/, () => t],
    [/\b(tomorrow|tmrw|tmr)\b/, () => addDays(t, 1)],
    [/\bin (\d+|a|one|two|three) (day|week)s?\b/, m => {
      const words = { a: 1, one: 1, two: 2, three: 3 };
      const n = words[m[1]] ?? +m[1];
      return addDays(t, m[2] === 'week' ? n * 7 : n);
    }],
    [/\b(end of (?:the )?week|eow|this week)\b/, () => {
      const diff = (5 - t.getDay() + 7) % 7; // next Friday (or today if Friday)
      return addDays(t, diff);
    }],
    [/\bnext week\b/, () => {
      const diff = ((1 - t.getDay() + 7) % 7) || 7; // next Monday
      return addDays(t, diff);
    }],
    [/\b(end of (?:the )?month|eom)\b/, () => new Date(t.getFullYear(), t.getMonth() + 1, 0)],
    [new RegExp(`\\bnext\\s+${DAY_RE}\\b`), m => {
      const target = dayIndex(m[1]);
      let diff = (target - t.getDay() + 7) % 7;
      if (diff === 0) diff = 7;
      return addDays(t, diff);
    }],
    [new RegExp(`\\b(?:by|on|before|this|until|till|due)\\s+${DAY_RE}\\b`), m => {
      const target = dayIndex(m[1]);
      const diff = (target - t.getDay() + 7) % 7;
      return addDays(t, diff);
    }],
    // A bare weekday, e.g. "Friday - send invoice"
    [new RegExp(`\\b${DAY_RE}\\b`), m => {
      const target = dayIndex(m[1]);
      const diff = (target - t.getDay() + 7) % 7;
      return addDays(t, diff);
    }],
  ];

  let best = null;
  for (const [re, toDate] of rules) {
    const m = s.match(re);
    if (!m) continue;
    const d = toDate(m);
    if (!d || Number.isNaN(d.getTime())) continue;
    // Prefer the earliest mention in the sentence; ties go to the earlier (more specific) rule.
    if (!best || m.index < best.index) best = { index: m.index, date: toISODate(d), phrase: m[0].trim() };
  }
  return best ? { date: best.date, phrase: best.phrase } : null;
}

export function daysBetween(fromISO, toISO) {
  const a = parseISODate(fromISO), b = parseISODate(toISO);
  if (!a || !b) return null;
  return Math.round((b - a) / 86400000);
}
