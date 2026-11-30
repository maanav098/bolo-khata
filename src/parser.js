/* Bolo Khata - speech parser.
   Turns a raw transcript (Devanagari from hi-IN recognition, or Hinglish in
   Latin script) into { intent, customer, items, amount, problems }.
   No network calls, no API keys: everything here is deterministic.

   Three behaviours are borrowed from Wispr Flow's dictation model:
     - mid-utterance self-correction ("240 nahi nahi 260" -> 260)
     - a personal dictionary that learns spoken name forms (customer.aliases)
     - disfluency stripping ("matlab", "woh", "arre")                        */

/* ---------- number words ---------- */

const UNITS = {
  'एक': 1, 'दो': 2, 'तीन': 3, 'चार': 4, 'पांच': 5, 'पाँच': 5, 'छह': 6, 'छे': 6,
  'सात': 7, 'आठ': 8, 'नौ': 9, 'दस': 10, 'ग्यारह': 11, 'बारह': 12, 'तेरह': 13,
  'चौदह': 14, 'पंद्रह': 15, 'पन्द्रह': 15, 'सोलह': 16, 'सत्रह': 17, 'अठारह': 18,
  'उन्नीस': 19, 'बीस': 20, 'इक्कीस': 21, 'बाईस': 22, 'पच्चीस': 25, 'तीस': 30,
  'पैंतीस': 35, 'चालीस': 40, 'पैंतालीस': 45, 'पचास': 50, 'पचपन': 55, 'साठ': 60,
  'पैंसठ': 65, 'सत्तर': 70, 'पचहत्तर': 75, 'अस्सी': 80, 'पचासी': 85, 'नब्बे': 90,
  'पंचानबे': 95,

  'ek': 1, 'do': 2, 'teen': 3, 'char': 4, 'chaar': 4, 'paanch': 5, 'panch': 5,
  'chhe': 6, 'chah': 6, 'saat': 7, 'aath': 8, 'nau': 9, 'das': 10, 'dus': 10,
  'gyarah': 11, 'barah': 12, 'terah': 13, 'chaudah': 14, 'pandrah': 15,
  'solah': 16, 'satrah': 17, 'atharah': 18, 'unnis': 19, 'bees': 20, 'bis': 20,
  'pacchis': 25, 'pachees': 25, 'tees': 30, 'chalis': 40, 'chaalis': 40,
  'pachas': 50, 'pachaas': 50, 'saath': 60, 'sattar': 70, 'assi': 80,
  'nabbe': 90,
};

/* English number words are tracked separately: English speech has the
   "two fifty" = 250 idiom, which Hindi does not. */
const ENGLISH_UNITS = {
  'one': 1, 'two': 2, 'three': 3, 'four': 4, 'five': 5, 'six': 6, 'seven': 7,
  'eight': 8, 'nine': 9, 'ten': 10, 'eleven': 11, 'twelve': 12,
  'thirteen': 13, 'fourteen': 14, 'fifteen': 15, 'sixteen': 16,
  'seventeen': 17, 'eighteen': 18, 'nineteen': 19,
};
const ENGLISH_TENS = {
  'twenty': 20, 'thirty': 30, 'forty': 40, 'fourty': 40, 'fifty': 50,
  'sixty': 60, 'seventy': 70, 'eighty': 80, 'ninety': 90,
};
Object.assign(UNITS, ENGLISH_UNITS, ENGLISH_TENS);

/* Fractional words that stand in for a whole unit: "ढाई सौ" = 2.5 x 100. */
const FRACTIONS = {
  'डेढ़': 1.5, 'डेढ': 1.5, 'dedh': 1.5, 'dedhh': 1.5,
  'ढाई': 2.5, 'ढाइ': 2.5, 'dhai': 2.5, 'dhaai': 2.5, 'dhayi': 2.5,
};

/* Prefixes applied to the next unit: सवा = +0.25, साढ़े = +0.5, पौने = -0.25 */
const MODIFIERS = {
  'सवा': 0.25, 'sava': 0.25, 'sawa': 0.25,
  'साढ़े': 0.5, 'साढे': 0.5, 'sadhe': 0.5, 'saadhe': 0.5,
  'पौने': -0.25, 'paune': -0.25, 'pone': -0.25,
};

