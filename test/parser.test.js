const P = require('../src/parser.js');
const { SEED_CUSTOMERS } = require('../src/data.js');

let pass = 0, fail = 0;
function eq(label, got, want) {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (ok) { pass++; console.log('  ok   ' + label); }
  else {
    fail++;
    console.log('  FAIL ' + label +
      '\n       got  ' + JSON.stringify(got) +
      '\n       want ' + JSON.stringify(want));
  }
}

console.log('\n-- Hindi number words --');
eq('दो सौ चालीस', P.wordsToNumber(P.tokenise('दो सौ चालीस')), 240);
eq('ढाई सौ', P.wordsToNumber(P.tokenise('ढाई सौ')), 250);
eq('डेढ़ सौ', P.wordsToNumber(P.tokenise('डेढ़ सौ')), 150);
eq('साढ़े तीन सौ', P.wordsToNumber(P.tokenise('साढ़े तीन सौ')), 350);
eq('पौने दो सौ', P.wordsToNumber(P.tokenise('पौने दो सौ')), 175);
eq('सवा सौ', P.wordsToNumber(P.tokenise('सवा सौ')), 125);
eq('तीन हज़ार', P.wordsToNumber(P.tokenise('तीन हज़ार')), 3000);
eq('दो हज़ार पांच सौ', P.wordsToNumber(P.tokenise('दो हज़ार पांच सौ')), 2500);
eq('चार सौ बीस', P.wordsToNumber(P.tokenise('चार सौ बीस')), 420);
eq('पांच सौ', P.wordsToNumber(P.tokenise('पांच सौ')), 500);
eq('dhai sau (latin)', P.wordsToNumber(P.tokenise('dhai sau')), 250);
eq('two fifty (english idiom)', P.wordsToNumber(P.tokenise('two fifty')), 250);
eq('fifteen hundred', P.wordsToNumber(P.tokenise('fifteen hundred')), 1500);
eq('240 (digits)', P.wordsToNumber(P.tokenise('240')), 240);

console.log('\n-- amount is not a quantity --');
eq('do kilo cheeni, 240 rupaye -> 240',
   P.extractAmount('शर्मा जी दो किलो चीनी एक सर्फ दो सौ चालीस रुपये उधार').amount, 240);
eq('bare quantity', P.extractAmount('दो किलो चावल').amount, 2);

console.log('\n-- fuzzy and phonetic names --');
eq('सरमा -> शर्मा जी',
   P.matchCustomer('सरमा जी को लिख दो', SEED_CUSTOMERS).matches.map(c => c.latin),
   ['Sharma ji']);
eq('Sarma -> Sharma ji',
   P.matchCustomer('Sarma ji 100 udhaar', SEED_CUSTOMERS).matches.map(c => c.latin),
   ['Sharma ji']);
eq('गुप्ता आंटी',
   P.matchCustomer('गुप्ता आंटी का पांच सौ आ गया', SEED_CUSTOMERS).matches.map(c => c.latin),
   ['Gupta aunty']);
eq('phonetic key collapses scripts',
   P.phoneticKey('शर्मा') === P.phoneticKey('सरमा'), true);

console.log('\n-- learned aliases (personal dictionary) --');
const withAlias = SEED_CUSTOMERS.map(c =>
  c.id === 'c7' ? { ...c, aliases: ['इरफ़ान', 'irfaan'] } : c);
eq('confirmed alias matches exactly',
   P.matchCustomer('इरफ़ान भाई को दो सौ उधार', withAlias).matches.map(c => c.latin),
   ['Irfan bhai']);

console.log('\n-- Wispr-style self-correction --');
const sc1 = P.parse('शर्मा जी दो सौ चालीस नहीं नहीं दो सौ साठ रुपये उधार',
                    SEED_CUSTOMERS, { confidence: 0.9 });
eq('amount after correction wins', sc1.amount, 260);
eq('flagged as self-corrected', sc1.selfCorrected, true);
eq('still an udhaar entry', sc1.intent, 'udhaar');

