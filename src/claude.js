// Talking to Claude (Anthropic Messages API).
// Used by server.js (key stays on the server) and, optionally, straight from the
// browser when someone pastes their own key into Settings on the live demo.

import { parseJsonReply, validateAiResult } from './validate.js';

export const DEFAULT_MODEL = 'claude-haiku-5-5';
const API_URL = 'https://api.anthropic.com/v1/messages';

export function organisePrompt(noteText, todayISO, weekday) {
  return `Today is ${weekday} ${todayISO}. You organise messy notes (meeting notes, voice-note transcripts, brain dumps).

Read the note below and reply with ONLY a JSON object, no other text:
{
  "title": "short title, max 8 words",
  "summary": "2-3 sentence plain-English summary of what the note is about and what was decided",
  "project": "project or area this belongs to, or null",
  "items": [
    {
      "task": "the action, starting with a verb, e.g. 'Send the quote to the client'",
      "owner": "person's name exactly as written in the note, 'Me' if the writer will do it, 'Team' if it's everyone, or null if nobody is named",
      "due": "YYYY-MM-DD worked out from today's date, or null if the note gives no date",
      "priority": "high | medium | low",
      "evidence": "the exact words from the note this task came from"
    }
  ]
}

Rules:
- Only include real actions someone has to do. Not things already done, not open questions.
- Never invent an owner or a date. If the note doesn't say, use null.
- "Friday" means the next Friday on or after today. "Next week" means next Monday.
- Mark priority high if the note says urgent/ASAP/important or it's due today or tomorrow.

NOTE:
"""
${noteText}
"""`;
}

export function askPrompt(question, context, todayISO) {
  return `Today is ${todayISO}. Answer the user's question using ONLY the notes and action items below.
If the answer isn't in them, say you couldn't find it. Keep it short and mention which note it came from.

NOTES AND ACTION ITEMS:
${context}

QUESTION: ${question}`;
}

async function callClaude({ apiKey, model, prompt, maxTokens = 1500, fetchImpl = fetch, fromBrowser = false }) {
  const headers = {
    'content-type': 'application/json',
    'x-api-key': apiKey,
    'anthropic-version': '2023-06-01',
  };
  if (fromBrowser) headers['anthropic-dangerous-direct-browser-access'] = 'true';

  const res = await fetchImpl(API_URL, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      model: model || DEFAULT_MODEL,
      max_tokens: maxTokens,
      messages: [{ role: 'user', content: prompt }],
    }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg = data?.error?.message || `Claude API error ${res.status}`;
    throw new Error(msg);
  }
  return (data.content || []).filter(b => b.type === 'text').map(b => b.text).join('\n');
}

/** Sends a note to Claude and returns a checked result: { result, warnings } */
export async function organiseWithClaude(noteText, today, opts) {
  const todayISO = today.toLocaleDateString('en-CA');
  const weekday = today.toLocaleDateString('en-US', { weekday: 'long' });
  const reply = await callClaude({ ...opts, prompt: organisePrompt(noteText, todayISO, weekday) });
  const raw = parseJsonReply(reply);
  return validateAiResult(raw, noteText);
}

export async function askClaude(question, context, today, opts) {
  const todayISO = today.toLocaleDateString('en-CA');
  return callClaude({ ...opts, prompt: askPrompt(question, context, todayISO), maxTokens: 600 });
}
