import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { extractNotes, findOwner, isAction } from '../src/extract.js';
import { findDueDate } from '../src/dates.js';
import { validateAiResult, parseJsonReply } from '../src/validate.js';
import { emptyState, addNote, buckets, planDay, toggleDone, searchNotes } from '../src/store.js';

// Pin "today" so the tests give the same answer every day: Wednesday 30 Dec 2026.
const TODAY = new Date(2026, 11, 30);
const TODAY_ISO = '2026-12-30';
const sample = name => readFileSync(new URL(`../samples/${name}`, import.meta.url), 'utf8');
const find = (items, word) => items.find(i => i.task.toLowerCase().includes(word));

test('dates: relative phrases become real dates', () => {
  assert.equal(findDueDate('do it today', TODAY).date, '2026-12-30');
  assert.equal(findDueDate('send it tomorrow', TODAY).date, '2026-12-31');
  assert.equal(findDueDate('by Friday', TODAY).date, '2027-01-01');
  assert.equal(findDueDate('by Wednesday', TODAY).date, '2026-12-30');
  assert.equal(findDueDate('next Wednesday', TODAY).date, '2027-01-06');
  assert.equal(findDueDate('next week', TODAY).date, '2027-01-04');
  assert.equal(findDueDate('before 8 January', TODAY).date, '2027-01-08');
  assert.equal(findDueDate('follow up 15/01', TODAY).date, '2027-01-15');
  assert.equal(findDueDate('end of the month', TODAY).date, '2026-12-31');
  assert.equal(findDueDate('on 2027-02-01', TODAY).date, '2027-02-01');
  assert.equal(findDueDate('no date here at all', TODAY), null);
});

test('owners: names, me, team, and nobody', () => {
  assert.equal(findOwner('Alex will fix the form'), 'Alex');
  assert.equal(findOwner('Siya to send the invoice'), 'Siya');
  assert.equal(findOwner('- [ ] Jaques: send list of job types'), 'Jaques');
  assert.equal(findOwner('mockups for the job card screen (Siya) next week'), 'Siya');
  assert.equal(findOwner('I need to finish the README'), 'Me');
  assert.equal(findOwner('We need to decide on hosting'), 'Team');
  assert.equal(findOwner('look into cheaper car insurance'), null);
  // A weekday at the start of a line is not a person.
  assert.equal(findOwner('Friday: send invoice'), null);
});

test('not every sentence is a task', () => {
  assert.equal(isAction('The logo update is already done.'), false);
  assert.equal(isAction('price for hosting?? not decided'), false);
  assert.equal(isAction('Alex will fix the quote form'), true);
});

test('sample 1 - team standup', () => {
  const r = extractNotes(sample('01-team-standup.txt'), TODAY);
  assert.equal(r.project, 'logia');
  const form = find(r.items, 'quote form');
  assert.equal(form.owner, 'Alex');
  assert.equal(form.due, '2026-12-30');
  const invoice = find(r.items, 'invoice');
  assert.equal(invoice.owner, 'Siya');
  assert.equal(invoice.due, '2027-01-01');
  const domain = find(r.items, 'domain');
  assert.equal(domain.priority, 'high');
  assert.equal(domain.due, TODAY_ISO);
  assert.equal(find(r.items, 'logo'), undefined, 'finished work is not a task');
  assert.ok(find(r.items, 'slow images'), 'a task with no owner is still kept');
});

test('sample 2 - rambling voice note', () => {
  const r = extractNotes(sample('02-voice-note-transcript.txt'), TODAY);
  const readme = find(r.items, 'readme');
  assert.equal(readme.owner, 'Me');
  assert.equal(readme.due, TODAY_ISO);
  assert.equal(find(r.items, 'demo video').due, '2026-12-31');
  assert.equal(find(r.items, 'landlord').priority, 'low');
  assert.equal(find(r.items, 'buy data').due, '2027-01-08');
});

test('sample 3 - messy client meeting with checkboxes', () => {
  const r = extractNotes(sample('03-messy-client-meeting.txt'), TODAY);
  assert.equal(r.project, 'maintenance platform');
  assert.equal(find(r.items, 'job types').owner, 'Jaques');
  const mockups = find(r.items, 'mockups');
  assert.equal(mockups.owner, 'Siya');
  assert.equal(mockups.due, '2027-01-04');
  assert.equal(find(r.items, 'follow up').due, '2027-01-15');
  assert.ok(find(r.items, 'whatsapp'));
});

test('sample 4 - no owners, no dates: nothing is made up', () => {
  const r = extractNotes(sample('04-no-owners-no-dates.txt'), TODAY);
  for (const i of r.items) {
    assert.equal(i.due, null);
  }
});