const MULTIPLIERS = {
  'सौ': 100, 'sau': 100, 'hundred': 100,
  'हज़ार': 1000, 'हजार': 1000, 'hazaar': 1000, 'hazar': 1000, 'thousand': 1000,
  'लाख': 100000, 'lakh': 100000, 'lakhs': 100000,
};

const CURRENCY_WORDS = [
  'रुपये', 'रुपए', 'रूपये', 'रुपया', 'रुपे', 'रु',
  'rupaye', 'rupay', 'rupaiya', 'rupee', 'rupees', 'rs',
];

/* Wispr-style: words that mark a self-correction. The amount spoken AFTER
   the last of these wins, so the shopkeeper can fix himself mid-sentence. */
const CORRECTION_MARKERS = [
  'नहीं', 'नही', 'ना', 'गलत', 'ग़लत', 'अरे', 'सॉरी', 'रुको', 'रुक',
  'nahi', 'nahin', 'nai', 'na', 'galat', 'arre', 'are', 'sorry', 'ruko',
];

/* Wispr-style: disfluencies dropped before parsing. */
const FILLERS = [
  'उम', 'अं', 'हम्म', 'मतलब', 'वो', 'वोह', 'यानी', 'तो', 'हाँ', 'हां', 'अच्छा',
  'um', 'uh', 'hmm', 'matlab', 'woh', 'wo', 'yaani', 'toh', 'haan', 'acha',
  'basically', 'like',
];

/* ---------- intent keywords ---------- */

const INTENT_WORDS = {
  udhaar: ['उधार', 'उधारी', 'खाते', 'खाता', 'लिख', 'लिखो', 'लिखना', 'चढ़ा',
           'udhaar', 'udhar', 'likh', 'likho', 'likhdo', 'khaate', 'khate', 'credit'],
  payment: ['जमा', 'भुगतान', 'चुका', 'चुकाया', 'दिया', 'दिए', 'आ गया', 'आये',
            'आ गए', 'मिले', 'मिल गए', 'वापस', 'पेमेंट', 'भरा',
            'jama', 'jma', 'diya', 'diye', 'mile', 'aa gaya', 'aagaya',
            'payment', 'paid', 'wapas', 'chukaya', 'bhara'],
  balance: ['कितना', 'कितने', 'बाकी', 'बकाया', 'हिसाब', 'बैलेंस',
            'kitna', 'kitne', 'baaki', 'baki', 'bakaya', 'hisaab', 'balance'],
  topDues: ['सबसे ज्यादा', 'सबसे अधिक', 'सबसे ज़्यादा', 'सबसे बड़ा', 'किसका सबसे',
            'sabse zyada', 'sabse jyada', 'sabse adhik', 'highest'],
  reminder: ['रिमाइंडर', 'याद दिला', 'मैसेज', 'व्हाट्सएप', 'भेज', 'भेजो',
             'reminder', 'yaad dila', 'message', 'whatsapp', 'bhej', 'bhejo'],
  /* Editing a PAST entry needs an explicit back-reference. A bare "नहीं"
     is treated as a self-correction inside the current sentence instead. */
  correction: ['पिछला', 'पिछले', 'पिछली', 'सुधार', 'बदल', 'एडिट',
               'pichla', 'pichhla', 'pichle', 'sudhar', 'badal', 'edit'],
  cancel: ['रद्द', 'कैंसिल', 'हटा', 'मिटा', 'छोड़',
           'radd', 'cancel', 'hata', 'mita', 'chhod'],
};

