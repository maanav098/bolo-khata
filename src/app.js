/* Bolo Khata - app shell.
   Speech in (Web Speech API, hi-IN), ledger out (localStorage).
   No API keys: recognition and speech both run in the browser. */

(function () {
'use strict';

/* ---------- state ---------- */

const STORE = 'bolo-khata-v1';
const AUTOSAVE_MS = 3000;

let state = load();
let recog = null;
let listening = false;
let holdMode = false;      // true when the mic was pressed and held
let pendingAction = null;  // the entry waiting on the countdown
let countdownTimer = null;
let awaiting = null;       // a question we asked and expect an answer to
let networkRetries = 0;    // consecutive speech-service network failures

function load() {
  try {
    const raw = localStorage.getItem(STORE);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && parsed.customers) return parsed;
    }
  } catch (e) { /* corrupt or blocked storage: fall through to seed */ }
  return {
    customers: JSON.parse(JSON.stringify(SEED_CUSTOMERS)),
    entries: [],
    queued: [],
  };
}

function save() {
  try { localStorage.setItem(STORE, JSON.stringify(state)); }
  catch (e) { /* private mode: the session still works, it just won't persist */ }
}

/* ---------- element handles ---------- */

const el = (id) => document.getElementById(id);
const ui = {
  total: el('totalDue'), hint: el('hint'), transcript: el('transcript'),
  reply: el('reply'), replyText: el('replyText'), card: el('card'),
  cardTag: el('cardTag'), cardName: el('cardName'), cardItems: el('cardItems'),
  cardAmount: el('cardAmount'), cardNote: el('cardNote'), chips: el('chips'),
  cardFoot: el('cardFoot'), saveLabel: el('saveLabel'), countdown: el('countdown'),
  entries: el('entries'), entryCount: el('entryCount'), emptyState: el('emptyState'),
  mic: el('mic'), micStatus: el('micStatus'), level: el('level'),
  toast: el('toast'), editbox: el('editbox'), editAmount: el('editAmount'),
  testPanel: el('testPanel'), testList: el('testList'), testInput: el('testInput'),
  typeInput: el('typeInput'),
  noiseSim: el('noiseSim'), stage: el('stage'),
};

/* ---------- speech out ---------- */

/* Every spoken reply stays short and repeats the name and the amount, so the
   shopkeeper can confirm it without looking at the screen. */
function say(text) {
  ui.replyText.textContent = text;
  ui.reply.hidden = false;
  if (!('speechSynthesis' in window)) return;
  try {
    window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = 'hi-IN';
    u.rate = 1.02;
    const hindi = window.speechSynthesis.getVoices()
      .find((v) => v.lang === 'hi-IN' || v.lang.startsWith('hi'));
    if (hindi) u.voice = hindi;
    window.speechSynthesis.speak(u);
  } catch (e) { /* no TTS voice installed: the text on screen still shows */ }
}

function stopSpeaking() {
  if ('speechSynthesis' in window) {
    try { window.speechSynthesis.cancel(); } catch (e) {}
  }
}

/* ---------- money + names ---------- */

const rupees = (n) => '₹' + Number(n).toLocaleString('en-IN');

function balanceOf(c) {
  return state.entries.reduce(
    (sum, e) => (e.customerId === c.id
      ? sum + (e.type === 'udhaar' ? e.amount : -e.amount)
      : sum),
    c.balance
  );
}

function totalDue() {
  return state.customers.reduce((s, c) => s + Math.max(0, balanceOf(c)), 0);
}

/* ---------- rendering ---------- */

