import { extractNotes } from './src/extract.js';
import { organiseWithClaude, askClaude, DEFAULT_MODEL } from './src/claude.js';
import {
  emptyState, addNote, toggleDone, updateItem, deleteNote, buckets, planDay, groupBy,
  searchNotes, contextForAi,
} from './src/store.js';
import { daysBetween } from './src/dates.js';

const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];
const STORE_KEY = 'ai-organiser:v1';
const KEY_KEY = 'ai-organiser:key';
const MODEL_KEY = 'ai-organiser:model';
const RULES_KEY = 'ai-organiser:rules';

// ---------- storage (wrapped: localStorage can be blocked) ----------
const safe = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch { /* ignore */ } },
  del(k) { try { localStorage.removeItem(k); } catch { /* ignore */ } },
};
let state = (() => { try { return JSON.parse(safe.get(STORE_KEY)) || emptyState(); } catch { return emptyState(); } })();
const save = () => { safe.set(STORE_KEY, JSON.stringify(state)); render(); };

const todayISO = () => new Date().toLocaleDateString('en-CA');

// ---------- which "brain" are we using? ----------
let serverAI = false;
function mode() {
  if (safe.get(RULES_KEY) === '1') return 'rules';
  if (serverAI) return 'server';
  if (safe.get(KEY_KEY)) return 'browser';
  return 'rules';
}
function modeLabel() {
  return { server: 'Claude AI · via local server', browser: 'Claude AI · your key', rules: 'Smart rules · no AI' }[mode()];
}
async function detectServer() {
  try {
    const r = await fetch('api/health', { cache: 'no-store' });
    if (r.ok) serverAI = (await r.json()).ai === true;
  } catch { serverAI = false; }
  renderMode();
}
function renderMode() {
  const b = $('#modeBadge');
  b.textContent = modeLabel();
  b.classList.toggle('ai', mode() !== 'rules');
  $('#modeExplain').innerHTML = {
    server: 'Claude is reading your notes through the local server. Your API key stays in the <code>.env</code> file on your computer.',
    browser: 'Claude is reading your notes using the key saved in this browser.',
    rules: 'No AI key found, so the app uses <b>Smart rules</b>: pattern matching for owners ("Alex will…", "@Sipho", "(Siya)"), dates ("by Friday", "15/01", "next week") and urgency. It works offline. Add a Claude key below, or run the local server, for better results.',
  }[mode()];
}

// ---------- organise ----------
async function organise() {
  const text = $('#noteInput').value.trim();
  if (text.length < 5) return toast('Paste or type a note first');
  const btn = $('#organiseBtn');
  btn.disabled = true;
  btn.innerHTML = '<span class="spinner"></span> Organising…';
  const now = new Date();
  let result, warnings = [], used = mode();

  try {
    if (used === 'server') {
      const r = await fetch('api/organise', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ text, today: now.toISOString() }),
      });
      const data = await r.json();
      if (!r.ok) throw new Error(data.error || 'Server error');
      ({ result, warnings } = data);
    } else if (used === 'browser') {
      ({ result, warnings } = await organiseWithClaude(text, now, {
        apiKey: safe.get(KEY_KEY), model: safe.get(MODEL_KEY) || DEFAULT_MODEL, fromBrowser: true,
      }));
    } else {
      result = extractNotes(text, now);
    }
  } catch (err) {
    // AI failed (no internet, bad key, rate limit…) — fall back so the user never loses the note.
    result = extractNotes(text, now);
    warnings = [`Claude couldn't be reached (${err.message}). Used Smart rules instead.`];
    used = 'rules';
  }

  const out = addNote(state, { text, result, mode: used, warnings }, now);
  state = out.state;
  save();
  showResult(result, warnings, out, used);
  $('#noteInput').value = '';
  btn.disabled = false;
  btn.textContent = 'Organise';
}