const ITEM_WORDS = {
  'चीनी': 'चीनी', 'cheeni': 'चीनी', 'chini': 'चीनी', 'sugar': 'चीनी',
  'आटा': 'आटा', 'atta': 'आटा', 'aata': 'आटा', 'flour': 'आटा',
  'चावल': 'चावल', 'chawal': 'चावल', 'chaawal': 'चावल', 'rice': 'चावल',
  'दाल': 'दाल', 'daal': 'दाल', 'dal': 'दाल',
  'तेल': 'तेल', 'tel': 'तेल', 'oil': 'तेल',
  'दूध': 'दूध', 'doodh': 'दूध', 'dudh': 'दूध', 'milk': 'दूध',
  'नमक': 'नमक', 'namak': 'नमक', 'salt': 'नमक',
  'चाय': 'चाय', 'chai': 'चाय', 'chay': 'चाय', 'tea': 'चाय',
  'साबुन': 'साबुन', 'sabun': 'साबुन', 'saabun': 'साबुन', 'soap': 'साबुन',
  'सर्फ': 'सर्फ', 'सर्फ़': 'सर्फ', 'surf': 'सर्फ',
  'मैगी': 'मैगी', 'maggi': 'मैगी',
  'बिस्कुट': 'बिस्कुट', 'biscuit': 'बिस्कुट', 'biskut': 'बिस्कुट',
  'अंडा': 'अंडे', 'अंडे': 'अंडे', 'anda': 'अंडे', 'ande': 'अंडे', 'egg': 'अंडे',
  'ब्रेड': 'ब्रेड', 'bread': 'ब्रेड',
  'मसाला': 'मसाला', 'masala': 'मसाला',
};

const UNIT_WORDS = ['किलो', 'kilo', 'kg', 'ग्राम', 'gram', 'लीटर', 'litre',
                    'liter', 'पैकेट', 'packet', 'पाव', 'paav', 'pav',
                    'डिब्बा', 'dibba', 'बोतल', 'bottle'];

const HONORIFICS = ['जी', 'भाई', 'भैया', 'आंटी', 'अंकल', 'बहन', 'दीदी', 'साहब',
                    'ji', 'bhai', 'bhaiya', 'aunty', 'uncle', 'behan', 'didi',
                    'sahab', 'ka', 'ko', 'ke', 'ne', 'का', 'को', 'के', 'ने'];

/* ---------- text helpers ---------- */

function normalise(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/[।,.!?|]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function tokenise(text) {
  return normalise(text).split(' ').filter(Boolean);
}

function stripFillers(tokens) {
  return tokens.filter((t) => !FILLERS.includes(t));
}

function isNumberToken(t) {
  return (
    /^\d+$/.test(t) ||
    UNITS[t] !== undefined ||
    FRACTIONS[t] !== undefined ||
    MODIFIERS[t] !== undefined ||
    MULTIPLIERS[t] !== undefined
  );
}

/* Parse a run of number words into one integer.
   "दो सौ चालीस" -> 240,  "ढाई सौ" -> 250,  "साढ़े तीन सौ" -> 350,
   "two fifty" -> 250 (English idiom only). */
function wordsToNumber(tokens) {
  const toks = tokens
    .map((t) => t.replace(/[^ऀ-ॿa-z0-9]/g, ''))
    .filter(Boolean);

  // English idiom: a small unit directly followed by a tens word, with no
  // multiplier anywhere, means hundreds. "two fifty" = 250.
  if (toks.length === 2 &&
      ENGLISH_UNITS[toks[0]] !== undefined &&
      ENGLISH_TENS[toks[1]] !== undefined) {
    return ENGLISH_UNITS[toks[0]] * 100 + ENGLISH_TENS[toks[1]];
  }

  let total = 0;
  let current = 0;
  let pending = 0;
  let sawAny = false;

  for (const t of toks) {
    if (/^\d+$/.test(t)) { current += parseInt(t, 10); sawAny = true; continue; }
    if (FRACTIONS[t] !== undefined) { current += FRACTIONS[t]; sawAny = true; continue; }
    if (MODIFIERS[t] !== undefined) { pending = MODIFIERS[t]; sawAny = true; continue; }
    if (UNITS[t] !== undefined) {
      current += UNITS[t] + pending;
      pending = 0;
      sawAny = true;
      continue;
    }
    if (MULTIPLIERS[t] !== undefined) {
      const m = MULTIPLIERS[t];
      let base = current === 0 ? 1 : current;
      if (pending) { base += pending; pending = 0; }
      if (m >= 1000) { total += base * m; current = 0; }
      else { current = base * m; }
      sawAny = true;
      continue;
    }
  }

  if (pending && current === 0) current = pending;
  total += current;
  return sawAny && total > 0 ? Math.round(total) : null;
}

/* Split a transcript into runs of number words, tagging each run with
   whether a currency word or a quantity unit sat next to it. */
function numberRuns(tokens) {
  const runs = [];
  let run = null;

  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    if (isNumberToken(t)) {
      if (!run) run = { tokens: [], start: i, currency: false, isQuantity: false };
      run.tokens.push(t);
      continue;
    }
    if (run) {
      if (CURRENCY_WORDS.includes(t)) run.currency = true;
      if (UNIT_WORDS.includes(t)) run.isQuantity = true;
      run.end = i;
      runs.push(run);
      run = null;
    }
  }
  if (run) { run.end = tokens.length; runs.push(run); }

  return runs
    .map((r) => ({ ...r, value: wordsToNumber(r.tokens) }))
    .filter((r) => r.value !== null);
}