function render() {
  ui.total.textContent = rupees(totalDue());

  const today = state.entries.slice().reverse();
  ui.entryCount.textContent = today.length;
  ui.emptyState.hidden = today.length > 0;

  ui.entries.querySelectorAll('.entry').forEach((n) => n.remove());

  today.forEach((e) => {
    const c = state.customers.find((x) => x.id === e.customerId);
    const row = document.createElement('div');
    row.className = 'entry' + (e.pending ? ' pending' : '');

    const dot = document.createElement('div');
    dot.className = 'entry-dot' + (e.type === 'payment' ? ' pay' : '');

    const main = document.createElement('div');
    main.className = 'entry-main';
    const name = document.createElement('div');
    name.className = 'entry-name';
    name.textContent = c ? c.name : '—';
    const meta = document.createElement('div');
    meta.className = 'entry-meta';
    const bits = [];
    if (e.items && e.items.length) bits.push(e.items.join(', '));
    bits.push(e.type === 'payment' ? 'जमा' : 'उधार');
    if (e.pending) bits.push('ऑफलाइन · pending');
    if (e.selfCorrected) bits.push('सुधारा गया');
    meta.textContent = bits.join(' · ');
    main.appendChild(name);
    main.appendChild(meta);

    const amt = document.createElement('div');
    amt.className = 'entry-amt' + (e.type === 'payment' ? ' pay' : '');
    amt.textContent = (e.type === 'payment' ? '−' : '+') + rupees(e.amount);

    const edit = document.createElement('button');
    edit.className = 'entry-edit';
    edit.textContent = '✎';
    edit.title = 'बदलें';
    edit.onclick = () => openEdit(e);

    row.append(dot, main, amt, edit);
    ui.entries.appendChild(row);
  });

  save();
}

function showTranscript(text, interim) {
  ui.hint.hidden = true;
  ui.transcript.hidden = false;
  ui.transcript.className = 'transcript' + (interim ? ' interim' : '');
  ui.transcript.textContent = text;
}

/* Highlight the words we are unsure about, rather than hiding the doubt. */
function markTranscript(text, suspectWords) {
  ui.transcript.innerHTML = '';
  const words = text.split(' ');
  words.forEach((w, i) => {
    const bare = w.replace(/[।,.!?]/g, '');
    if (suspectWords.some((s) => bare.includes(s))) {
      const m = document.createElement('mark');
      m.textContent = w;
      ui.transcript.appendChild(m);
    } else {
      ui.transcript.appendChild(document.createTextNode(w));
    }
    if (i < words.length - 1) ui.transcript.appendChild(document.createTextNode(' '));
  });
}

function hideCard() {
  ui.card.hidden = true;
  ui.chips.hidden = true;
  ui.chips.innerHTML = '';
  ui.cardNote.hidden = true;
  clearInterval(countdownTimer);
  ui.countdown.textContent = '';
}

function toast(msg) {
  ui.toast.textContent = msg;
  ui.toast.hidden = false;
  setTimeout(() => { ui.toast.hidden = true; }, 2600);
}

/* ---------- the confirmation card ---------- */

/* Shows what we understood and starts a 3-second countdown. The shopkeeper
   does nothing in the normal case; the entry saves itself. */
function proposeEntry(entry, spoken) {
  pendingAction = entry;
  const c = state.customers.find((x) => x.id === entry.customerId);

  ui.cardTag.textContent = entry.type === 'payment' ? 'जमा' : 'उधार';
  ui.cardTag.className = 'card-tag' + (entry.type === 'payment' ? ' pay' : '');
  ui.cardName.textContent = c ? c.name : '';
  ui.cardItems.textContent = entry.items && entry.items.length
    ? entry.items.join(' · ') : '';
  ui.cardAmount.textContent = rupees(entry.amount);
  ui.cardAmount.className = 'card-amount';
  ui.cardFoot.hidden = false;
  ui.card.hidden = false;
  ui.chips.hidden = true;

  if (entry.selfCorrected) {
    ui.cardNote.textContent = 'सुधार लिया गया — आखिरी रकम ली गई';
    ui.cardNote.hidden = false;
  }

  say(spoken);
  startCountdown();
}

function startCountdown() {
  let left = AUTOSAVE_MS / 1000;
  ui.saveLabel.textContent = 'सेव';
  ui.countdown.textContent = '(' + left + ')';
  clearInterval(countdownTimer);
  countdownTimer = setInterval(() => {
    left -= 1;
    ui.countdown.textContent = left > 0 ? '(' + left + ')' : '';
    if (left <= 0) {
      clearInterval(countdownTimer);
      commit();
    }
  }, 1000);
}