function showResult(result, warnings, { added, merged }, used) {
  const el = $('#result');
  el.hidden = false;
  const items = result.items.map(i => `<li><b>${esc(i.task)}</b> ${pills(i)}</li>`).join('') || '<li class="muted">No action items found.</li>';
  el.innerHTML = `
    <div class="card summary">
      <h2>${esc(result.title)}</h2>
      <p>${esc(result.summary)}</p>
      <ul>${items}</ul>
      <p class="muted small">${added} new task${added === 1 ? '' : 's'} added${merged ? `, ${merged} merged with tasks you already had` : ''} · ${used === 'rules' ? 'Smart rules' : 'Claude'}</p>
      ${warnings.length ? `<div class="warn"><b>Checked and corrected:</b><ul>${warnings.map(w => `<li>${esc(w)}</li>`).join('')}</ul></div>` : ''}
      <div class="row"><button class="primary" data-go="actions">See all actions →</button></div>
    </div>`;
}

// ---------- rendering ----------
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function dueLabel(due) {
  if (!due) return '<span class="pill none">no date</span>';
  const d = daysBetween(todayISO(), due);
  const nice = new Date(due + 'T00:00').toLocaleDateString('en-ZA', { weekday: 'short', day: 'numeric', month: 'short' });
  if (d < 0) return `<span class="pill late">overdue · ${nice}</span>`;
  if (d === 0) return '<span class="pill late">today</span>';
  if (d === 1) return '<span class="pill">tomorrow</span>';
  return `<span class="pill">${nice}</span>`;
}
function pills(i) {
  return `<span class="meta">
    <span class="pill ${i.priority}">${i.priority}</span>
    ${i.owner ? `<span class="pill">👤 ${esc(i.owner)}</span>` : '<span class="pill none">no owner</span>'}
    ${dueLabel(i.due)}
    ${i.project ? `<span class="pill"># ${esc(i.project)}</span>` : ''}
  </span>`;
}
function itemHTML(i) {
  return `<div class="item ${i.done ? 'done' : ''}" data-id="${i.id}">
    <input type="checkbox" ${i.done ? 'checked' : ''} aria-label="Mark done">
    <div>
      <div class="task">${esc(i.task)}</div>
      ${pills(i)}
      ${i.evidence ? `<div class="evidence">“${esc(i.evidence)}”</div>` : ''}
      <div class="edit-row" hidden>
        <input type="text" class="e-owner" placeholder="Owner" value="${esc(i.owner || '')}">
        <input type="date" class="e-due" value="${i.due || ''}">
        <select class="e-pri">${['high', 'medium', 'low'].map(p => `<option ${p === i.priority ? 'selected' : ''}>${p}</option>`).join('')}</select>
        <button class="e-save">Save</button>
      </div>
    </div>
    <div class="item-actions"><button class="e-toggle" title="Edit">Edit</button></div>
  </div>`;
}

function renderBoard() {
  const group = $('#groupBy').value;
  const showDone = $('#showDone').checked;
  const q = $('#filter').value.toLowerCase();
  const items = state.items.filter(i => !q || `${i.task} ${i.owner} ${i.project}`.toLowerCase().includes(q));
  const board = $('#board');
  if (!state.items.length) {
    board.innerHTML = '<div class="empty">No tasks yet. Organise a note on the <b>Capture</b> tab.</div>';
    return;
  }
  let sections = [];
  if (group === 'due') {
    const b = buckets(items, todayISO());
    sections = [['Overdue', b.overdue, 'overdue'], ['Today', b.today], ['Next 7 days', b.week], ['Later', b.later], ['No date', b.noDate]];
    if (showDone) sections.push(['Done', b.done]);
  } else {
    const g = groupBy(items, group);
    const order = group === 'priority' ? ['high', 'medium', 'low'] : Object.keys(g).sort();
    sections = order.filter(k => g[k]).map(k => [k, g[k]]);
    if (showDone) sections.push(['Done', items.filter(i => i.done)]);
  }
  board.innerHTML = sections.filter(([, list]) => list.length).map(([name, list, cls]) =>
    `<div class="group"><h3 class="${cls || ''}">${esc(name)} <span class="count">${list.length}</span></h3>${list.map(itemHTML).join('')}</div>`,
  ).join('') || '<div class="empty">Nothing matches.</div>';
}

function renderPlan() {
  const t = todayISO();
  $('#planTitle').textContent = new Date().toLocaleDateString('en-ZA', { weekday: 'long', day: 'numeric', month: 'long' });
  const plan = planDay(state.items, t);
  $('#planList').innerHTML = plan.length
    ? plan.map(i => `<li>${itemHTML(i)}</li>`).join('')
    : '<li class="muted">Nothing to plan yet — add a note first.</li>';
  const b = buckets(state.items, t);
  const open = state.items.filter(i => !i.done).length;
  $('#planStats').innerHTML = [
    ['Open', open], ['Overdue', b.overdue.length], ['Due today', b.today.length],
    ['This week', b.week.length], ['Done', b.done.length],
  ].map(([k, v]) => `<div class="stat"><b>${v}</b>${k}</div>`).join('');
}

function renderNotes() {
  $('#notesList').innerHTML = state.notes.length ? state.notes.map(n => `
    <div class="card note-card">
      <details>
        <summary>${esc(n.title)} <span class="muted small">· ${new Date(n.createdAt).toLocaleString('en-ZA')} · ${n.mode === 'rules' ? 'Smart rules' : 'Claude'}</span></summary>
        <p>${esc(n.summary)}</p>
        <pre>${esc(n.text)}</pre>
        ${n.warnings?.length ? `<div class="warn">${n.warnings.map(esc).join('<br>')}</div>` : ''}
        <div class="row"><button class="danger" data-del-note="${n.id}">Delete note and its tasks</button></div>
      </details>
    </div>`).join('') : '<div class="empty">No notes yet.</div>';
}

function render() {
  const open = state.items.filter(i => !i.done).length;
  $('#openCount').textContent = open || '';
  renderBoard();
  renderPlan();
  renderNotes();
}

// ---------- ask ----------
async function ask() {
  const q = $('#askInput').value.trim();
  if (!q) return;
  const out = $('#askAnswer');
  if (!state.notes.length) { out.innerHTML = '<p class="muted">Add some notes first.</p>'; return; }
  out.innerHTML = '<span class="spinner"></span> Thinking…';
  const m = mode();
  try {
    if (m === 'server') {
      const r = await fetch('api/ask', { method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ question: q, context: contextForAi(state), today: new Date().toISOString() }) });
      const data = await r.json();
      if (!r.ok) throw new Error(data.error);
      out.textContent = data.answer;
      return;
    }
    if (m === 'browser') {
      out.textContent = await askClaude(q, contextForAi(state), new Date(), {
        apiKey: safe.get(KEY_KEY), model: safe.get(MODEL_KEY) || DEFAULT_MODEL, fromBrowser: true });
      return;
    }
  } catch (err) {
    toast(`Claude unavailable (${err.message}) — showing keyword matches`);
  }
  const hits = searchNotes(state, q);
  out.innerHTML = hits.length
    ? `<p class="muted small">Keyword matches (add a Claude key for real answers):</p>` + hits.map(h => h.type === 'item'
      ? `<div class="hit">✅ <b>${esc(h.item.task)}</b> ${pills(h.item)}</div>`
      : `<div class="hit">📝 <b>${esc(h.note.title)}</b><br><span class="muted">${esc(h.note.summary)}</span></div>`).join('')
    : '<p class="muted">Nothing found in your notes.</p>';
}

// ---------- dictation (Web Speech API, Chrome/Edge) ----------
function setupMic() {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  const btn = $('#micBtn');
  if (!SR) { btn.hidden = true; return; }
  const rec = new SR();
  rec.lang = 'en-ZA';
  rec.continuous = true;
  rec.interimResults = false;
  let on = false;
  rec.onresult = e => {
    const said = [...e.results].slice(e.resultIndex).map(r => r[0].transcript).join(' ');
    const box = $('#noteInput');
    box.value = (box.value ? box.value.trimEnd() + ' ' : '') + said.trim() + '.';
  };
  rec.onend = () => { on = false; btn.classList.remove('mic-on'); btn.textContent = '🎙 Dictate'; };
  btn.onclick = () => {
    if (on) return rec.stop();
    try { rec.start(); on = true; btn.classList.add('mic-on'); btn.textContent = '■ Stop'; } catch { /* already started */ }
  };
}

// ---------- events ----------
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toast.t);
  toast.t = setTimeout(() => t.classList.remove('show'), 3000);
}
function go(tab) {
  $$('.tabs button').forEach(b => b.classList.toggle('active', b.dataset.tab === tab));
  $$('.panel').forEach(p => p.classList.toggle('active', p.id === `tab-${tab}`));
}

document.addEventListener('click', async e => {
  const t = e.target;
  if (t.matches('.tabs button')) go(t.dataset.tab);
  if (t.dataset.go) go(t.dataset.go);
  if (t.id === 'modeBadge') go('settings');
  if (t.dataset.sample) {
    try {
      const r = await fetch(`samples/${t.dataset.sample}`);
      $('#noteInput').value = await r.text();
    } catch { toast('Could not load the sample'); }
  }
  if (t.dataset.delNote && confirmDelete()) { state = deleteNote(state, t.dataset.delNote); save(); }
  const item = t.closest('.item');
  if (item) {
    const id = item.dataset.id;
    if (t.matches('input[type=checkbox]')) { state = toggleDone(state, id); save(); }
    if (t.matches('.e-toggle')) { const r = item.querySelector('.edit-row'); r.hidden = !r.hidden; }
    if (t.matches('.e-save')) {
      state = updateItem(state, id, {
        owner: item.querySelector('.e-owner').value.trim() || null,
        due: item.querySelector('.e-due').value || null,
        priority: item.querySelector('.e-pri').value,
      });
      save();
      toast('Task updated');
    }
  }
});
function confirmDelete() { return window.confirm('Delete this note and the tasks that only came from it?'); }

$('#organiseBtn').onclick = organise;
$('#noteInput').addEventListener('keydown', e => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) organise(); });
$('#askBtn').onclick = ask;
$('#askInput').addEventListener('keydown', e => { if (e.key === 'Enter') ask(); });
['#groupBy', '#showDone'].forEach(s => $(s).addEventListener('change', renderBoard));
$('#filter').addEventListener('input', renderBoard);

$('#saveKey').onclick = () => {
  const k = $('#keyInput').value.trim();
  if (!k.startsWith('sk-ant-')) return toast('That doesn\'t look like a Claude key (starts with sk-ant-)');
  safe.set(KEY_KEY, k);
  $('#keyInput').value = '';
  renderMode();
  toast('Key saved in this browser');
};
$('#clearKey').onclick = () => { safe.del(KEY_KEY); renderMode(); toast('Key removed'); };
$('#modelInput').value = safe.get(MODEL_KEY) || '';
$('#modelInput').addEventListener('change', e => { e.target.value ? safe.set(MODEL_KEY, e.target.value.trim()) : safe.del(MODEL_KEY); });
$('#forceRules').checked = safe.get(RULES_KEY) === '1';
$('#forceRules').addEventListener('change', e => { e.target.checked ? safe.set(RULES_KEY, '1') : safe.del(RULES_KEY); renderMode(); });
$('#exportBtn').onclick = () => {
  const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: `ai-organiser-${todayISO()}.json` });
  a.click();
};
$('#clearAll').onclick = () => {
  if (window.confirm('Delete all notes and tasks from this browser?')) { state = emptyState(); save(); toast('Cleared'); }
};

setupMic();
render();
renderMode();
detectServer();
