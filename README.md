# बोलो खाता · Bolo Khata

**A voice-first udhaar (credit) ledger for kirana shopkeepers.**
The shopkeeper speaks the entry in Hindi or Hinglish. The app reads it back
out loud, in front of the customer, and writes it to the khata.

Built for Build for Bharat (Scaler × Wispr Flow), Round 2.

---

## Run it

```bash
docker compose up --build
```

Then open **http://localhost:3000**

That is the whole setup. There are no API keys, no `.env` file, no
`npm install`, and no network calls at runtime.

> **Open it on `localhost`, not a LAN IP.** Browsers only grant microphone
> access over HTTPS or on `localhost`. On `http://192.168.x.x` the page loads
> but the mic stays silent.

Without Docker:

```bash
node server.js        # Node 18 or newer, no dependencies
npm test              # 52 parser tests
```

---

## Why this needs no keys

Speech **in** and speech **out** both run inside the browser:

| Job | What does it | Key needed |
|---|---|---|
| Hindi speech → text | `SpeechRecognition` (Web Speech API, `hi-IN`) | none |
| Text → spoken Hindi | `SpeechSynthesis` (`hi-IN` voice) | none |
| Understanding the sentence | `src/parser.js`, written for this project | none |
| Storage | `localStorage` | none |

The language understanding is **not** an LLM call. It is a deterministic
parser: a Hindi/Hinglish number grammar, a phonetic name matcher, and an
intent classifier. That choice is deliberate — see *What it depends on* in
the pitch deck. It means the app costs nothing per entry, works on a weak
connection, and cannot be broken by a vendor's price change.

---

## Try it without a microphone

Tap **टेस्ट मोड · Test mode** (top right). Every phrase there runs through
the same parser and the same flow as live speech, so a reviewer can see all
of it on a machine with no mic.

There is also a **"noisy shop"** checkbox, which drops the confidence score
below the save threshold so you can watch the recovery path.

Phrases worth trying, in order:

| Say this | What should happen |
|---|---|
| `शर्मा जी दो किलो चीनी एक सर्फ दो सौ चालीस रुपये उधार` | Card appears, ₹240, saves itself after 3s |
| `गुप्ता आंटी का पांच सौ आ गया` | Payment, balance drops |
| `रमेश का कितना बाकी है` | Two Rameshes exist → asks which, by nickname |
| `वर्मा जी को डेढ़ सौ लिख दो` | "डेढ़ सौ" ≈ "दो सौ" → offers ₹150 / ₹200, saves neither |
| `शर्मा जी दो सौ चालीस नहीं नहीं दो सौ साठ रुपये उधार` | Self-correction → takes ₹260 |
| `मुकेश जी को तीन सौ उधार` | Unknown name → offers to add a customer |
| `सबसे ज्यादा किसका बाकी है` | Speaks the top three dues |

---

## The voice flow

```
hold mic → speak → transcript → parse → is anything uncertain?
                                           │
                     ┌─────────────────────┴─────────────────────┐
                     │ no                                    yes │
                     ▼                                           ▼
          card + spoken read-back                     ask one question
          3s countdown → saves                  (chips: which amount? which
          (Undo / बदलें available)               Ramesh? udhaar or payment?)
                                                            │
                                                            ▼
                                                   answer → card → save
```

The rule the whole app is built on: **an amount we are not sure of is never
saved.** A wrong number in a khata costs the shopkeeper money and a customer
relationship, so every uncertainty becomes a question instead of a guess.

---

## How it handles things going wrong