function commit() {
  clearInterval(countdownTimer);
  if (!pendingAction) return;
  const entry = pendingAction;
  pendingAction = null;

  if (!navigator.onLine) entry.pending = true;
  state.entries.push(entry);

  // Wispr-style personal dictionary: the spoken form that reached this
  // customer is remembered, so next time it is an exact match.
  if (entry.heardAs) learnAlias(entry.customerId, entry.heardAs);

  hideCard();
  render();

  const c = state.customers.find((x) => x.id === entry.customerId);
  const bal = balanceOf(c);
  if (entry.pending) {
    toast('ऑफलाइन — एंट्री कतार में है');
  } else {
    toast(c.name + ' · ' + rupees(bal) + ' बाकी');
  }
}

function learnAlias(customerId, heard) {
  const c = state.customers.find((x) => x.id === customerId);
  if (!c) return;
  const norm = BoloParser.normalise(heard);
  if (!norm || norm.length < 3) return;
  const known = [c.first, c.firstLatin, c.name, c.latin]
    .concat(c.aliases || [])
    .filter(Boolean)
    .map(BoloParser.normalise);
  if (known.includes(norm)) return;
  c.aliases = (c.aliases || []).concat(norm);
  save();
}

/* ---------- questions the app asks back ---------- */

function askWhichCustomer(matches, result) {
  hideCard();
  const names = matches.map((c) => c.nickname || c.name);
  const spoken = 'कौनसे ' + matches[0].first + '? ' + names.join(' या ') + '?';

  ui.cardTag.textContent = 'सवाल';
  ui.cardTag.className = 'card-tag ask';
  ui.cardName.textContent = 'कौनसे ' + matches[0].first + '?';
  ui.cardItems.textContent = '';
  ui.cardAmount.textContent = '';
  ui.cardNote.textContent = 'एक ही नाम के दो ग्राहक हैं';
  ui.cardNote.hidden = false;
  ui.cardFoot.hidden = true;
  ui.chips.hidden = false;
  ui.chips.innerHTML = '';

  matches.forEach((c) => {
    const b = document.createElement('button');
    b.className = 'chip';
    b.innerHTML = '';
    const label = document.createElement('span');
    label.textContent = c.nickname || c.name;
    const sub = document.createElement('small');
    sub.textContent = rupees(balanceOf(c)) + ' बाकी';
    b.append(label, sub);
    b.onclick = () => {
      ui.chips.hidden = true;
      resumeWithCustomer(c, result);
    };
    ui.chips.appendChild(b);
  });

  ui.card.hidden = false;
  say(spoken);
}

function askWhichAmount(result) {
  hideCard();
  const alts = result.amountAlternatives;
  const words = result.amountWords || [];
  const c = result.matches[0];

  ui.cardTag.textContent = 'सवाल';
  ui.cardTag.className = 'card-tag ask';
  ui.cardName.textContent = c ? c.name : '';
  ui.cardItems.textContent = result.items.join(' · ');
  ui.cardAmount.textContent = '₹ ?';
  ui.cardAmount.className = 'card-amount unsure';
  ui.cardNote.textContent = 'रकम साफ नहीं सुनी — कौनसी?';
  ui.cardNote.hidden = false;
  ui.cardFoot.hidden = true;
  ui.chips.hidden = false;
  ui.chips.innerHTML = '';

  alts.forEach((amt, i) => {
    const b = document.createElement('button');
    b.className = 'chip';
    const label = document.createElement('span');
    label.textContent = rupees(amt);
    const sub = document.createElement('small');
    sub.textContent = words[i] || '';
    b.append(label, sub);
    b.onclick = () => {
      ui.chips.hidden = true;
      buildEntry(result, c, amt, result.intent === 'payment' ? 'payment' : 'udhaar');
    };
    ui.chips.appendChild(b);
  });

  ui.card.hidden = false;
  say(rupees(alts[0]) + ' या ' + rupees(alts[1]) + '?');
}