test('AI output is checked: invented owners, dates and tasks are removed', () => {
  const note = 'Alex will fix the quote form by Friday. Send the invoice.';
  const fake = {
    title: 'Standup',
    summary: 'Quick standup.',
    items: [
      { task: 'Fix the quote form', owner: 'Alex', due: '2027-01-01', priority: 'high', evidence: 'Alex will fix the quote form by Friday' },
      { task: 'Send the invoice', owner: 'Thandi', due: '2027-02-30', priority: 'URGENT', evidence: 'Send the invoice' },
      { task: 'Book flights to Durban', owner: null, due: null, priority: 'low', evidence: 'Book flights to Durban' },
    ],
  };
  const { result, warnings } = validateAiResult(fake, note);
  assert.equal(result.items.length, 2);
  assert.equal(result.items[1].owner, null, 'Thandi is not in the note');
  assert.equal(result.items[1].due, null, '30 Feb is not a real date');
  assert.equal(result.items[1].priority, 'medium');
  assert.equal(warnings.length, 3);
});

test('JSON wrapped in markdown fences still parses', () => {
  const obj = parseJsonReply('Here you go:\n```json\n{"title":"x","items":[]}\n```');
  assert.equal(obj.title, 'x');
});

test('store: tasks from all notes in one place, duplicates merged', () => {
  let state = emptyState();
  const n1 = extractNotes(sample('01-team-standup.txt'), TODAY);
  ({ state } = addNote(state, { text: 'n1', result: n1, mode: 'rules' }, TODAY));
  const again = { title: 't', summary: 's', project: null,
    items: [{ task: 'Send the invoice to Wicus', owner: 'Siya', due: '2026-12-31', priority: 'medium', evidence: 'x' }] };
  const res = addNote(state, { text: 'n2', result: again, mode: 'rules' }, TODAY);
  assert.equal(res.merged, 1);
  assert.equal(res.added, 0);
  assert.equal(find(res.state.items, 'invoice').due, '2026-12-31', 'earlier date wins');

  const b = buckets(res.state.items, TODAY_ISO);
  assert.ok(b.today.length >= 2);
  assert.ok(b.noDate.length >= 1);

  const plan = planDay(res.state.items, TODAY_ISO);
  assert.equal(plan.length, 3);
  assert.ok(plan.every(i => !i.done));

  const done = toggleDone(res.state, plan[0].id);
  assert.equal(buckets(done.items, TODAY_ISO).done.length, 1);

  assert.ok(searchNotes(res.state, 'what about the invoice?').length > 0);
});

test('Claude call: correct request is sent and the reply is checked', async () => {
  let sent;
  const fakeFetch = async (url, init) => {
    sent = { url, init, body: JSON.parse(init.body) };
    return {
      ok: true,
      json: async () => ({ content: [{ type: 'text', text: '```json\n' + JSON.stringify({
        title: 'Standup', summary: 'Form and invoice.', project: 'logia',
        items: [
          { task: 'Fix the quote form', owner: 'Alex', due: '2027-01-01', priority: 'high', evidence: 'Alex will fix the quote form by Friday' },
          { task: 'Call the bank', owner: 'Bongani', due: null, priority: 'low', evidence: 'Call the bank' },
        ],
      }) + '\n```' }] }),
    };
  };
  const { organiseWithClaude } = await import('../src/claude.js');
  const { result, warnings } = await organiseWithClaude('Alex will fix the quote form by Friday.', TODAY,
    { apiKey: 'sk-ant-test', fetchImpl: fakeFetch, fromBrowser: true });
  assert.equal(sent.url, 'https://api.anthropic.com/v1/messages');
  assert.equal(sent.init.headers['x-api-key'], 'sk-ant-test');
  assert.equal(sent.init.headers['anthropic-dangerous-direct-browser-access'], 'true');
  assert.match(sent.body.messages[0].content, /Today is Wednesday 2026-12-30/);
  assert.equal(result.items.length, 1, 'the made-up "Call the bank" task is dropped');
  assert.equal(warnings.length, 1);
});

test('Claude errors are passed back so the app can fall back to Smart rules', async () => {
  const { organiseWithClaude } = await import('../src/claude.js');
  const fakeFetch = async () => ({ ok: false, status: 401, json: async () => ({ error: { message: 'invalid x-api-key' } }) });
  await assert.rejects(organiseWithClaude('x will do y', TODAY, { apiKey: 'bad', fetchImpl: fakeFetch }), /invalid x-api-key/);
});
