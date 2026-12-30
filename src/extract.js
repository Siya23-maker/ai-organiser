// "Smart rules" extractor: works with no AI and no internet.
// It is also the safety net when the Claude call fails, and the checker
// we use to sanity-check what Claude returns (see validate.js).

import { findDueDate } from './dates.js';

const NOT_NAMES = new Set([
  'I', 'We', 'You', 'They', 'He', 'She', 'It', 'The', 'A', 'An', 'This', 'That', 'Then', 'And', 'But',
  'So', 'Also', 'Need', 'Needs', 'Please', 'Remember', 'Remind', 'Todo', 'Action', 'Actions', 'Note', 'Notes',
  'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday', 'Today', 'Tomorrow',
  'January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October',
  'November', 'December', 'Jan', 'Feb', 'Mar', 'Apr', 'Jun', 'Jul', 'Aug', 'Sep', 'Sept', 'Oct', 'Nov', 'Dec',
  'Next', 'Someone', 'Somebody', 'Everyone', 'Team', 'Meeting', 'Call', 'Email', 'Send', 'Book', 'Check',
  'Follow', 'Ask', 'Make', 'Get', 'Buy', 'Pay', 'Fix', 'Finish', 'Submit', 'Update', 'Review', 'Prepare',
  'Okay', 'Ok', 'Um', 'Uh', 'Yeah', 'Hi', 'Hello', 'Agenda', 'Decisions', 'Decision', 'Attendees', 'Urgent',
  'Important', 'Maybe', 'Let', "Let's", 'Lets', 'Who', 'What', 'When', 'Where', 'Why', 'How', 'If', 'Or',
  'My', 'Our', 'Your', 'Their', 'His', 'Her', 'No', 'Yes', 'Not', 'For', 'To', 'On', 'By', 'In', 'At',
  'Still', 'Just', 'Only', 'Can', 'Could', 'Should', 'Would', 'Will', 'Must', 'TBD', 'FYI', 'ASAP',
]);

const ACTION_VERBS = [
  'send', 'call', 'email', 'book', 'buy', 'pay', 'fix', 'finish', 'submit', 'update', 'review', 'prepare',
  'write', 'draft', 'share', 'schedule', 'organise', 'organize', 'order', 'collect', 'confirm', 'check',
  'follow up', 'reply', 'phone', 'remind', 'set up', 'setup', 'create', 'build', 'test', 'deploy', 'push',
  'apply', 'print', 'sign', 'clean', 'renew', 'cancel', 'arrange', 'plan', 'research', 'read', 'record',
  'upload', 'post', 'invite', 'ask', 'get', 'make', 'bring', 'pick up', 'drop off', 'register', 'study',
  'practise', 'practice', 'design', 'refactor', 'deliver', 'quote', 'invoice', 'install', 'move', 'find',
  'look into', 'look at', 'learn', 'renew', 'decide', 'service', 'do', 'start', 'sort out', 'figure out',
];

