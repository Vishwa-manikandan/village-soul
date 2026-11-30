// Vilai Sollu — language understanding + dialogue engine.
// Shared by the browser (window.VilaiEngine) and the Node server (require('./public/js/engine.js')).
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.VilaiEngine = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const MIN_CONFIDENCE = 0.6;
  const COST_PER_KM = 12;   // ₹ per km for one tempo trip
  const TRIP_KG = 400;      // a tempo carries about 400 kg
  const MAX_CRATES = 200;   // above this, the quantity is read back

  const CROPS = {
    tomato: { en: 'Tomato', ta: 'தக்காளி' },
    onion: { en: 'Onion', ta: 'வெங்காயம்' },
    brinjal: { en: 'Brinjal', ta: 'கத்தரிக்காய்' },
  };
  const VARIETIES = {
    country: { en: 'country', ta: 'நாட்டு', factor: 1 },
    hybrid: { en: 'hybrid', ta: 'ஹைபிரிட்', factor: 1.18 },
  };
  const GRADES = {
    small: { en: 'small', ta: 'சிறிய', factor: 0.85 },
    medium: { en: 'medium', ta: 'நடுத்தர', factor: 1 },
    large: { en: 'large', ta: 'பெரிய', factor: 1.15 },
  };
  const UNIT_KG = { crate: 20, kg: 1 };
  const UNIT_TA = { crate: 'பெட்டி', kg: 'கிலோ' };
  const PRICE_TIME = { en: 'today, 6 am', ta: 'இன்று காலை 6 மணி' };

  // Demo mandi prices in ₹ per kg. Replace with Agmarknet + local agent reports in production.
  const MARKETS = [
    { id: 'vellore', en: 'Vellore', ta: { name: 'வேலூர்' }, km: 5, prices: { tomato: 15, onion: 26, brinjal: 18 } },
    { id: 'krishnagiri', en: 'Krishnagiri', ta: { name: 'கிருஷ்ணகிரி' }, km: 90, prices: { tomato: 13, onion: 29, brinjal: 16 } },
    { id: 'koyambedu', en: 'Koyambedu', ta: { name: 'கோயம்பேடு' }, km: 140, prices: { tomato: 18, onion: 24, brinjal: 21 } },
  ];

  const NUM = {
    onnu: 1, onru: 1, oru: 1, ஒன்று: 1, ஒரு: 1,
    rendu: 2, irandu: 2, இரண்டு: 2,
    moonu: 3, munru: 3, மூன்று: 3,
    naalu: 4, nalu: 4, நான்கு: 4, நாலு: 4, naal: 4,
    anju: 5, aindhu: 5, ஐந்து: 5, ainthu: 5,
    aaru: 6, aru: 6, ஆறு: 6,
    ezhu: 7, elu: 7, ஏழு: 7,
    ettu: 8, எட்டு: 8,
    onbadhu: 9, onpathu: 9, ஒன்பது: 9,
    pathu: 10, patthu: 10, ten: 10, பத்து: 10,
    irupathu: 20, iruvathu: 20, twenty: 20, இருபது: 20,
    muppathu: 30, thirty: 30, முப்பது: 30,
    naarpathu: 40, forty: 40, நாற்பது: 40,
    aimbathu: 50, fifty: 50, ஐம்பது: 50,
    arupathu: 60, sixty: 60, அறுபது: 60,
    elupathu: 70, seventy: 70, எழுபது: 70,
    enbadhu: 80, eighty: 80, எண்பது: 80,
    thonnooru: 90, ninety: 90, தொண்ணூறு: 90,
    nooru: 100, hundred: 100, நூறு: 100,
  };

  const CROP_WORDS = [
    ['tomato', ['thakkali', 'thakkaali', 'takkali', 'thakkalli', 'tamato', 'tomato', 'தக்காளி', 'தக்காலி']],
    ['onion', ['vengayam', 'vengaayam', 'venkayam', 'onion', 'வெங்காயம்', 'வெங்காய']],
    ['brinjal', ['kathirikai', 'kathirikkai', 'kathiri', 'brinjal', 'eggplant', 'கத்தரிக்காய்', 'கத்தரி']],
  ];
  const VARIETY_WORDS = [
    ['country', ['nattu', 'naattu', 'natu', 'country', 'desi', 'நாட்டு']],
    ['hybrid', ['hybrid', 'ஹைபிரிட்']],
  ];
  const GRADE_WORDS = [
    ['small', ['small', 'chinna', 'siriya', 'சிறிய']],
    ['medium', ['medium', 'nadutharam', 'naduththaram', 'நடுத்தர']],
    ['large', ['large', 'big', 'periya', 'பெரிய']],
  ];
  const AFFIRM = ['aama', 'aamaa', 'aam', 'ammam', 'yes', 'ya', 'sari', 'seri', 'ok', 'okay', 'correct', 'சரி', 'ஆமா', 'ஆம்'];
  const DENY = ['illa', 'illai', 'ila', 'no', 'இல்லை', 'இல்ல', 'வேண்டாம்'];
  const CLOSE = ['podhum', 'pothum', 'போதும்', 'nandri', 'நன்றி', 'thanks', 'thank', 'bye'];
  const OTHER_CROPS = ['carrot', 'potato', 'urulai', 'beans', 'cabbage', 'banana', 'chilli', 'chili', 'milagai', 'beetroot', 'cauliflower', 'vendakkai', 'drumstick', 'murungai', 'mango', 'coconut', 'thengai', 'garlic', 'poondu', 'கேரட்', 'உருளை', 'பீன்ஸ்', 'வாழை', 'மிளகாய்', 'வெண்டை', 'முருங்கை', 'தேங்காய்', 'பூண்டு'];
  const RUPEE_WORDS = ['rupai', 'rubai', 'rupee', 'rupees', 'rooba', 'ரூபாய்', '₹'];

  const GREETING = {
    ta: 'வணக்கம்! நான் விலை சொல்லு. எந்த காய், எவ்வளவு என்று சொல்லுங்கள்.',
    en: "Vanakkam! I'm Vilai Sollu. Tell me which vegetable and how much.",
  };
  const ASK_CROP = {
    ta: 'எந்த காய்? தக்காளி, வெங்காயம், கத்தரிக்காய் — சொல்லுங்கள்.',
    en: 'Which vegetable? Tomato, onion or brinjal.',
  };
  const ASK_QTY = {
    ta: 'எவ்வளவு? எத்தனை பெட்டி என்று சொல்லுங்கள்.',
    en: 'How much? How many crates?',
  };
  const TEMPO_PROMPT = { ta: 'டெம்போ இருக்கா, இல்லையா?', en: 'Do you have a tempo (transport), yes or no?' };
  const NOT_HEARD = { ta: 'மன்னிக்கவும், சரியாகக் கேட்கவில்லை.', en: "Sorry, I didn't hear that properly." };
  const SILENCE_1 = { ta: 'மீண்டும் சொல்லுங்கள். எந்த காய், எவ்வளவு?', en: 'Please say that again. Which vegetable, how much?' };
  const SILENCE_2 = { ta: 'நன்றி, வணக்கம்! பிறகு மீண்டும் கூப்பிடுங்கள்.', en: 'Thank you. Goodbye — call again later.' };
  const THANKS = { ta: 'நன்றி, வணக்கம்!', en: 'Thank you. Goodbye!' };
  const KEYPAD_PROMPT = {
    ta: 'கீபேட் பயன்படுத்துங்கள்: 1 தக்காளி, 2 வெங்காயம், 3 கத்தரிக்காய்.',
    en: 'Use the keypad: 1 tomato, 2 onion, 3 brinjal.',
  };
  const UNKNOWN_CROP = {
    ta: 'இப்போதைக்கு தக்காளி, வெங்காயம், கத்தரிக்காய் மட்டும் தான். எந்த காய் சொல்லுங்கள்.',
    en: 'Right now I only cover tomato, onion and brinjal. Which one?',
  };
  const NOT_UNDERSTOOD = { ta: 'புரியவில்லை.', en: "I didn't understand." };
  const ASK_OFFER = {
    ta: 'வியாபாரி கிலோவுக்கு எவ்வளவு கேட்கிறார்? உதாரணம்: பத்து ரூபாய்.',
    en: 'How much per kilo is the trader offering? For example: pathu rupai.',
  };
  const NEGOTIATE_HINT = {
    ta: 'வியாபாரி விலை சொன்னா, எவ்வளவு கேக்குறாரு என்று சொல்லுங்கள்.',
    en: "If the trader made an offer, say how much they're asking.",
  };

  function normalize(text) {
    return String(text == null ? '' : text)
      .toLowerCase()
      .replace(/[^\p{L}\p{M}\p{N}\s₹]/gu, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function tokenize(text) {
    const norm = normalize(text);
    return norm ? norm.split(' ') : [];
  }

  function numValue(token) {
    if (!token) return null;
    if (/^\d+(?:\.\d+)?$/.test(token)) return Number(token);
    if (Object.prototype.hasOwnProperty.call(NUM, token)) return NUM[token];
    return null;
  }

  function numberAt(tokens, index) {
    const first = numValue(tokens[index]);
    if (first === null) return null;
    const next = numValue(tokens[index + 1]);
    if (next !== null && first >= 10 && next < 10) return first + next;
    return first;
  }

  // Sums the number words immediately before `endIndex` (handles "irupathu anju" = 25).
  function numberRun(tokens, endIndex) {
    let total = 0;
    let found = false;
    for (let j = endIndex - 1; j >= 0 && j >= endIndex - 3; j -= 1) {
      const value = numValue(tokens[j]);
      if (value === null) {
        if (found) break;
        continue;
      }
      total += value;
      found = true;
    }
    return found ? total : null;
  }

  function hasWord(norm, words) {
    return words.some(function (word) {
      if (/[\u0B80-\u0BFF]/.test(word)) return norm.indexOf(word) !== -1;
      return new RegExp('(^|\\s)' + word + '($|\\s)').test(norm);
    });
  }

  function detectFrom(table, norm) {
    for (let i = 0; i < table.length; i += 1) {
      const key = table[i][0];
      const words = table[i][1];
      for (let j = 0; j < words.length; j += 1) {
        if (norm.indexOf(words[j]) !== -1) return key;
      }
    }
    return null;
  }

  function unitOf(token) {
    if (!token) return null;
    if (['crate', 'crates', 'krate', 'krates', 'petti', 'petty', 'பெட்டி', 'பெட்டிகள்'].indexOf(token) !== -1) return 'crate';
    if (['kg', 'kgs', 'kilo', 'kilos', 'கிலோ'].indexOf(token) !== -1) return 'kg';
    return null;
  }

  function isRupeeToken(token) {
    return RUPEE_WORDS.indexOf(token) !== -1;
  }

  function extractQty(tokens) {
    for (let i = 1; i < tokens.length; i += 1) {
      const unit = unitOf(tokens[i]);
      if (!unit) continue;
      const qty = numberRun(tokens, i);
      if (qty !== null && qty > 0) return { qty: qty, unit: unit };
    }
    return null;
  }

  function extractOffer(tokens) {
    for (let i = 0; i < tokens.length; i += 1) {
      if (!isRupeeToken(tokens[i])) continue;
      const qty = numberRun(tokens, i);
      if (qty !== null && qty > 0) return qty;
    }
    const firstIndex = tokens.findIndex(function (t) { return numValue(t) !== null; });
    if (firstIndex === -1) return null;
    return numberRun(tokens, firstIndex + 1);
  }

  function parseUtterance(text) {
    const norm = normalize(text);
    const tokens = tokenize(text);
    const out = {
      text: String(text == null ? '' : text),
      crop: detectFrom(CROP_WORDS, norm),
      variety: detectFrom(VARIETY_WORDS, norm),
      grade: detectFrom(GRADE_WORDS, norm),
      qty: null,
      unit: null,
      hasTempo: null,
      offer: null,
      affirm: hasWord(norm, AFFIRM),
      deny: hasWord(norm, DENY),
      close: hasWord(norm, CLOSE),
      unknownCrop: false,
    };
    out.unknownCrop = !out.crop && hasWord(norm, OTHER_CROPS);

    if (/\btempo\b/.test(norm) || norm.indexOf('டெம்போ') !== -1 || norm.indexOf('வாகனம்') !== -1) {
      out.hasTempo = !(out.deny || /\bno\b/.test(norm) || norm.indexOf('இல்லை') !== -1);
    }

    const rupeeTalk = tokens.some(isRupeeToken) || /\btrader\b|kekkuraan|vyabari|வியாபாரி/.test(norm);
    if (rupeeTalk) {
      out.offer = extractOffer(tokens);
    }

    if (out.offer === null) {
      const qty = extractQty(tokens);
      if (qty) {
        out.qty = qty.qty;
        out.unit = qty.unit;
      } else if (out.crop) {
        const firstIndex = tokens.findIndex(function (t) { return numValue(t) !== null; });
        if (firstIndex !== -1) {
          const value = numberRun(tokens, firstIndex + 1);
          if (value !== null && value > 0) {
            out.qty = value;
            out.unit = 'crate';
          }
        }
      }
    }

    return out;
  }

  function slotsWithDefaults(slots) {
    const s = Object.assign({}, slots || {});
    if (!CROPS[s.crop]) s.crop = 'tomato';
    if (!VARIETIES[s.variety]) s.variety = s.crop === 'tomato' ? 'country' : null;
    if (!GRADES[s.grade]) s.grade = 'medium';
    if (!UNIT_KG[s.unit]) s.unit = 'crate';
    if (!(Number(s.qty) > 0)) s.qty = 10;
    s.qty = Number(s.qty);
    return s;
  }

  function unitPriceFor(market, slots) {
    const base = market.prices[slots.crop];
    if (!base) return 0;
    const grade = GRADES[slots.grade] || GRADES.medium;
    const variety = slots.crop === 'tomato' && VARIETIES[slots.variety] ? VARIETIES[slots.variety] : { factor: 1 };
    return Math.round(base * grade.factor * variety.factor * 100) / 100;
  }

  function rankMarkets(slots, hasTempo) {
    const s = slotsWithDefaults(slots);
    const qtyKg = s.qty * UNIT_KG[s.unit];
    const trips = Math.max(1, Math.ceil(qtyKg / TRIP_KG));
    const rows = MARKETS.map(function (m) {
      const price = unitPriceFor(m, s);
      const revenue = Math.round(price * qtyKg);
      const transport = hasTempo === false ? 0 : Math.round(m.km * COST_PER_KM * trips);
      return {
        id: m.id,
        en: m.en,
        name: m.en,
        ta: m.ta.name,
        nameTa: m.ta.name,
        km: m.km,
        price: price,
        qtyKg: qtyKg,
        trips: trips,
        revenue: revenue,
        transport: transport,
        net: revenue - transport,
        perKgNet: Math.round(((revenue - transport) / qtyKg) * 10) / 10,
      };
    });
    rows.sort(function (a, b) { return b.net - a.net || a.km - b.km; });
    return rows;
  }

  function nearestMarket(slots) {
    const s = slotsWithDefaults(slots);
    return MARKETS.slice().sort(function (a, b) { return a.km - b.km; })[0];
  }

  function evaluateDeal(slots, offer) {
    const s = slotsWithDefaults(slots);
    const nearest = nearestMarket(s);
    const marketPrice = Math.round(unitPriceFor(nearest, s));
    const askFor = Math.ceil(marketPrice * 0.85);
    const value = Number(offer);
    let verdict = 'fair';
    if (value < marketPrice * 0.85) verdict = 'low';
    else if (value >= marketPrice * 1.05) verdict = 'good';

    let message;
    if (verdict === 'low') {
      message = {
        ta: 'குறைவு. குறைந்தது ₹' + askFor + ' கேளுங்க. ' + nearest.ta.name + ' விலை கிலோ ₹' + marketPrice + '.',
        en: "That's low. Ask for at least ₹" + askFor + '. ' + nearest.en + ' is ₹' + marketPrice + '/kg today.',
      };
    } else if (verdict === 'good') {
      message = {
        ta: 'நல்ல விலை! ' + nearest.ta.name + ' விலையை விட அதிகம். கொடுங்க.',
        en: "That's a good offer — above today's " + nearest.en + ' rate of ₹' + marketPrice + '/kg.',
      };
    } else {
      message = {
        ta: 'பரவாயில்லை. ' + nearest.ta.name + ' இன்றைய விலை கிலோ ₹' + marketPrice + '.',
        en: "That's fair. " + nearest.en + ' is ₹' + marketPrice + '/kg today.',
      };
    }

    return {
      verdict: verdict,
      offer: value,
      marketPrice: marketPrice,
      askFor: askFor,
      nearest: { id: nearest.id, en: nearest.en, ta: nearest.ta.name, km: nearest.km },
      message: message,
    };
  }

  function confirmText(slots) {
    const s = slotsWithDefaults(slots);
    const qtyPart = s.qty + ' ' + UNIT_TA[s.unit];
    const varietyPart = s.crop === 'tomato' && s.variety ? VARIETIES[s.variety].ta + ' ' : '';
    const varietyEn = s.crop === 'tomato' && s.variety ? VARIETIES[s.variety].en + ' ' : '';
    return {
      ta: qtyPart + ' ' + varietyPart + CROPS[s.crop].ta + ', ' + GRADES[s.grade].ta + ' தரம். சரியா?',
      en: s.qty + ' ' + (s.unit === 'kg' ? 'kg' : 'crate' + (s.qty > 1 ? 's' : '')) + ' of ' + varietyEn +
        CROPS[s.crop].en.toLowerCase() + ', ' + GRADES[s.grade].en + ' grade. Is that right?',
    };
  }

  function pricesText(slots) {
    const ranked = rankMarkets(slots, true).slice().sort(function (a, b) { return b.price - a.price; }).slice(0, 2);
    const taParts = ranked.map(function (m) { return m.nameTa + ' கிலோ ₹' + m.price; });
    const enParts = ranked.map(function (m) { return m.name + ' ₹' + m.price + '/kg'; });
    return {
      ta: PRICE_TIME.ta + ' விலை: ' + taParts.join(', ') + '. ' + TEMPO_PROMPT.ta,
      en: PRICE_TIME.en + ' price: ' + enParts.join(', ') + '. ' + TEMPO_PROMPT.en,
    };
  }

  function createCall() {
    const state = {
      step: 'greeting',
      slots: { crop: null, variety: null, grade: null, qty: null, unit: null },
      failures: 0,
      silences: 0,
      keypad: false,
      keypadStage: 'crop',
      keypadQty: '',
      pendingBigQty: false,
      pendingOffer: null,
      readbackOffer: null,
      lastAdvice: null,
      done: false,
    };

    function snapshot(step, message, event, extra) {
      const out = {
        step: step,
        event: event,
        reply: message,
        slots: Object.assign({}, state.slots),
        keypad: state.keypad,
        done: state.done,
      };
      if (extra) Object.assign(out, extra);
      return out;
    }

    function mergeSlots(update) {
      const slots = state.slots;
      if (update.crop) {
        slots.crop = update.crop;
        if (update.crop !== 'tomato') slots.variety = null;
      }
      if (update.variety) slots.variety = update.variety;
      if (update.grade) slots.grade = update.grade;
      if (update.qty) {
        slots.qty = update.qty;
        slots.unit = update.unit || slots.unit || 'crate';
      }
      if (update.unit && slots.qty) slots.unit = update.unit;
      if (slots.crop === 'tomato' && !slots.variety) slots.variety = 'country';
      if (!slots.grade) slots.grade = 'medium';
      return slots;
    }

    function currentPrompt() {
      if (!state.slots.crop) return ASK_CROP;
      if (!state.slots.qty) return ASK_QTY;
      if (state.step === 'tempo') return TEMPO_PROMPT;
      return NEGOTIATE_HINT;
    }

    function askMissing() {
      if (!state.slots.crop) {
        state.step = 'details';
        return snapshot('details', ASK_CROP, 'understood');
      }
      if (!state.slots.qty) {
        state.step = 'details';
        return snapshot('details', ASK_QTY, 'understood');
      }
      state.step = 'confirm';
      return snapshot('confirm', confirmText(state.slots), 'understood');
    }

    function givePrices() {
      state.step = 'tempo';
      state.failures = 0;
      return snapshot('tempo', pricesText(state.slots), 'understood');
    }

    function bestMarket(hasTempo) {
      const ranked = rankMarkets(state.slots, hasTempo);
      state.step = 'negotiate';
      state.failures = 0;
      if (hasTempo === false) {
        const nearest = ranked.slice().sort(function (a, b) { return a.km - b.km; })[0];
        state.lastAdvice = nearest;
        return snapshot('negotiate', {
          ta: nearest.nameTa + '-க்கு போங்க, அருகில் உள்ள சந்தை. கிலோ ₹' + nearest.price + '. ' + NEGOTIATE_HINT.ta,
          en: 'Go to ' + nearest.name + ', the nearest market, at ₹' + nearest.price + '/kg. ' + NEGOTIATE_HINT.en,
        }, 'understood');
      }
      const best = ranked[0];
      const second = ranked[1];
      const diff = Math.max(0, best.net - (second ? second.net : 0));
      state.lastAdvice = best;
      return snapshot('negotiate', {
        ta: best.nameTa + '-க்கு போங்க, ₹' + diff + ' அதிகம் கிடைக்கும். கிலோ ₹' + best.price + '. ' + NEGOTIATE_HINT.ta,
        en: 'Go to ' + best.name + ' — ₹' + diff + ' more after transport. ₹' + best.price + '/kg. ' + NEGOTIATE_HINT.en,
      }, 'understood');
    }

    function finish() {
      state.done = true;
      state.step = 'done';
      return snapshot('done', THANKS, 'end');
    }

    function handleSilence() {
      state.silences += 1;
      if (state.silences >= 2) return finish();
      return snapshot(state.step, SILENCE_1, 'silence');
    }

    function handleKeypad(raw) {
      const text = String(raw == null ? '' : raw).trim();
      if (state.keypadStage === 'crop') {
        const crops = { 1: 'tomato', 2: 'onion', 3: 'brinjal' };
        if (crops[text]) {
          state.slots.crop = crops[text];
          state.slots.variety = crops[text] === 'tomato' ? 'country' : null;
          state.slots.grade = 'medium';
          state.keypadStage = 'qty';
          return snapshot('keypad', {
            ta: 'எத்தனை பெட்டி? எண்ணை அழுத்தி # போடுங்கள்.',
            en: 'How many crates? Type the number, then press #.',
          }, 'understood', { keypad: true });
        }
        return snapshot('keypad', KEYPAD_PROMPT, 'not-understood', { keypad: true });
      }
      if (state.keypadStage === 'qty') {
        if (/^\d+$/.test(text)) {
          state.keypadQty = text;
          return snapshot('keypad', {
            ta: text + ' பெட்டி. # அழுத்துங்கள்.',
            en: text + ' crates. Press # to confirm.',
          }, 'understood', { keypad: true });
        }
        if (text === '#' && state.keypadQty) {
          state.slots.qty = Math.max(1, Number(state.keypadQty) || 1);
          state.slots.unit = 'crate';
          state.keypad = false;
          state.keypadStage = 'crop';
          state.keypadQty = '';
          return givePrices();
        }
        return snapshot('keypad', {
          ta: 'எண்ணை அழுத்தி # போடுங்கள்.',
          en: 'Type the number, then press #.',
        }, 'not-understood', { keypad: true });
      }
      state.keypad = false;
      return snapshot(state.step, currentPrompt(), 'understood');
    }

    function resetSlots() {
      state.slots = { crop: null, variety: null, grade: null, qty: null, unit: null };
      state.lastAdvice = null;
    }

    // Input that could not be understood counts like a mishearing: never guess,
    // and after two in a row switch to the keypad.
    function misheard(prefix) {
      state.failures += 1;
      if (state.failures >= 2) {
        state.failures = 0;
        state.keypad = true;
        state.keypadStage = state.slots.crop ? 'qty' : 'crop';
        return snapshot('keypad', KEYPAD_PROMPT, 'keypad-fallback', { keypad: true });
      }
      const prompt = currentPrompt();
      return snapshot(state.step, { ta: prefix.ta + ' ' + prompt.ta, en: prefix.en + ' ' + prompt.en },
        prefix === NOT_HEARD ? 'not-heard' : 'not-understood');
    }

    function dealReply(offer) {
      const deal = evaluateDeal(state.slots, offer);
      state.step = 'negotiate';
      state.failures = 0;
      return snapshot('negotiate', deal.message, 'deal', { deal: deal });
    }

    function handle(text, options) {
      const opts = options || {};
      const confidence = typeof opts.confidence === 'number' ? opts.confidence : 1;
      const raw = String(text == null ? '' : text).trim();

      if (state.done) return snapshot('done', THANKS, 'end');
      if (!raw) return handleSilence();
      if (state.keypad) {
        if (/^[0-9#*]+$/.test(raw)) return handleKeypad(raw);
        // still noisy: stay on the keypad
        if (confidence < MIN_CONFIDENCE) return snapshot('keypad', KEYPAD_PROMPT, 'keypad', { keypad: true });
        // clear speech again: go back to voice
        state.keypad = false;
        state.keypadStage = 'crop';
        state.keypadQty = '';
      }

      if (confidence < MIN_CONFIDENCE) return misheard(NOT_HEARD);

      const u = parseUtterance(raw);

      if (state.readbackOffer !== null) {
        const pending = state.readbackOffer;
        state.readbackOffer = null;
        if (u.affirm && !u.deny) {
          if (state.slots.crop) return dealReply(pending);
          state.pendingOffer = pending;
          state.step = 'details';
          return snapshot('details', ASK_CROP, 'understood');
        }
        if (u.deny && !u.offer) return snapshot(state.step, ASK_OFFER, 'understood');
      }

      if (u.unknownCrop && !u.crop) {
        state.failures = 0;
        return snapshot(state.step, UNKNOWN_CROP, 'understood');
      }

      if (state.pendingBigQty) {
        state.pendingBigQty = false;
        if (u.affirm) return advanceAfterSlots();
        if (u.deny) {
          state.slots.qty = null;
          return askMissing();
        }
        mergeSlots(u);
        return askMissing();
      }

      if (u.offer) {
        const slots = mergeSlots(u);
        if (u.offer < 1 || u.offer > 100) {
          state.readbackOffer = u.offer;
          return snapshot(state.step, {
            ta: '₹' + u.offer + ' — சரியா? கிலோ விலை 1 முதல் 100 வரை இருக்கும்.',
            en: '₹' + u.offer + ' — is that right? A price should be between ₹1 and ₹100 per kg.',
          }, 'readback', { readback: true });
        }
        if (!slots.crop) {
          state.pendingOffer = u.offer;
          state.step = 'details';
          return snapshot('details', ASK_CROP, 'understood');
        }
        return dealReply(u.offer);
      }

      if (state.step === 'greeting' || state.step === 'details') {
        if (!(u.crop || u.qty || u.variety || u.grade)) {
          if (u.close) return finish();
          return misheard(NOT_UNDERSTOOD);
        }
        mergeSlots(u);
        state.failures = 0;
        if (state.pendingOffer !== null && state.slots.crop) {
          const pending = state.pendingOffer;
          state.pendingOffer = null;
          return dealReply(pending);
        }
        return advanceAfterSlots();
      }

      if (state.step === 'confirm') {
        if (u.affirm) return givePrices();
        if (u.qty || u.crop || u.variety || u.grade) {
          mergeSlots(u);
          return advanceAfterSlots();
        }
        if (u.deny) { resetSlots(); return askMissing(); }
        return misheard({ ta: 'சரியா? ஆமா அல்லது இல்லை சொல்லுங்கள்.', en: 'Is that right? Please say yes or no.' });
      }

      if (state.step === 'tempo') {
        if (u.hasTempo === true || u.affirm) return bestMarket(true);
        if (u.hasTempo === false || u.deny) return bestMarket(false);
        return misheard(NOT_UNDERSTOOD);
      }

      if (u.close) return finish();
      // After advice: a new crop, a corrected quantity or grade starts a fresh check.
      if (u.crop || u.qty || u.variety || u.grade) {
        if (u.crop && u.crop !== state.slots.crop) resetSlots();
        mergeSlots(u);
        state.failures = 0;
        return advanceAfterSlots();
      }
      if (u.deny) return finish();
      if (u.affirm) {
        state.failures = 0;
        return snapshot('negotiate', NEGOTIATE_HINT, 'understood');
      }
      return misheard(NOT_UNDERSTOOD);
    }

    function advanceAfterSlots() {
      if (state.slots.qty && state.slots.qty > MAX_CRATES) {
        state.pendingBigQty = true;
        state.step = 'details';
        return snapshot('details', {
          ta: state.slots.qty + ' பெட்டியா? நிறைய இருக்கே. சரியா?',
          en: state.slots.qty + ' crates? That is a lot. Is that right?',
        }, 'readback', { readback: true });
      }
      return askMissing();
    }

    function start() {
      state.step = 'greeting';
      return snapshot('greeting', GREETING, 'greeting');
    }

    return {
      state: state,
      start: start,
      handle: handle,
      silence: handleSilence,
      currentPrompt: currentPrompt,
    };
  }

  return {
    MIN_CONFIDENCE: MIN_CONFIDENCE,
    COST_PER_KM: COST_PER_KM,
    MAX_CRATES: MAX_CRATES,
    CROPS: CROPS,
    VARIETIES: VARIETIES,
    GRADES: GRADES,
    UNIT_KG: UNIT_KG,
    PRICE_TIME: PRICE_TIME,
    MARKETS: MARKETS,
    parseUtterance: parseUtterance,
    rankMarkets: rankMarkets,
    evaluateDeal: evaluateDeal,
    nearestMarket: nearestMarket,
    confirmText: confirmText,
    createCall: createCall,
  };
});