| Problem | What the app does |
|---|---|
| Background noise | Confidence < 0.6 → nothing saved. Says *"शोर ज्यादा है, एक बार फिर बोलिए"*, highlights the doubtful words in yellow |
| Two readings of an amount | Recognition alternatives are compared; if they disagree on the number, confidence is forced down and both are offered as chips |
| `डेढ़` / `दो`, `सात` / `साठ` | A confusion table for Hindi amount words that sound alike over a counter. Both readings offered, neither assumed |
| Accent, misheard name | Phonetic key collapses aspirated/retroflex pairs and both scripts, so `सरमा`, `शर्मा` and `Sarma` all reach one customer |
| Same first name twice | Asks by nickname: *"कौनसे रमेश? किराना वाले या दूध वाले?"* |
| Unknown name | Offers to add the customer, then continues the same entry |
| Mixed languages | One number grammar covers Hindi words, English words and digits: `ढाई सौ` = `two fifty` = `250` |
| Self-correction mid-sentence | The amount after `नहीं` / `galat` / `arre` wins |
| Filler words | `मतलब`, `वो`, `अरे`, `um` dropped before parsing |
| Unclear intent | Both udhaar and payment cues present → asks which |
| Amount missing | Asks for that one thing: *"कितने रुपये?"* |
| Mic tapped mid-reply | Speech stops, countdown pauses, listening restarts |
| Offline | Entry saved and marked *pending*, synced on reconnect |
| Anything still wrong | Every card and every row has **✎** for a typed fix |

---

## Borrowed from Wispr Flow

Three ideas from Wispr's dictation model, adapted to a shop counter:

1. **Hold-to-talk.** Press, speak, release. The mic cannot sit open catching
   customer chatter. (A short tap falls back to toggle mode.)
2. **Self-correction inside one utterance.** You can change your mind
   mid-sentence, as people actually do, and the last number wins.
3. **A personal dictionary that learns.** When the shopkeeper confirms a
   fuzzy match, that spoken form is stored as an alias on the customer, so
   the same mishearing is an exact match from then on. Proper nouns are the
   hardest part of Indic speech recognition, and the shopkeeper's own
   confirmations are the best training data available.

Wispr Flow makes typing optional for knowledge workers. Bolo Khata makes
literacy optional for shopkeepers.

---

## Layout

```
server.js              dependency-free static server, /health endpoint
build-standalone.js    inlines src/ into one HTML file for static hosting
src/index.html         counter UI
src/app.css            styling, sized for a phone next to the scale
src/app.js             speech in/out, flow routing, recovery paths, ledger
src/parser.js          Hindi/Hinglish number grammar, phonetic name match,
                       intent detection, ambiguity detection
src/data.js            eight seed customers (incl. two Rameshes on purpose)
test/parser.test.js    52 tests, run with `npm test`
Dockerfile             node:20-alpine, nothing to install
docker-compose.yml     port 3000
.env.example           placeholders only; the app starts without a .env
```

~2,200 lines, all written for this hackathon.

---

## Known limits of this prototype

Stated plainly, because a prototype that pretends to be finished is worse
than one that doesn't:

- **Browser recognition is the weak link.** Chrome's `hi-IN` engine is good
  on clear speech and mediocre on heavy Bhojpuri or Marathi-accented Hindi
  and on real counter noise. The recovery paths exist because of this, not
  in spite of it. A production build would move to a fine-tuned Indic model.
- **Items are matched against a fixed 20-word grocery list.** Enough to
  label an entry; not a real inventory.
- **No multi-device sync.** `localStorage` only, one phone.
- **The UPI link is a well-formed `upi://` deep link, not a live merchant
  integration.** No money moves.
- **Chrome and Edge only.** Safari and Firefox lack `SpeechRecognition`;
  there the app says so and Test mode still works.

---

MIT. Built by Maanav Ghai.

---

## Live link (GitHub Pages)

`docs/index.html` is the whole app inlined into one self-contained file
(66 KB, no external requests), built by `node build-standalone.js`.

To publish it: repo **Settings → Pages → Source: Deploy from a branch →
Branch: `main`, folder: `/docs` → Save.** Live in about a minute at
`https://<user>.github.io/bolo-khata/`.

GitHub Pages serves over HTTPS, which is what the microphone needs. The
Docker build and the Pages build run the same code.