const ACTION_CUES = [
  /\b(?:todo|to-do|action(?: item)?|ai)\s*[:\-]/i,
  /^\s*(?:[-*•]\s*)?\[\s?\]/,
  /\b(?:will|'ll|shall)\s+\w+/i,
  /\b(?:need|needs|have|has|got) to\b/i,
  /\bneeds? (?:a|an|fixing|sorting|service|servicing)\b/i,
  /\b(?:must|should)\s+\w+/i,
  /\b(?:remember|don'?t forget|make sure) to\b/i,
  /\basked (?:me|us|you) to\b/i,
  /\b(?:can you|could you|please)\s+\w+/i,
  /\b(?:let'?s|lets)\s+\w+/i,
  /\b(?:assigned to|owner\s*[:\-]|follow[- ]?up)\b/i,
  /\b(?:by|before|due)\s+(?:today|tomorrow|tonight|next|end of|eod|eow|\d|mon|tue|wed|thu|fri|sat|sun|jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)/i,
];

const HIGH = /\b(urgent|asap|a\.s\.a\.p|critical|important|top priority|high priority|immediately|must|deadline|!!+)\b|!!/i;
const LOW = /\b(when you can|no rush|low priority|someday|if (?:there'?s|we have) time|nice to have|maybe)\b/i;

const NAME = "[A-Z][a-z]+(?:[-'][A-Z]?[a-z]+)?";

function cleanName(n) {
  if (!n) return null;
  const name = n.trim().replace(/[.,:;!?]+$/, '');
  if (!name || NOT_NAMES.has(name)) return null;
  return name;
}

/** Works out who should do a task. Returns a name, "Me", "Team" or null. */
export function findOwner(sentence) {
  const s = sentence.trim();
  const patterns = [
    new RegExp(`@(${NAME})`),
    new RegExp(`\\b(?:assigned to|owner\\s*[:\\-]|for)\\s+(${NAME})\\b`),
    new RegExp(`\\((${NAME})\\)`),
    new RegExp(`\\b(${NAME})\\s+(?:will|'ll|shall|is going to|to|needs to|has to|must|should|can)\\b`),
    new RegExp(`\\b(${NAME})\\s*(?:&|and)\\s*${NAME}\\s+(?:will|to|need)`),
    new RegExp(`^\\s*(?:[-*•]\\s*)?(?:\\[\\s?\\]\\s*)?(${NAME})\\s*[:\\-–]\\s+`),
    new RegExp(`\\b(?:ask|remind|tell)\\s+(${NAME})\\s+to\\b`),
  ];
  for (const re of patterns) {
    const m = s.match(re);
    if (m) {
      const name = cleanName(m[1]);
      if (name) return name;
    }
  }
  if (/\b(?:I|I'll|I will|I need|I have|I must|I should|me to|remind me|remember to|don'?t forget)\b/.test(s)) return 'Me';
  if (/\b(?:we|we'll|we will|we need|let'?s|lets|everyone|the team)\b/i.test(s)) return 'Team';
  return null;
}

export function findPriority(sentence, dueISO, todayISO) {
  if (HIGH.test(sentence)) return 'high';
  if (LOW.test(sentence)) return 'low';
  if (dueISO && todayISO && dueISO <= todayISO) return 'high';
  return 'medium';
}

function startsWithVerb(s) {
  const t = s.toLowerCase()
    .replace(/^\s*(?:[-*•]|\d+[.)])?\s*(?:\[\s?\]\s*)?/, '')
    .replace(/^(?:(?:urgent|asap|important|todo|maybe|also|so|um|uh|oh|okay|ok|and)\b[\s:!,-]*)+/, '');
  return ACTION_VERBS.some(v => t.startsWith(v + ' '));
}

export function isAction(sentence) {
  const s = sentence.trim();
  if (s.length < 6) return false;
  if (/\?\s*$/.test(s) && !/\b(can you|could you)\b/i.test(s)) return false; // open questions
  if (/\b(?:done|completed|finished|sorted|already)\b/i.test(s) && !/\bnot (?:done|finished)\b/i.test(s)) return false;
  return ACTION_CUES.some(re => re.test(s)) || startsWithVerb(s);
}

/** Splits messy notes into sentence-sized pieces, keeping bullet points intact. */
export function splitSentences(text) {
  const out = [];
  for (const rawLine of text.replace(/\r/g, '').split('\n')) {
    const line = rawLine.trim();
    if (!line) continue;
    const parts = line
      .split(/(?<=[.!?])\s+|;\s+/)
      .flatMap(p => p.split(/,?\s+(?:and|also|oh and|so|and um|um)\s+(?=(?:i|i'll|i'm|remember|we|we'll|you|also|oh|um|mom|dad)\b)/i));
    for (const p of parts) {
      const piece = p.trim();
      if (piece) out.push(piece);
    }
  }
  return out;
}

/** Turns a sentence into a short task, e.g. "Sipho will send the quote by Friday." -> "Send the quote" */
export function toTaskText(sentence, owner, phrase) {
  let t = sentence.trim();
  t = t.replace(/^\s*(?:[-*•]|\d+[.)])\s*/, '').replace(/^\[\s?\]\s*/, '');
  t = t.replace(/^(?:todo|to-do|action(?: item)?|ai)\s*[:\-]\s*/i, '');
  t = t.replace(/^(?:(?:urgent|asap|important|okay|ok|so|um|uh|oh|and|also|maybe)\b[\s:!,-]*)+/i, '');
  if (owner && owner !== 'Me' && owner !== 'Team') {
    t = t.replace(new RegExp(`^@?${owner}\\s*[:\\-–]\\s*`), '');
    t = t.replace(new RegExp(`^@?${owner}\\s+(?:will|'ll|shall|is going to|to|needs to|has to|must|should|can)\\s+`), '');
    t = t.replace(new RegExp(`\\s*\\(${owner}\\)`), '').replace(new RegExp(`\\s*@${owner}\\b`), '');
  }
  t = t.replace(/^(?:I|we)\s+(?:will|need to|have to|must|should|'ll)\s+/i, '');
  t = t.replace(/^(?:today|tonight|tomorrow)\s+(?:I|we)\s+(?:will|need to|have to|must|should)\s+/i, '');
  t = t.replace(/^(?:I'll|we'll|let'?s|lets|please|can you|could you|remember to|don'?t forget to|make sure to|remind me to)\s+/i, '');
  t = t.replace(/^(?:also|just|please)\s+/i, '');
  if (phrase) {
    const esc = phrase.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    t = t.replace(new RegExp(`\\s*,?\\s*(?:\\b(?:by|before|on|due|until|till|for)\\s+)?(?:the\\s+)?\\b${esc}\\b`, 'i'), '');
  }
  t = t.replace(/\b(?:urgent|asap)\b[:!]*/gi, '').replace(/\s{2,}/g, ' ').replace(/[\s,;:\-]+$/, '').replace(/[.!]+$/, '').trim();
  if (!t) t = sentence.trim();
  return t.charAt(0).toUpperCase() + t.slice(1);
}

function findProject(text) {
  const tag = text.match(/#([A-Za-z][\w-]+)/);
  if (tag) return tag[1];
  const p = text.match(/\b(?:project|re|subject|meeting)\s*[:\-]\s*([^\n.]{2,40})/i);
  return p ? p[1].trim() : null;
}

function makeSummary(sentences, actions) {
  const actionSet = new Set(actions.map(a => a.source));
  const info = sentences.slice(1).filter(s => !actionSet.has(s) && s.length > 15 && !/^\s*(?:attendees|agenda)\b/i.test(s));
  const key = info.filter(s => /\b(decided|agreed|discussed|update|plan|issue|problem|launch|deadline|budget|client)\b/i.test(s));
  const picked = (key.length ? key : info).slice(0, 2)
    .map(s => s.replace(/^[-*•]\s*/, '').replace(/^(?:(?:um|uh|so|okay|ok|oh|and)\b[\s,]*)+/i, ''))
    .map(s => s.charAt(0).toUpperCase() + s.slice(1));
  const owned = actions.filter(a => a.owner).length;
  const dated = actions.filter(a => a.due).length;
  const tail = actions.length
    ? `${actions.length} action item${actions.length === 1 ? '' : 's'} (${owned} with an owner, ${dated} with a due date).`
    : 'No clear action items found.';
  return [...picked, tail].join(' ');
}

/**
 * Main entry point. Returns { title, summary, project, items: [{ task, owner, due, priority, evidence }] }
 */
export function extractNotes(text, today = new Date()) {
  const todayISO = new Date(today.getFullYear(), today.getMonth(), today.getDate())
    .toLocaleDateString('en-CA');
  const sentences = splitSentences(text);
  const items = [];
  for (const s of sentences) {
    if (!isAction(s)) continue;
    const due = findDueDate(s, today);
    const owner = findOwner(s);
    const task = toTaskText(s, owner, due?.phrase);
    if (task.length < 3) continue;
    items.push({
      task,
      owner,
      due: due?.date ?? null,
      priority: findPriority(s, due?.date, todayISO),
      evidence: s,
      source: s,
    });
  }
  let firstLine = text.trim().split('\n')[0].replace(/^[#\s]+/, '').replace(/\s+#\w+/g, '').trim();
  if (firstLine.length > 60) firstLine = firstLine.slice(0, 60).replace(/\s+\S*$/, '') + '…';
  return {
    title: firstLine || 'Untitled note',
    summary: makeSummary(sentences, items),
    project: findProject(text),
    items: items.map(({ source, ...rest }) => rest),
  };
}