/* Pick the amount out of a transcript.
   Priority: the run after the last self-correction marker, then the run
   next to a currency word, then the largest run that is not a quantity. */
function extractAmount(text) {
  const tokens = stripFillers(tokenise(text));
  const runs = numberRuns(tokens);
  if (!runs.length) return { amount: null, tokens: [], corrected: false };

  const markerIdx = tokens.reduce(
    (last, t, i) => (CORRECTION_MARKERS.includes(t) ? i : last),
    -1
  );
  if (markerIdx >= 0) {
    const after = runs.filter((r) => r.start > markerIdx && !r.isQuantity);
    if (after.length) {
      return { amount: after[0].value, tokens: after[0].tokens, corrected: true };
    }
  }

  const money = runs.filter((r) => r.currency && !r.isQuantity);
  if (money.length) {
    const best = money[money.length - 1];
    return { amount: best.value, tokens: best.tokens, corrected: false };
  }

  const nonQty = runs.filter((r) => !r.isQuantity);
  const pool = nonQty.length ? nonQty : runs;
  const best = pool.reduce((a, b) => (b.value > a.value ? b : a));
  return { amount: best.value, tokens: best.tokens, corrected: false };
}

/* ---------- ambiguity ---------- */

/* Hindi amount words that sound alike over a noisy counter. If one is heard
   we offer both readings rather than silently saving a guess. */
const CONFUSABLE = [
  { heard: ['डेढ़', 'डेढ', 'dedh'], options: [1.5, 2], label: ['डेढ़', 'दो'] },
  { heard: ['ढाई', 'dhai', 'dhaai'], options: [2.5, 3], label: ['ढाई', 'तीन'] },
  { heard: ['सात', 'saat'], options: [7, 60], label: ['सात', 'साठ'] },
  { heard: ['नौ', 'nau'], options: [9, 90], label: ['नौ', 'नब्बे'] },
];

function amountAlternatives(text, amount) {
  const tokens = stripFillers(tokenise(text));
  for (const c of CONFUSABLE) {
    const idx = tokens.findIndex((t) => c.heard.includes(t));
    if (idx < 0) continue;
    let mult = 1;
    for (const t of tokens.slice(idx + 1)) {
      if (MULTIPLIERS[t] !== undefined) { mult = MULTIPLIERS[t]; break; }
      if (UNITS[t] !== undefined || CURRENCY_WORDS.includes(t)) break;
    }
    const alts = c.options.map((o) => Math.round(o * mult));
    if (alts.includes(amount) && new Set(alts).size > 1) {
      return { alternatives: alts, words: c.label };
    }
  }
  return null;
}

/* ---------- fuzzy and phonetic name matching ---------- */

function levenshtein(a, b) {
  const m = a.length, n = b.length;
  if (!m) return n;
  if (!n) return m;
  let prev = Array.from({ length: n + 1 }, (_, i) => i);
  for (let i = 1; i <= m; i++) {
    const cur = [i];
    for (let j = 1; j <= n; j++) {
      cur[j] = Math.min(
        prev[j] + 1,
        cur[j - 1] + 1,
        prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)
      );
    }
    prev = cur;
  }
  return prev[n];
}