function askWhichIntent(result) {
  hideCard();
  const c = result.matches[0];
  ui.cardTag.textContent = 'सवाल';
  ui.cardTag.className = 'card-tag ask';
  ui.cardName.textContent = c ? c.name : '';
  ui.cardItems.textContent = '';
  ui.cardAmount.textContent = rupees(result.amount);
  ui.cardNote.textContent = 'उधार दिया या पैसे मिले?';
  ui.cardNote.hidden = false;
  ui.cardFoot.hidden = true;
  ui.chips.hidden = false;
  ui.chips.innerHTML = '';

  [['उधार दिया', 'udhaar'], ['पैसे मिले', 'payment']].forEach(([label, type]) => {
    const b = document.createElement('button');
    b.className = 'chip';
    b.textContent = label;
    b.onclick = () => {
      ui.chips.hidden = true;
      buildEntry(result, c, result.amount, type);
    };
    ui.chips.appendChild(b);
  });

  ui.card.hidden = false;
  say('उधार दिया या पैसे मिले?');
}

function askNewCustomer(result) {
  hideCard();
  const name = result.customerQuery;

  ui.cardTag.textContent = 'नया';
  ui.cardTag.className = 'card-tag ask';
  ui.cardName.textContent = name;
  ui.cardItems.textContent = '';
  ui.cardAmount.textContent = result.amount ? rupees(result.amount) : '';
  ui.cardNote.textContent = 'यह नाम खाते में नहीं है';
  ui.cardNote.hidden = false;
  ui.cardFoot.hidden = true;
  ui.chips.hidden = false;
  ui.chips.innerHTML = '';

  const add = document.createElement('button');
  add.className = 'chip';
  add.textContent = 'हाँ, नया ग्राहक जोड़ें';
  add.onclick = () => {
    const c = {
      id: 'c' + Date.now(),
      name: name,
      latin: name,
      first: name,
      firstLatin: BoloParser.normalise(name),
      nickname: null,
      phone: '',
      balance: 0,
    };
    state.customers.push(c);
    save();
    ui.chips.hidden = true;
    if (result.amount) {
      buildEntry(result, c, result.amount,
                 result.intent === 'payment' ? 'payment' : 'udhaar');
    } else {
      hideCard();
      say(c.name + ' जुड़ गए। अब रकम बोलिए।');
    }
  };

  const no = document.createElement('button');
  no.className = 'chip';
  no.textContent = 'नहीं, फिर बोलता हूँ';
  no.onclick = () => { hideCard(); say('ठीक है।'); };

  ui.chips.append(add, no);
  ui.card.hidden = false;
  say('नया customer है? ' + name + ' — जोड़ दूँ?');
}

/* ---------- flow ---------- */

function resumeWithCustomer(c, result) {
  if (result.heardAs) learnAlias(c.id, result.heardAs);

  if (result.intent === 'balance') {
    hideCard();
    speakBalance(c);
    return;
  }
  if (result.intent === 'reminder') {
    hideCard();
    sendReminder(c);
    return;
  }
  if (result.amount === null) {
    hideCard();
    awaiting = { type: 'amount', customer: c, base: result };
    say('कितने रुपये?');
    return;
  }
  buildEntry(result, c, result.amount,
             result.intent === 'payment' ? 'payment' : 'udhaar');
}

function buildEntry(result, customer, amount, type) {
  const entry = {
    id: 'e' + Date.now(),
    customerId: customer.id,
    type: type,
    amount: amount,
    items: result.items || [],
    transcript: result.transcript,
    selfCorrected: !!result.selfCorrected,
    heardAs: result.customerQuery || null,
    at: Date.now(),
  };

  const after = balanceOf(customer) + (type === 'udhaar' ? amount : -amount);
  const spoken = type === 'udhaar'
    ? customer.name + ' के खाते में ' + amount + ' लिखे। ' + after + ' बाकी।'
    : customer.name + ' से ' + amount + ' मिले। ' + after + ' बाकी।';

  proposeEntry(entry, spoken);
}

