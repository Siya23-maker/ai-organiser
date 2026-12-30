// Keeps every action item from every note in one list.
// Pure functions on a plain state object so they're easy to test;
// app.js saves the state to localStorage.

import { daysBetween } from './dates.js';

export function emptyState() {
  return { notes: [], items: [] };
}

let counter = 0;
const id = prefix => `${prefix}_${Date.now().toString(36)}_${(counter++).toString(36)}`;

function normalise(s) {
  return s.toLowerCase().replace(/[^a-z0-9\s]/g, ' ').split(/\s+/)
    .filter(w => w.length > 2 && !['the', 'and', 'for', 'with', 'about'].includes(w));
}

/** How alike two tasks are (0..1), so the same task from two notes isn't listed twice. */
export function similarity(a, b) {
  const A = new Set(normalise(a)), B = new Set(normalise(b));
  if (!A.size || !B.size) return 0;
  let inter = 0;
  for (const w of A) if (B.has(w)) inter++;
  return inter / (A.size + B.size - inter);
}

/**
 * Adds an organised note. Duplicate open tasks are merged rather than repeated:
 * the existing item keeps its place and picks up any new owner/date.
 * Returns { state, added, merged }.
 */
export function addNote(state, { text, result, mode, warnings = [] }, now = new Date()) {
  const note = {
    id: id('note'),
    title: result.title,
    summary: result.summary,
    project: result.project,
    text,
    mode,
    warnings,
    createdAt: now.toISOString(),
  };
  const items = state.items.map(i => ({ ...i }));
  let added = 0, merged = 0;

  for (const it of result.items) {
    const dup = items.find(i => !i.done && similarity(i.task, it.task) >= 0.6);
    if (dup) {
      dup.owner = dup.owner || it.owner;
      if (it.due && (!dup.due || it.due < dup.due)) dup.due = it.due;
      if (it.priority === 'high') dup.priority = 'high';
      dup.noteIds = [...new Set([...(dup.noteIds || [dup.noteId]), note.id])];
      merged++;
      continue;
    }
    items.push({
      id: id('item'),
      noteId: note.id,
      noteIds: [note.id],
      task: it.task,
      owner: it.owner,
      due: it.due,
      priority: it.priority,
      project: result.project || null,
      evidence: it.evidence,
      done: false,
      createdAt: now.toISOString(),
    });
    added++;
  }
  return { state: { notes: [note, ...state.notes], items }, added, merged };
}

export function toggleDone(state, itemId) {
  return {
    ...state,
    items: state.items.map(i => i.id === itemId
      ? { ...i, done: !i.done, doneAt: !i.done ? new Date().toISOString() : null } : i),
  };
}

export function updateItem(state, itemId, patch) {
  return { ...state, items: state.items.map(i => (i.id === itemId ? { ...i, ...patch } : i)) };
}

export function deleteNote(state, noteId) {
  return {
    notes: state.notes.filter(n => n.id !== noteId),
    items: state.items
      .map(i => ({ ...i, noteIds: (i.noteIds || [i.noteId]).filter(n => n !== noteId) }))
      .filter(i => i.noteIds.length > 0),
  };
}

const PRI = { high: 0, medium: 1, low: 2 };

/** Sorting score: overdue and urgent first, then by date, then by priority. */
export function score(item, todayISO) {
  const days = item.due ? daysBetween(todayISO, item.due) : 30;
  return days * 10 + PRI[item.priority] * 7;
}

/** Splits open items into buckets for the Actions board. */
export function buckets(items, todayISO) {
  const open = items.filter(i => !i.done);
  const by = fn => open.filter(fn).sort((a, b) => score(a, todayISO) - score(b, todayISO));
  return {
    overdue: by(i => i.due && i.due < todayISO),
    today: by(i => i.due === todayISO),
    week: by(i => i.due && i.due > todayISO && daysBetween(todayISO, i.due) <= 7),
    later: by(i => i.due && daysBetween(todayISO, i.due) > 7),
    noDate: by(i => !i.due),
    done: items.filter(i => i.done).sort((a, b) => (b.doneAt || '').localeCompare(a.doneAt || '')),
  };
}

/** "Plan my day": the top 3 things to focus on today. */
export function planDay(items, todayISO, limit = 3) {
  return items
    .filter(i => !i.done && (!i.owner || i.owner === 'Me' || i.owner === 'Team' || i.priority === 'high'))
    .sort((a, b) => score(a, todayISO) - score(b, todayISO))
    .slice(0, limit);
}

export function groupBy(items, key) {
  const groups = {};
  for (const i of items.filter(x => !x.done)) {
    const k = i[key] || (key === 'owner' ? 'No owner' : 'No project');
    (groups[k] ||= []).push(i);
  }
  return groups;
}

/** Offline answer to "What did we decide about X?" — simple keyword search. */
export function searchNotes(state, question) {
  const q = normalise(question).filter(w => !['what', 'when', 'who', 'did', 'does', 'need', 'have', 'there', 'any'].includes(w));
  if (!q.length) return [];
  const hits = [];
  for (const n of state.notes) {
    const text = `${n.title} ${n.summary} ${n.text}`.toLowerCase();
    const s = q.filter(w => text.includes(w)).length;
    if (s) hits.push({ type: 'note', score: s, note: n });
  }
  for (const i of state.items) {
    const text = `${i.task} ${i.owner || ''} ${i.project || ''}`.toLowerCase();
    const s = q.filter(w => text.includes(w)).length;
    if (s) hits.push({ type: 'item', score: s + 0.5, item: i });
  }
  return hits.sort((a, b) => b.score - a.score).slice(0, 6);
}

/** Text context we hand to Claude for the Ask tab. */
export function contextForAi(state, maxChars = 12000) {
  const lines = [];
  for (const n of state.notes) {
    lines.push(`## Note: ${n.title} (${n.createdAt.slice(0, 10)})\nSummary: ${n.summary}\n${n.text}`);
  }
  lines.push('## Action items');
  for (const i of state.items) {
    lines.push(`- [${i.done ? 'x' : ' '}] ${i.task} | owner: ${i.owner || 'none'} | due: ${i.due || 'none'} | priority: ${i.priority}`);
  }
  return lines.join('\n\n').slice(0, maxChars);
}