console.log('\n-- disfluencies dropped --');
const d1 = P.parse('मतलब वो शर्मा जी को अरे तीन सौ उधार',
                   SEED_CUSTOMERS, { confidence: 0.9 });
eq('fillers removed from clean text', d1.clean.includes('मतलब'), false);
eq('still finds the customer', d1.matches.map(c => c.latin), ['Sharma ji']);

console.log('\n-- the five demo phrases --');

const t1 = P.parse('शर्मा जी दो किलो चीनी एक सर्फ दो सौ चालीस रुपये उधार',
                   SEED_CUSTOMERS, { confidence: 0.9 });
eq('1 intent', t1.intent, 'udhaar');
eq('1 amount', t1.amount, 240);
eq('1 customer', t1.matches.map(c => c.latin), ['Sharma ji']);
eq('1 items', t1.items, ['दो किलो चीनी', 'एक सर्फ']);
eq('1 clean', t1.problems, []);

const t2 = P.parse('गुप्ता आंटी का पांच सौ आ गया', SEED_CUSTOMERS, { confidence: 0.9 });
eq('2 intent', t2.intent, 'payment');
eq('2 amount', t2.amount, 500);
eq('2 customer', t2.matches.map(c => c.latin), ['Gupta aunty']);
eq('2 clean', t2.problems, []);

const t3 = P.parse('रमेश का कितना बाकी है', SEED_CUSTOMERS, { confidence: 0.9 });
eq('3 intent', t3.intent, 'balance');
eq('3 two Rameshes found', t3.matches.length, 2);
eq('3 asks which one', t3.problems, ['ambiguous_customer']);

const t4 = P.parse('वर्मा जी को डेढ़ सौ लिख दो', SEED_CUSTOMERS, { confidence: 0.9 });
eq('4 intent', t4.intent, 'udhaar');
eq('4 amount', t4.amount, 150);
eq('4 offers both readings', t4.amountAlternatives, [150, 200]);
eq('4 flags ambiguity', t4.problems, ['ambiguous_amount']);

const t5 = P.parse('पिछला वाला दो सौ चालीस नहीं चार सौ बीस था',
                   SEED_CUSTOMERS, { confidence: 0.9 });
eq('5 intent', t5.intent, 'correction');
eq('5 corrected amount', t5.amount, 420);

console.log('\n-- things going wrong --');
eq('missing amount',
   P.parse('शर्मा जी उधार', SEED_CUSTOMERS, { confidence: 0.9 }).problems,
   ['missing_amount']);
eq('low confidence',
   P.parse('शर्मा जी दो सौ उधार', SEED_CUSTOMERS, { confidence: 0.4 })
     .problems.includes('low_confidence'), true);
const n3 = P.parse('मुकेश जी को तीन सौ उधार', SEED_CUSTOMERS, { confidence: 0.9 });
eq('unknown customer', n3.problems, ['unknown_customer']);
eq('unknown name captured', n3.customerQuery, 'मुकेश');
eq('udhaar + payment cues -> ask',
   P.parse('शर्मा जी को दो सौ उधार दिया', SEED_CUSTOMERS, { confidence: 0.9 })
     .problems.includes('ambiguous_intent'), true);
eq('top dues needs no customer',
   P.parse('सबसे ज्यादा किसका बाकी है', SEED_CUSTOMERS, { confidence: 0.9 }).problems,
   []);
eq('top dues intent',
   P.parse('सबसे ज्यादा किसका बाकी है', SEED_CUSTOMERS, { confidence: 0.9 }).intent,
   'topDues');
eq('reminder intent',
   P.parse('शर्मा जी को रिमाइंडर भेजो', SEED_CUSTOMERS, { confidence: 0.9 }).intent,
   'reminder');

console.log('\n' + pass + ' passed, ' + fail + ' failed\n');
process.exit(fail ? 1 : 0);