function speakBalance(c) {
  const bal = balanceOf(c);
  const mine = state.entries.filter((e) => e.customerId === c.id).slice(-5).reverse();

  ui.cardTag.textContent = 'हिसाब';
  ui.cardTag.className = 'card-tag pay';
  ui.cardName.textContent = c.name;
  ui.cardItems.textContent = mine.length
    ? mine.map((e) => (e.type === 'payment' ? '−' : '+') + e.amount).join('  ')
    : 'पिछली एंट्री नहीं';
  ui.cardAmount.textContent = rupees(bal);
  ui.cardAmount.className = 'card-amount';
  ui.cardNote.hidden = true;
  ui.cardFoot.hidden = true;
  ui.chips.hidden = true;
  ui.card.hidden = false;

  say(c.name + ' का ' + bal + ' रुपये बाकी है।');
}

function speakTopDues() {
  hideCard();
  const top = state.customers
    .map((c) => ({ c: c, bal: balanceOf(c) }))
    .filter((x) => x.bal > 0)
    .sort((a, b) => b.bal - a.bal)
    .slice(0, 3);

  if (!top.length) { say('किसी का कुछ बाकी नहीं है।'); return; }

  ui.cardTag.textContent = 'सबसे ज्यादा';
  ui.cardTag.className = 'card-tag ask';
  ui.cardName.textContent = 'बड़े बकाया';
  ui.cardItems.textContent = '';
  ui.cardAmount.textContent = '';
  ui.cardNote.hidden = true;
  ui.cardFoot.hidden = true;
  ui.chips.hidden = false;
  ui.chips.innerHTML = '';

  top.forEach((x, i) => {
    const b = document.createElement('button');
    b.className = 'chip';
    const label = document.createElement('span');
    label.textContent = (i + 1) + '. ' + x.c.name;
    const sub = document.createElement('small');
    sub.textContent = rupees(x.bal);
    b.append(label, sub);
    b.onclick = () => { ui.chips.hidden = true; speakBalance(x.c); };
    ui.chips.appendChild(b);
  });

  ui.card.hidden = false;
  say(top.map((x) => x.c.name + ' ' + x.bal).join(', ') + ' रुपये।');
}

function sendReminder(c) {
  const bal = balanceOf(c);
  const msg =
    'नमस्ते ' + c.name + ', आपका ' + bal + ' रुपये बाकी है। ' +
    'UPI से भेज सकते हैं: upi://pay?pa=shop@upi&am=' + bal +
    '  — धन्यवाद, आपकी किराना दुकान';

  ui.cardTag.textContent = 'रिमाइंडर';
  ui.cardTag.className = 'card-tag pay';
  ui.cardName.textContent = c.name;
  ui.cardItems.textContent = msg;
  ui.cardAmount.textContent = rupees(bal);
  ui.cardNote.hidden = true;
  ui.cardFoot.hidden = true;
  ui.chips.hidden = false;
  ui.chips.innerHTML = '';

  const send = document.createElement('button');
  send.className = 'chip';
  send.textContent = 'WhatsApp पर भेजें';
  send.onclick = () => {
    const url = 'https://wa.me/' + (c.phone ? '91' + c.phone : '') +
                '?text=' + encodeURIComponent(msg);
    window.open(url, '_blank', 'noopener');
    hideCard();
    toast('WhatsApp खुल गया');
  };
  ui.chips.appendChild(send);
  ui.card.hidden = false;

  say(c.name + ' को ' + bal + ' का रिमाइंडर तैयार है।');
}

function applyCorrection(result) {
  const last = state.entries[state.entries.length - 1];
  if (!last) { say('सुधारने के लिए कोई एंट्री नहीं।'); return; }
  if (result.amount === null) { say('नई रकम कितनी?'); return; }

  const c = state.customers.find((x) => x.id === last.customerId);
  const old = last.amount;
  last.amount = result.amount;
  render();
  hideCard();
  say(c.name + ' की एंट्री ' + old + ' से ' + result.amount + ' कर दी।');
  toast('बदल दिया · ' + rupees(old) + ' → ' + rupees(result.amount));
}

/* The router. Every problem the parser flags gets its own recovery path;
   nothing is ever saved on a guess. */
