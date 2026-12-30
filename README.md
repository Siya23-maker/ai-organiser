# AI Organiser

**Messy notes in. Clear actions out.**

Paste meeting notes, a voice-note transcript or a brain dump. AI Organiser gives you a short summary and a list of action items, each with an **owner**, a **due date** and a **priority** when the note gives them. Every task from every note is kept in **one place**, so you can see what's overdue, what's due today, what's done and what matters most.

🔗 **Live demo:** https://siya23-maker.github.io/ai-organiser/
🎥 **Demo video (2:52):** https://youtu.be/adCQqqbcvYc. Recorded in Smart rules mode, with AI-generated narration.

Built by **Siyamthanda Mgqoboka** for The Innoverse Junior Developer mini project.

---

## Why I built it this way

I juggle a lot at once: job applications, client work for my small dev company (Logia), family errands and studying. My notes live everywhere: WhatsApp voice notes, scribbles after client calls, standup notes. The problem isn't writing things down; it's that the **action items get lost** inside the notes. So the tool focuses on three questions:

1. **What do I have to do?** (and who has to do the rest)
2. **When is it due?**
3. **What should I do first today?**

## Features

| | |
|---|---|
| **Capture** | Paste or **dictate** (🎙 uses the browser's speech recognition) any messy text. Four sample notes are built in. |
| **Summary + actions** | Each note gets a title, a 2–3 sentence summary and action items with owner, due date, priority and the exact words they came from. |
| **One list for everything** | Tasks from all notes are merged into one board. If the same task shows up in two notes, it's **merged, not duplicated**, and keeps the earliest date. |
| **Actions board** | Grouped by Overdue / Today / Next 7 days / Later / No date, or by owner, project or priority. Tick off, edit owner/date/priority, filter. |
| **Plan my day** | Top 3 things to focus on today: overdue and urgent first, then soonest. Other people's tasks only appear if they're urgent. |
| **Ask your notes** | "What did we decide about hosting?" Claude answers from your notes only; offline it falls back to keyword search. |
| **Works without AI** | No key? It still works using "Smart rules" (pattern matching), so the live demo always runs. |

## How it uses AI

There are three modes. The badge in the top-right shows which one is active.

| Mode | When | Where the API key lives |
|---|---|---|
| **Claude via local server** (recommended) | You run `node server.js` with a key in `.env` | On your machine only, never in the browser or on GitHub |
| **Claude with your own key** | Live demo → Settings → paste a key | In your browser's localStorage only |
| **Smart rules** | No key, or Claude fails | No AI. Rules for names, dates and urgency |

Claude (model `claude-haiku-5-5` by default, which is fast and cheap) gets a prompt with **today's date** so it can turn "by Friday" into a real date, and it must reply in strict JSON (see [`src/claude.js`](src/claude.js)).

### I don't trust the AI blindly

Every Claude reply goes through [`src/validate.js`](src/validate.js) before anything is saved:

- **Made-up tasks are dropped.** Each task must quote the words it came from, and those words must really be in the note.
- **Made-up owners are removed.** If Claude says "Thandi" but no Thandi is in the note, the owner becomes "no owner".
- **Impossible dates are cleared** (e.g. 30 February).
- **Bad priorities** become `medium`.
- The user **sees every correction** ("Checked and corrected: …") instead of it happening silently.
- If Claude can't be reached (no internet, bad key, rate limit), the note is **still organised** with Smart rules and nothing is lost.

## Tricky cases it handles

| Case | What happens |
|---|---|
| No owner ("Someone should look at the slow images") | Kept as a task, marked **no owner** |
| No date ("look into cheaper car insurance") | Kept, goes under **No date**; it never invents one |
| Already finished ("The logo update is already done") | **Not** a task |
| Open question ("price for hosting?? not decided") | **Not** a task |
| Rambling lowercase voice note | Split into separate tasks on "and", "also", "oh and" |
| Relative dates | "today", "tomorrow", "by Friday", "next week", "end of the month", "on the 25th", "15/01" (SA day/month order), "8 January" |
| "Me" vs "Team" | "I need to…" → **Me**; "We need to…" → **Team** |
| Urgency | "URGENT", "ASAP", or due today → **high**; "no rush", "maybe" → **low** |
| Same task in two notes | **Merged** into one |

## Run it

### Option 1: the live link (no setup)
Open https://siya23-maker.github.io/ai-organiser/. It runs in Smart rules mode. To use Claude, go to **Settings** and paste your own Anthropic API key.

### Option 2: locally with Claude (recommended)
Needs **Node.js 18+**. No packages to install.

```bash
git clone https://github.com/Siya23-maker/ai-organiser.git
cd ai-organiser
cp .env.example .env        # Windows: copy .env.example .env
# open .env and paste your key: ANTHROPIC_API_KEY=sk-ant-...
node server.js
```
Open http://localhost:3000. The badge should say **Claude AI · via local server**.

Get a key at https://console.anthropic.com. `.env` is in `.gitignore`, so the key never goes to GitHub, and the server refuses to serve `.env` to the browser.

### Run the tests
```bash
npm test
```
12 tests cover date parsing, owner detection, all four sample notes, the AI-output checker (made-up owners, dates and tasks), JSON parsing, merging duplicates, and the Claude request itself (with a fake `fetch`, so no key is needed).

## Test notes

The brief asked for at least three different sets of notes. There are four in [`samples/`](samples/):

| File | What it tests |
|---|---|
| `01-team-standup.txt` | Clean meeting notes with names, weekdays, "URGENT", a finished item and an ownerless task |
| `02-voice-note-transcript.txt` | Rambling lowercase voice note, no punctuation between tasks, "no rush", "on the 25th" |
| `03-messy-client-meeting.txt` | Checkboxes, `(Siya)` and `Jaques:` owner styles, `15/01` date, "next week", an open question |
| `04-no-owners-no-dates.txt` | Brain dump with **no owners and no dates**. Checks that nothing is invented |

## Design decisions

- **Plain HTML, CSS and JavaScript, no framework.** The app is small, so a framework would add a build step and slow down the live demo. The logic is in small ES modules in `src/` that run in both the browser and Node, so the same code is tested.
- **The logic is kept apart from the screen.** `extract.js` (rules), `claude.js` (AI), `validate.js` (checking the AI), `store.js` (one list of tasks) and `dates.js` are pure functions. `app.js` only draws the screen. That's what made it easy to test.
- **A tiny Node server** instead of putting the key in the frontend. It's the simplest safe way to call Claude without exposing a key.
- **Smart rules as a fallback, not a replacement.** Claude understands messy language far better, but the app should never break because an API is down.
- **localStorage for data.** No accounts or database needed for a personal tool; export to JSON is in Settings.
- **"Evidence" on every task.** Showing the exact words a task came from lets you check it at a glance, and lets the code check Claude.

## How I used AI to build it

I built this with **Claude** as a pair programmer. I described what I wanted, Claude wrote code, and I ran it, tested it and pushed back where it was wrong. AI helped most with:
- planning the structure (rules + Claude + checker + one store),
- writing the date and owner patterns and the tests for them,
- writing the Claude prompt and the JSON checker.

I checked AI output by running the tests on every change, organising all four sample notes, and looking at the real screens in a browser.

## Where the AI got it wrong (and how I handled it)

These are real bugs from building this, caught by the tests and by looking at the output:

1. **The voice note became one giant task.** The first sentence splitter only split after a full stop **followed by a capital letter**. Voice-note transcripts are all lowercase, so the whole transcript was treated as one task. I caught it by printing the result for `02-voice-note-transcript.txt`. The fix splits on any full stop, and also on "and / also / oh and" when a new thought starts (e.g. "…and I'll record the demo video").
2. **Half a date was left in the task.** "We need to decide on hosting before the end of the month" became the task **"Decide on hosting before the"**. The code removed "end of the month" (the date) but left "before the". The fix removes the little words in front of a date too (by / before / on / until / the).
3. **Checkbox owners were missed.** In `- [ ] Jaques: send list of job types`, Jaques wasn't picked up as the owner because the pattern didn't expect `[ ]` before the name. A failing test caught it.
4. **Hidden edit boxes were showing.** The edit row used the HTML `hidden` attribute, but the CSS `display: flex` overrode it, so every task showed its edit form. I spotted it in a screenshot and fixed it in CSS.

The bigger lesson: **AI makes things up when it doesn't know**, so the app checks Claude's answers the same way I checked Claude's code. That's why `validate.js` exists.

## What doesn't work yet / what I'd improve with more time

- **The live Claude call hasn't been run with a real API key yet.** I didn't have API credit when I built this, so the demo video runs in Smart rules mode. The Claude code path (the request, JSON parsing, checking the reply, falling back on errors) is covered by automated tests using a fake `fetch` (tests 8, 11 and 12). Next step: run it with a real key and tune the prompt on the four sample notes.

- **No login or sync.** Data is per browser. Next step: a small database (e.g. Supabase) so phone and laptop share tasks.
- **Smart rules are English-only** and can still miss unusual wording ("Thandi's on the slides"). Claude handles these much better.
- **Dictation** depends on the browser (works in Chrome/Edge, not Firefox).
- **Recurring tasks** ("every Monday") aren't supported.
- **Reminders**: WhatsApp or email reminders for tasks due today.
- **Import voice notes directly**: upload an audio file and transcribe it, instead of pasting a transcript.

## Project structure

```
index.html  styles.css  app.js     the interface
server.js                          local server: serves the app + keeps the Claude key safe
src/extract.js                     Smart rules: tasks, owners, priorities, summary
src/dates.js                       "by Friday" → 2027-01-01
src/claude.js                      Claude prompt + API call
src/validate.js                    checks everything Claude returns
src/store.js                       one list of tasks across notes, merging, buckets, plan my day
samples/                           4 test notes
tests/organiser.test.js            12 tests (node --test)
```

## License
MIT
