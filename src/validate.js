// Never trust the AI blindly. Everything Claude returns goes through here
// before it is saved. Anything we can't verify is dropped or cleared.

import { parseISODate } from './dates.js';

const PRIORITIES = new Set(['high', 'medium', 'low']);

function words(s) {
  return (s || '').toLowerCase().replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter(w => w.length > 2);
}

/** Share of the evidence's words that really appear in the note (0..1). */
export function evidenceScore(evidence, noteText) {
  const ev = words(evidence);
  if (!ev.length) return 0;
  const note = new Set(words(noteText));
  return ev.filter(w => note.has(w)).length / ev.length;
}

/** Strips markdown fences and grabs the first JSON object in Claude's reply. */
export function parseJsonReply(reply) {
  if (typeof reply !== 'string') throw new Error('Empty reply from Claude');
  const cleaned = reply.replace(/```(?:json)?/gi, '').trim();
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  if (start === -1 || end <= start) throw new Error('Claude did not return JSON');
  return JSON.parse(cleaned.slice(start, end + 1));
}

/**
 * Checks Claude's result against the original note.
 * Returns { result, warnings } — warnings are shown to the user so they know what was corrected.
 */
export function validateAiResult(raw, noteText) {
  const warnings = [];
  const lowerNote = noteText.toLowerCase();
  const out = {
    title: typeof raw?.title === 'string' && raw.title.trim() ? raw.title.trim().slice(0, 80) : 'Untitled note',
    summary: typeof raw?.summary === 'string' ? raw.summary.trim() : '',
    project: typeof raw?.project === 'string' && raw.project.trim() ? raw.project.trim().slice(0, 40) : null,
    items: [],
  };

  const items = Array.isArray(raw?.items) ? raw.items : [];
  for (const it of items) {
    const task = typeof it?.task === 'string' ? it.task.trim() : '';
    if (task.length < 3) continue;

    // 1. The task must come from the note, not from Claude's imagination.
    const evidence = typeof it.evidence === 'string' ? it.evidence : task;
    if (evidenceScore(evidence, noteText) < 0.5 && evidenceScore(task, noteText) < 0.4) {
      warnings.push(`Dropped "${task}" because it isn't in the note.`);
      continue;
    }

    // 2. Owners must be named in the note (or be Me/Team).
    let owner = typeof it.owner === 'string' && it.owner.trim() ? it.owner.trim() : null;
    if (owner && !['Me', 'Team'].includes(owner) && !lowerNote.includes(owner.toLowerCase().split(' ')[0])) {
      warnings.push(`Removed owner "${owner}" from "${task}" because that name isn't in the note.`);
      owner = null;
    }

    // 3. Dates must be real calendar dates.
    let due = typeof it.due === 'string' ? it.due.trim() : null;
    if (due && !parseISODate(due)) {
      warnings.push(`Ignored invalid date "${due}" on "${task}".`);
      due = null;
    }

    const priority = PRIORITIES.has(String(it.priority).toLowerCase()) ? String(it.priority).toLowerCase() : 'medium';
    out.items.push({ task: task.slice(0, 200), owner, due, priority, evidence: evidence.slice(0, 300) });
  }

  if (!out.summary) out.summary = `${out.items.length} action item(s) found.`;
  return { result: out, warnings };
}