function handle(result) {
  stopSpeaking();

  // An answer to a question we just asked.
  if (awaiting && awaiting.type === 'amount') {
    const amt = result.amount;
    const c = awaiting.customer;
    const base = awaiting.base;
    awaiting = null;
    if (amt === null) { say('रकम समझ नहीं आई। फिर बोलिए।'); return; }
    buildEntry(base, c, amt, base.intent === 'payment' ? 'payment' : 'udhaar');
    return;
  }

  if (result.problems.includes('low_confidence')) {
    markTranscript(result.transcript, result.transcript.split(' ').slice(-3));
    hideCard();
    say('शोर ज्यादा है, एक बार फिर बोलिए।');
    return;
  }

  switch (result.intent) {
    case 'cancel':
      if (pendingAction) { pendingAction = null; hideCard(); say('रद्द कर दिया।'); }
      else say('कुछ रद्द करने को नहीं है।');
      return;
    case 'correction':
      applyCorrection(result);
      return;
    case 'topDues':
      speakTopDues();
      return;
  }

  if (result.problems.includes('ambiguous_customer')) {
    askWhichCustomer(result.matches, result);
    return;
  }
  if (result.problems.includes('unknown_customer')) {
    askNewCustomer(result);
    return;
  }
  if (result.problems.includes('no_customer')) {
    hideCard();
    say('किसका खाता? नाम बोलिए।');
    return;
  }
  if (result.problems.includes('ambiguous_intent')) {
    askWhichIntent(result);
    return;
  }
  if (result.problems.includes('ambiguous_amount')) {
    askWhichAmount(result);
    return;
  }
  if (result.problems.includes('missing_amount')) {
    awaiting = { type: 'amount', customer: result.matches[0], base: result };
    hideCard();
    say('कितने रुपये?');
    return;
  }

  const c = result.matches[0];
  if (result.intent === 'balance') { speakBalance(c); return; }
  if (result.intent === 'reminder') { sendReminder(c); return; }

  buildEntry(result, c, result.amount,
             result.intent === 'payment' ? 'payment' : 'udhaar');
}

function process(text, confidence) {
  if (!text || !text.trim()) return;
  showTranscript(text, false);
  const result = BoloParser.parse(text, state.customers, { confidence: confidence });
  handle(result);
}

/* ---------- manual edit ---------- */

let editing = null;
function openEdit(entry) {
  editing = entry;
  ui.editAmount.value = entry ? entry.amount : (pendingAction ? pendingAction.amount : '');
  ui.editbox.hidden = false;
  ui.card.hidden = true;
  ui.editAmount.focus();
}
el('btnEditClose').onclick = () => {
  ui.editbox.hidden = true;
  editing = null;
  if (pendingAction) ui.card.hidden = false;
};
el('btnEditSave').onclick = () => {
  const v = parseInt(ui.editAmount.value, 10);
  if (!v || v <= 0) { toast('रकम डालिए'); return; }
  if (editing) { editing.amount = v; editing = null; render(); toast('बदल दिया'); }
  else if (pendingAction) { pendingAction.amount = v; ui.cardAmount.textContent = rupees(v); }
  ui.editbox.hidden = true;
  if (pendingAction) { ui.card.hidden = false; startCountdown(); }
};

/* ---------- card buttons ---------- */

el('btnSave').onclick = commit;
el('btnCancel').onclick = () => {
  pendingAction = null;
  hideCard();
  stopSpeaking();
  say('रद्द कर दिया।');
};
el('btnEdit').onclick = () => {
  clearInterval(countdownTimer);
  ui.countdown.textContent = '';
  openEdit(null);
};

/* ---------- speech in ---------- */