/* Devanagari consonants mapped to a single Latin skeleton, so that a name
   heard in either script lands on the same key. Aspirated and retroflex
   pairs collapse together because recognition swaps them freely:
   "सरमा", "शर्मा" and "Sarma" all reduce to "srm". */
const DEVA_MAP = {
  'क': 'k', 'ख': 'k', 'ग': 'g', 'घ': 'g', 'ङ': 'n',
  'च': 'c', 'छ': 'c', 'ज': 'j', 'झ': 'j', 'ञ': 'n',
  'ट': 't', 'ठ': 't', 'ड': 'd', 'ढ': 'd', 'ण': 'n',
  'त': 't', 'थ': 't', 'द': 'd', 'ध': 'd', 'न': 'n',
  'प': 'p', 'फ': 'p', 'ब': 'b', 'भ': 'b', 'म': 'm',
  'य': 'y', 'र': 'r', 'ल': 'l', 'व': 'v',
  'श': 's', 'ष': 's', 'स': 's', 'ह': 'h',
  'ळ': 'l', 'क़': 'k', 'ख़': 'k', 'ग़': 'g', 'ज़': 'j', 'ड़': 'd',
  'ढ़': 'd', 'फ़': 'p', 'य़': 'y',
  'अ': '', 'आ': '', 'इ': '', 'ई': '', 'उ': '', 'ऊ': '',
  'ए': '', 'ऐ': '', 'ओ': '', 'औ': '', 'ऋ': '',
};

function phoneticKey(s) {
  let out = '';
  for (const ch of String(s || '').toLowerCase()) {
    if (DEVA_MAP[ch] !== undefined) { out += DEVA_MAP[ch]; continue; }
    if (ch >= 'ऀ' && ch <= 'ॿ') continue; // matras, virama, nasals
    out += ch;
  }
  return out
    .replace(/sh/g, 's')
    .replace(/ch/g, 'c')
    .replace(/ph|f/g, 'p')
    .replace(/th/g, 't')
    .replace(/kh/g, 'k')
    .replace(/gh/g, 'g')
    .replace(/dh/g, 'd')
    .replace(/bh/g, 'b')
    .replace(/w/g, 'v')
    .replace(/[aeiou]/g, '')
    .replace(/[^a-z]/g, '')
    .replace(/(.)\1+/g, '$1');
}

function stripHonorifics(tokens) {
  return tokens.filter((t) => !HONORIFICS.includes(t));
}

/* Returns { matches, query }. More than one match means we must ask which
   person was meant. Learned aliases are matched exactly, so a name the
   shopkeeper has confirmed once is never fuzzy again. */
function matchCustomer(text, customers) {
  const tokens = stripHonorifics(stripFillers(tokenise(text)));
  const results = [];

  for (const c of customers) {
    const exact = [c.first, c.firstLatin, c.name, c.latin]
      .concat(c.aliases || [])
      .filter(Boolean)
      .map(normalise);
    let best = Infinity;
    let hit = null;

    for (const tok of tokens) {
      if (tok.length < 3) continue;
      if (isNumberToken(tok) || ITEM_WORDS[tok] || UNIT_WORDS.includes(tok)) continue;

      for (const target of exact) {
        if (tok === target || target.startsWith(tok) || tok.startsWith(target)) {
          best = 0; hit = tok; break;
        }
        const d = levenshtein(tok, target);
        if (d / Math.max(tok.length, target.length) <= 0.4 && d < best) {
          best = d; hit = tok;
        }
        const pk = phoneticKey(tok);
        const pt = phoneticKey(target);
        if (pk && pt && pk === pt && best > 0.5) { best = 0.5; hit = tok; }
      }
      if (best === 0) break;
    }
    if (best <= 2) results.push({ customer: c, score: best, token: hit });
  }

  if (!results.length) {
    const keywords = Object.values(INTENT_WORDS).flat();
    const candidate = tokens.find(
      (t) =>
        t.length >= 3 &&
        !isNumberToken(t) &&
        !ITEM_WORDS[t] &&
        !UNIT_WORDS.includes(t) &&
        !CURRENCY_WORDS.includes(t) &&
        !CORRECTION_MARKERS.includes(t) &&
        !keywords.includes(t)
    );
    return { matches: [], query: candidate || null };
  }

  const bestScore = Math.min(...results.map((r) => r.score));
  const close = results.filter((r) => r.score <= bestScore + 0.5);
  return { matches: close.map((r) => r.customer), query: close[0].token };
}

