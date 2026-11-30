# Demo video script — 2 min 50 sec

Target: under 3:00. Judges weight **the voice flow most, then how you handle
things going wrong.** So the recoveries get as much screen time as the happy
path.

---

## Before you hit record — 5 checks

These are the things that silently ruin a voice demo:

1. **Open `http://localhost:3000`.** Not `127.0.0.1`, not a LAN IP. Chrome
   only grants the mic on `localhost` or HTTPS.
2. **Use Chrome or Edge.** Firefox and Safari have no `SpeechRecognition`.
3. **Check you have a Hindi TTS voice.** Open the console (F12) and run:
   ```js
   speechSynthesis.getVoices().filter(v => v.lang.startsWith('hi'))
   ```
   If that returns `[]`, the app's replies will be **silent** — the text
   still appears, but you lose half the demo. On Windows:
   Settings → Time & Language → Language → Add a language → हिन्दी →
   tick "Speech". Then restart Chrome.
4. **Record mic *and* system audio.** This is the classic mistake. Mic only
   = the app's replies are missing. System audio only = your voice is
   missing. In OBS add both an *Audio Input Capture* and an *Audio Output
   Capture*. In Windows Game Bar, check mic is on.
5. **Clear state** so the numbers match this script: console →
   `localStorage.clear()` → refresh.

Record the window at phone width if you can (Chrome DevTools device
toolbar, or just narrow the window) — it is a shopkeeper's phone, and a
full-width desktop window reads as a web app.

---

## 0:00 – 0:18 · The problem

> *On screen: the app's home state.*

"A kirana shopkeeper gives udhaar fifty times a day. His hands are on the
weighing scale and there are four people waiting, so the entry gets written
later — or wrong, or never. At month-end the argument starts.
Apps like Khatabook fixed the storage. Nobody fixed the entry."

---

## 0:18 – 0:26 · The idea in one line

"Bolo Khata does it by voice, because the deal was already made out loud."

---

## 0:26 – 0:50 · A normal entry

> *Hold the mic. Speak clearly, normal pace.*

**Say:** `शर्मा जी, दो किलो चीनी, एक सर्फ, दो सौ चालीस रुपये उधार`
*(Sharma ji, do kilo cheeni, ek Surf, do sau chalis rupaye udhaar)*

> *The card appears. Let the spoken reply play. Let the 3-2-1 countdown
> finish on its own — do not click. That is the whole point.*

"Five seconds, hands never left the counter. And it read the amount back in
front of the customer, so both of them heard the same number."

---

## 0:50 – 1:08 · A payment

**Say:** `गुप्ता आंटी का पांच सौ आ गया`
*(Gupta aunty ka paanch sau aa gaya)*

> *Point at the total at the top as it drops.*

"Payment, balance updated, same sentence he'd have said anyway."

---

## 1:08 – 1:32 · Going wrong #1: an amount it isn't sure of

"Now the part that actually matters."

**Say:** `वर्मा जी को डेढ़ सौ लिख दो`
*(Verma ji ko dedh sau likh do)*

> *Two chips appear: ₹150 and ₹200. Pause on them for a beat.*

"'Dedh sau' and 'do sau' sound almost identical across a noisy counter. So
it saves neither. A wrong number in a khata costs him money and a customer,
so every uncertainty becomes a question instead of a guess."

> *Tap ₹150.*

---

## 1:32 – 1:52 · Going wrong #2: two customers, one name

**Say:** `रमेश का कितना बाकी है`
*(Ramesh ka kitna baaki hai)*

> *It asks "कौनसे रमेश?" with nickname chips.*

"He has two Rameshes on the books. It asks the way he'd ask — kirana wale
ya doodh wale — not with a dropdown of customer IDs."

> *Tap one. It speaks the balance.*

---

## 1:52 – 2:12 · Going wrong #3: changing your mind mid-sentence

"This one's borrowed from Wispr Flow."

**Say:** `शर्मा जी, दो सौ चालीस — नहीं नहीं, दो सौ साठ रुपये उधार`
*(Sharma ji, do sau chalis — nahi nahi, do sau saath rupaye udhaar)*

> *Card shows ₹260.*

"It takes 260, not 240. People correct themselves mid-sentence at a
counter, and the product should expect that rather than punish it."

---

## 2:12 – 2:30 · Getting paid

**Say:** `शर्मा जी को रिमाइंडर भेजो`
*(Sharma ji ko reminder bhejo)*

> *The WhatsApp message with the UPI link appears.*

"Month-end, the reminder goes out with a UPI link. And as a voice note too,
so a customer who can't read a bill still knows what they owe."

---

## 2:30 – 2:50 · Close

> *Optional: flash Test Mode open for two seconds so they see the
> noisy-shop toggle and the full phrase list exists.*

"No API keys — Hindi recognition and the spoken replies both run in the
browser, so an entry costs nothing and nobody can price us out of it.
`docker compose up` and it runs.

Wispr Flow made typing optional for knowledge workers. Bolo Khata makes
literacy optional for shopkeepers."

---

## If live speech misbehaves while recording

Do **not** keep retrying on camera. Open **टेस्ट मोड · Test mode** and tap
the phrases instead — identical parser, identical flow, and the voice
explanation still carries the demo. Say plainly: "running these as text so
you can see the flow clearly." An honest fallback reads far better than
four failed attempts at the same sentence.

Record each section separately if one take is fighting you. Seven clean
clips cut together beats one messy continuous take.