function setupRecognition() {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SR) {
    ui.micStatus.textContent = 'यह ब्राउज़र माइक सपोर्ट नहीं करता — टेस्ट मोड चलाएं';
    ui.mic.disabled = true;
    const note = document.createElement('div');
    note.className = 'offline-note';
    note.textContent =
      'Speech recognition is unavailable in this browser. ' +
      'Open in Chrome, or use Test mode — it runs the same parser and flow.';
    ui.stage.prepend(note);
    return null;
  }

  const r = new SR();
  r.lang = 'hi-IN';          // Devanagari output; Hinglish words come through too
  r.continuous = false;
  r.interimResults = true;
  r.maxAlternatives = 3;

  r.onstart = () => {
    networkRetries = 0;
    listening = true;
    ui.mic.classList.add('listening');
    ui.micStatus.textContent = 'सुन रहा हूँ…';
  };

  r.onresult = (ev) => {
    let interim = '';
    for (let i = ev.resultIndex; i < ev.results.length; i++) {
      const res = ev.results[i];
      if (res.isFinal) {
        const best = res[0];
        // If the alternatives disagree on the amount, trust nothing and ask.
        const alts = [];
        for (let k = 0; k < res.length; k++) alts.push(res[k].transcript);
        const amounts = new Set(
          alts.map((a) => BoloParser.extractAmount(a).amount).filter((x) => x !== null)
        );
        let conf = best.confidence;
        if (conf === undefined || conf === 0) conf = 0.85; // some builds omit it
        if (amounts.size > 1) conf = Math.min(conf, 0.55);
        ui.mic.classList.remove('listening');
        ui.mic.classList.add('thinking');
        ui.micStatus.textContent = 'समझ रहा हूँ…';
        setTimeout(() => {
          ui.mic.classList.remove('thinking');
          ui.micStatus.textContent = 'तैयार · Ready';
          process(best.transcript, conf);
        }, 120);
      } else {
        interim += res[0].transcript;
      }
    }
    if (interim) showTranscript(interim, true);
  };

  r.onerror = (ev) => {
    listening = false;
    ui.mic.classList.remove('listening', 'thinking');
    if (ev.error === 'not-allowed' || ev.error === 'service-not-allowed') {
      ui.micStatus.textContent = 'माइक की अनुमति दें';
      toast('Microphone permission is blocked');
    } else if (ev.error === 'no-speech') {
      ui.micStatus.textContent = 'कुछ सुनाई नहीं दिया';
    } else if (ev.error === 'network') {
      /* Chrome streams audio to Google's servers, so this means the speech
         service was unreachable. One silent retry covers a brief blip; if it
         fails again we point at the typed box, which needs no network. */
      if (networkRetries < 1) {
        networkRetries += 1;
        ui.micStatus.textContent = 'दोबारा जोड़ रहा हूँ…';
        setTimeout(() => { if (!listening) startListening(); }, 700);
      } else {
        networkRetries = 0;
        ui.micStatus.textContent = 'नेटवर्क नहीं — नीचे लिखकर चलाएं';
        ui.typeInput.focus();
      }
    } else {
      ui.micStatus.textContent = 'तैयार · Ready';
    }
  };

  r.onend = () => {
    listening = false;
    ui.mic.classList.remove('listening');
    if (ui.micStatus.textContent === 'सुन रहा हूँ…') {
      ui.micStatus.textContent = 'तैयार · Ready';
    }
  };

  return r;
}

function startListening() {
  if (!recog || listening) return;
  stopSpeaking();                  // tapping the mic interrupts the reply
  clearInterval(countdownTimer);   // and pauses any pending auto-save
  ui.countdown.textContent = '';
  try { recog.start(); } catch (e) { /* already starting */ }
}

function stopListening() {
  if (!recog || !listening) return;
  try { recog.stop(); } catch (e) {}
}

/* Hold to talk, Wispr-style: press, speak, release. A quick tap falls back
   to toggle mode, for anyone who would rather not hold the button. */
let pressedAt = 0;
ui.mic.addEventListener('pointerdown', (e) => {
  e.preventDefault();
  pressedAt = Date.now();
  holdMode = false;
  startListening();
});
ui.mic.addEventListener('pointerup', (e) => {
  e.preventDefault();
  const held = Date.now() - pressedAt;
  if (held > 400) { holdMode = true; stopListening(); }
  // a short tap leaves it listening until silence or a second tap
  else if (listening && holdMode) stopListening();
});
ui.mic.addEventListener('pointercancel', () => stopListening());