/* ---------- items ---------- */

function extractItems(text) {
  const tokens = stripFillers(tokenise(text));
  const items = [];
  for (let i = 0; i < tokens.length; i++) {
    const canonical = ITEM_WORDS[tokens[i]];
    if (!canonical) continue;
    let qty = '';
    for (let j = Math.max(0, i - 3); j < i; j++) {
      const t = tokens[j];
      if (/^\d+$/.test(t) || UNITS[t] !== undefined || FRACTIONS[t] !== undefined) {
        qty = t + ' ';
      } else if (UNIT_WORDS.includes(t)) {
        qty += t + ' ';
      }
    }
    items.push((qty + canonical).trim());
  }
  return items;
}

/* ---------- intent ---------- */

function detectIntent(text) {
  const n = normalise(text);
  const score = {};
  for (const [intent, words] of Object.entries(INTENT_WORDS)) {
    score[intent] = words.filter((w) => n.includes(w)).length;
  }
  if (score.cancel) return 'cancel';
  if (score.correction) return 'correction';
  if (score.topDues) return 'topDues';
  if (score.reminder) return 'reminder';
  if (score.balance && !score.udhaar) return 'balance';
  if (score.payment && score.udhaar) return 'ambiguous';
  if (score.payment) return 'payment';
  if (score.udhaar) return 'udhaar';
  return 'unknown';
}

/* ---------- main entry point ---------- */

function parse(text, customers, opts) {
  const options = opts || {};
  const intent = detectIntent(text);
  const { amount, corrected } = extractAmount(text);
  const { matches, query } = matchCustomer(text, customers);
  const items = extractItems(text);
  const alt = amount !== null ? amountAlternatives(text, amount) : null;

  let resolved = intent;
  if (intent === 'unknown') {
    if (amount !== null && (matches.length || query)) resolved = 'udhaar';
    else if (matches.length && amount === null) resolved = 'balance';
  }

  const needsAmount =
    resolved === 'udhaar' || resolved === 'payment' || resolved === 'correction';
  /* topDues and cancel act on the whole ledger, so they never need a name. */
  const needsCustomer =
    resolved === 'udhaar' || resolved === 'payment' ||
    resolved === 'balance' || resolved === 'reminder';

  const problems = [];
  if (options.confidence !== undefined && options.confidence < 0.6) {
    problems.push('low_confidence');
  }
  if (resolved === 'ambiguous') problems.push('ambiguous_intent');
  if (alt) problems.push('ambiguous_amount');
  if (needsCustomer) {
    if (matches.length > 1) problems.push('ambiguous_customer');
    else if (!matches.length && query) problems.push('unknown_customer');
    else if (!matches.length && !query) problems.push('no_customer');
  }
  if (needsAmount && amount === null) problems.push('missing_amount');

  return {
    transcript: text,
    clean: stripFillers(tokenise(text)).join(' '),
    intent: resolved,
    rawIntent: intent,
    amount,
    selfCorrected: corrected,
    amountAlternatives: alt ? alt.alternatives : null,
    amountWords: alt ? alt.words : null,
    items,
    matches,
    customerQuery: query,
    confidence: options.confidence,
    problems,
    ok: problems.length === 0,
  };
}

const BoloParser = {
  parse, wordsToNumber, extractAmount, extractItems, matchCustomer,
  detectIntent, amountAlternatives, phoneticKey, normalise, tokenise,
  stripFillers, CORRECTION_MARKERS, FILLERS,
};

if (typeof module !== 'undefined') module.exports = BoloParser;