/* Spacebar works the same way on a laptop, for recording a demo. */
document.addEventListener('keydown', (e) => {
  if (e.code === 'Space' && !e.repeat &&
      e.target.tagName !== 'INPUT' && ui.testPanel.hidden) {
    e.preventDefault();
    startListening();
  }
});
document.addEventListener('keyup', (e) => {
  if (e.code === 'Space' && e.target.tagName !== 'INPUT') stopListening();
});

/* ---------- offline queue ---------- */

window.addEventListener('online', () => {
  const pend = state.entries.filter((e) => e.pending);
  if (!pend.length) return;
  pend.forEach((e) => { delete e.pending; });
  render();
  toast(pend.length + ' एंट्री सिंक हो गई');
});

/* ---------- test mode ---------- */

const TEST_PHRASES = [
  { text: 'शर्मा जी दो किलो चीनी एक सर्फ दो सौ चालीस रुपये उधार',
    note: 'New udhaar — saves itself after 3 seconds' },
  { text: 'गुप्ता आंटी का पांच सौ आ गया',
    note: 'Payment received — balance goes down' },
  { text: 'रमेश का कितना बाकी है',
    note: 'Two Rameshes on the books — asks which one, by nickname' },
  { text: 'वर्मा जी को डेढ़ सौ लिख दो',
    note: '"डेढ़ सौ" sounds like "दो सौ" — offers both, saves neither' },
  { text: 'पिछला वाला दो सौ चालीस नहीं चार सौ बीस था',
    note: 'Corrects the last entry to ₹420' },
  { text: 'शर्मा जी दो सौ चालीस नहीं नहीं दो सौ साठ रुपये उधार',
    note: 'Self-correction mid-sentence — takes ₹260, not ₹240' },
  { text: 'मतलब वो सरमा जी को अरे तीन सौ उधार',
    note: 'Fillers dropped, "सरमा" still reaches शर्मा जी' },
  { text: 'मुकेश जी को तीन सौ उधार',
    note: 'Unknown name — offers to add a new customer' },
  { text: 'शर्मा जी को दो सौ उधार दिया',
    note: 'Both cues present — asks udhaar or payment' },
  { text: 'सबसे ज्यादा किसका बाकी है',
    note: 'Top dues, spoken aloud' },
  { text: 'शर्मा जी को रिमाइंडर भेजो',
    note: 'Builds a WhatsApp message with a UPI link' },
];

function buildTestList() {
  ui.testList.innerHTML = '';
  TEST_PHRASES.forEach((p) => {
    const b = document.createElement('button');
    b.className = 'test-item';
    b.textContent = '"' + p.text + '"';
    const s = document.createElement('span');
    s.textContent = p.note;
    b.appendChild(s);
    b.onclick = () => {
      ui.testPanel.hidden = true;
      const conf = ui.noiseSim.checked ? 0.45 : 0.9;
      process(p.text, conf);
    };
    ui.testList.appendChild(b);
  });
}

el('testToggle').onclick = () => { ui.testPanel.hidden = false; };
el('testClose').onclick = () => { ui.testPanel.hidden = true; };
el('testRun').onclick = () => {
  const v = ui.testInput.value.trim();
  if (!v) return;
  ui.testPanel.hidden = true;
  process(v, ui.noiseSim.checked ? 0.45 : 0.9);
  ui.testInput.value = '';
};
ui.testInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') el('testRun').click();
});

/* ---------- typed fallback ---------- */

/* Runs the exact same parser and flow as speech, with full confidence.
   This is the path that always works: no microphone, no network, no
   permission prompt. */
function runTyped() {
  const v = ui.typeInput.value.trim();
  if (!v) return;
  ui.typeInput.value = '';
  ui.typeInput.blur();
  process(v, 0.9);
}
el('typeRun').onclick = runTyped;
ui.typeInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') { e.preventDefault(); runTyped(); }
});

/* ---------- boot ---------- */

recog = setupRecognition();
buildTestList();
render();
if ('speechSynthesis' in window) window.speechSynthesis.getVoices();

})();
