// Vilai Sollu — speech, UI and test tools. Runs entirely in the browser.
(function () {
  'use strict';

  const E = window.VilaiEngine;
  const $ = (id) => document.getElementById(id);

  const transcript = $('transcript');
  const callBtn = $('callBtn');
  const micBtn = $('micBtn');
  const keypad = $('keypad');
  const chips = $('chips');
  const typeForm = $('typeForm');
  const typeInput = $('typeInput');
  const noiseToggle = $('noiseToggle');
  const confCap = $('confCap');
  const capLabel = $('capLabel');
  const langSelect = $('langSelect');
  const voiceSelect = $('voiceSelect');
  const voiceStatus = $('voiceStatus');
  const testVoiceBtn = $('testVoiceBtn');
  const statsBox = $('stats');
  const endBtn = $('endBtn');

  const PHRASES = [
    '10 crate nattu thakkali, medium quality',
    'illa, 40 petti',
    'carrot rate enna',
    'irupathu anju petti vengayam',
    'aama',
    'tempo irukku',
    'trader pathu rupai kekkuraan',
    'illa, podhum',
  ];

  let session = null;
  let callId = null;
  let recognition = null;
  let listening = false;
  let interimEl = null;
  let failures = 0;
  let audioCtx = null;
  let noiseNode = null;
  let callLang = null;        // 'ta' or 'en' once chosen for this call
  let choosingLang = false;   // true while the call asks "Tamil or English?"
  let warnedNoVoice = false;
  let wantListening = false;

  function el(tag, cls, text) {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text != null) node.textContent = text;
    return node;
  }

  function addBubble(who, primary, secondary) {
    const bubble = el('div', 'bubble ' + who);
    if (primary) bubble.appendChild(el('p', 'primary', primary));
    if (secondary) bubble.appendChild(el('p', 'secondary', secondary));
    transcript.appendChild(bubble);
    transcript.scrollTop = transcript.scrollHeight;
    return bubble;
  }

  // ---------- speech output ----------

  // Which language the call speaks: chosen at the start of the call, or set in Test tools.
  function activeLang() {
    if (callLang) return callLang;
    return langSelect.value === 'en' ? 'en' : 'ta';
  }

  function allVoices() {
    if (!('speechSynthesis' in window)) return [];
    return window.speechSynthesis.getVoices() || [];
  }

  function voicesFor(lang) {
    const prefix = lang === 'en' ? 'en' : 'ta';
    const list = allVoices().filter(function (v) { return v.lang && v.lang.toLowerCase().indexOf(prefix) === 0; });
    // prefer Indian voices, then natural/online voices
    return list.sort(function (a, b) {
      const score = function (v) {
        return (/-in$/i.test(v.lang) ? 2 : 0) + (/natural|online|google/i.test(v.name) ? 1 : 0);
      };
      return score(b) - score(a);
    });
  }

  function pickVoice(lang) {
    const chosen = voiceSelect.value;
    const list = voicesFor(lang);
    if (chosen && chosen !== 'auto') {
      const match = list.find(function (v) { return v.name === chosen; });
      if (match) return match;
    }
    return list[0] || null;
  }

  function refreshVoices() {
    const lang = activeLang();
    const list = voicesFor(lang);
    const previous = voiceSelect.value;
    voiceSelect.textContent = '';
    const auto = el('option', null, list.length ? 'Auto (best ' + (lang === 'ta' ? 'Tamil' : 'English') + ' voice)' : 'No ' + (lang === 'ta' ? 'Tamil' : 'English') + ' voice found');
    auto.value = 'auto';
    voiceSelect.appendChild(auto);
    list.forEach(function (v) {
      const opt = el('option', null, v.name + ' (' + v.lang + ')');
      opt.value = v.name;
      voiceSelect.appendChild(opt);
    });
    if (list.some(function (v) { return v.name === previous; })) voiceSelect.value = previous;

    const tamil = voicesFor('ta');
    if (!('speechSynthesis' in window)) {
      setVoiceStatus('This browser cannot speak. Replies are shown as text.', true);
    } else if (lang === 'ta' && !tamil.length) {
      setVoiceStatus('No Tamil voice in this browser, so replies are spoken in English. Open this page in Microsoft Edge (it has Tamil voices: Pallavi, Valluvar), or Chrome on Android. On a Mac, add the Tamil voice "Vani" in System Settings → Accessibility → Spoken Content.', true);
    } else if (lang === 'ta') {
      setVoiceStatus('Tamil voice ready: ' + (pickVoice('ta') || tamil[0]).name, false);
    } else {
      setVoiceStatus('English voice ready: ' + ((pickVoice('en') || {}).name || 'browser default'), false);
    }
  }

  function setVoiceStatus(text, warn) {
    voiceStatus.textContent = text;
    voiceStatus.classList.toggle('warn', !!warn);
  }

  // Speak one or more [text, lang] parts in order.
  function speakParts(parts) {
    if (!('speechSynthesis' in window)) return;
    window.speechSynthesis.cancel();
    parts.forEach(function (part) {
      const text = part[0];
      const lang = part[1];
      if (!text) return;
      const voice = pickVoice(lang);
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.lang = voice ? voice.lang : (lang === 'ta' ? 'ta-IN' : 'en-IN');
      if (voice) utterance.voice = voice;
      utterance.rate = lang === 'ta' ? 0.9 : 0.95;
      window.speechSynthesis.speak(utterance);
    });
  }

  function speak(ta, en) {
    const lang = activeLang();
    if (lang === 'ta' && voicesFor('ta').length) return speakParts([[ta, 'ta']]);
    if (lang === 'ta' && !warnedNoVoice) {
      warnedNoVoice = true;
      addBubble('system', 'No Tamil voice in this browser, so replies are spoken in English. Use Microsoft Edge for the Tamil voice.', '');
    }
    speakParts([[en, 'en']]);
  }

  function addReply(reply) {
    // the chosen language is shown first, the other as a small translation
    if (activeLang() === 'en') return addBubble('assistant', reply.en, reply.ta);
    return addBubble('assistant', reply.ta, reply.en);
  }

  // ---------- language choice at the start of the call ----------

  const LANG_PROMPT = {
    ta: 'வணக்கம்! தமிழில் பேச, "தமிழ்" என்று சொல்லுங்கள் அல்லது 1 அழுத்துங்கள்.',
    en: 'Hello! For English, say "English" or press 2.',
  };
  const TAMIL_WORDS = ['tamil', 'thamizh', 'tamizh', 'thamil', 'தமிழ்', 'ஒன்று', 'ஒன்னு', 'onnu', 'one'];
  const ENGLISH_WORDS = ['english', 'inglish', 'ingilish', 'angilam', 'ஆங்கிலம்', 'இங்கிலீஷ்', 'இங்கிலிஷ்', 'இங்கிலீசு', 'rendu', 'இரண்டு', 'ரெண்டு', 'two'];

  function detectLang(text) {
    const t = String(text || '').toLowerCase().trim();
    if (t === '1') return 'ta';
    if (t === '2') return 'en';
    const has = function (words) {
      return words.some(function (w) {
        if (/[஀-௿]/.test(w)) return t.indexOf(w) !== -1;
        return new RegExp('(^|[^a-z])' + w + '([^a-z]|$)').test(t);
      });
    };
    if (has(ENGLISH_WORDS)) return 'en';
    if (has(TAMIL_WORDS)) return 'ta';
    return null;
  }

  function askLanguage() {
    choosingLang = true;
    const bubble = addBubble('assistant', LANG_PROMPT.ta, LANG_PROMPT.en);
    const row = el('div', 'lang-choice');
    [['ta', 'தமிழ் · Tamil'], ['en', 'English']].forEach(function (option) {
      const b = el('button', null, option[1]);
      b.type = 'button';
      b.addEventListener('click', function () { if (choosingLang) chooseLanguage(option[0], true); });
      row.appendChild(b);
    });
    bubble.appendChild(row);
    const parts = [];
    if (voicesFor('ta').length) parts.push([LANG_PROMPT.ta, 'ta']);
    parts.push([LANG_PROMPT.en, 'en']);
    speakParts(parts);
  }

  function chooseLanguage(lang, greet) {
    choosingLang = false;
    callLang = lang;
    refreshVoices();
    addBubble('system', lang === 'ta' ? 'Language: தமிழ் (Tamil)' : 'Language: English', '');
    const greeting = session.start();
    if (greet) render(greeting, 'greeting', true);
  }

  // ---------- server plumbing ----------

  function postEvent(event, source, extra) {
    if (!event) return;
    const body = Object.assign({ callId: callId, event: event, source: source || 'text' }, extra || {});
    fetch('/api/events', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }).catch(function () { /* metrics are best-effort */ });
  }

  function refreshStats() {
    fetch('/api/stats')
      .then(function (res) { return res.json(); })
      .then(function (s) {
        const pct = function (v) { return v == null ? '—' : v + '%'; };
        const rows = [
          ['Calls', s.calls],
          ['Completed', s.completedCalls],
          ['First-try understanding', pct(s.firstTryRate)],
          ['Keypad calls', pct(s.keypadCallRate)],
          ['Deals checked', s.dealsChecked],
        ];
        statsBox.textContent = '';
        rows.forEach(function (row) {
          const line = el('div', 'stat-row');
          line.appendChild(el('span', null, row[0]));
          line.appendChild(el('strong', null, String(row[1])));
          statsBox.appendChild(line);
        });
      })
      .catch(function () { /* the server may be restarting */ });
  }

  // ---------- dialogue ----------

  async function startCall() {
    if (session) return;
    try {
      const res = await fetch('/api/calls', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{}',
      });
      const data = await res.json();
      callId = data.callId || null;
    } catch (err) {
      callId = 'local-' + Date.now();
    }
    session = E.createCall();
    failures = 0;
    callLang = null;
    if (langSelect.value === 'ask') askLanguage();
    else chooseLanguage(langSelect.value, true);
    callBtn.textContent = 'On call';
    callBtn.classList.add('live');
  }

  function render(result, source, firstTry) {
    addReply(result.reply);
    speak(result.reply.ta, result.reply.en);
    keypad.hidden = !result.keypad;
    postEvent(result.event, source, {
      firstTry: !!firstTry,
      deal: result.deal ? result.deal.verdict : null,
    });
    if (result.done) endCall();
    refreshStats();
  }

  function endCall() {
    if (session) postEvent('end', 'text');
    session = null;
    callId = null;
    failures = 0;
    callLang = null;
    choosingLang = false;
    refreshVoices();
    callBtn.textContent = 'Call Vilai Sollu';
    callBtn.classList.remove('live');
    keypad.hidden = true;
    if (recognition && listening) {
      try { recognition.stop(); } catch (err) { /* already stopped */ }
    }
    if (noiseNode) {
      try { noiseNode.stop(); } catch (err) { /* already stopped */ }
      noiseNode = null;
      noiseToggle.checked = false;
    }
  }

  async function send(text, source, confidence) {
    const clean = String(text == null ? '' : text).trim();
    if (!clean) return;
    if (!session) await startCall();
    if (!session) return;

    addBubble('farmer', clean, source === 'speech' ? 'voice' : '');
    if (choosingLang) {
      const lang = detectLang(clean);
      if (lang) { chooseLanguage(lang, true); return; }
      // not a language answer (e.g. a test phrase): continue in Tamil and handle it
      chooseLanguage('ta', false);
    }
    const result = session.handle(clean, { confidence: confidence, source: source });
    const firstTry = result.event === 'understood' && failures === 0;
    if (result.event === 'not-heard' || result.event === 'not-understood') failures += 1;
    else if (result.event === 'understood') failures = 0;
    render(result, source, firstTry);
  }

  // ---------- voice input ----------

  const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;

  function computeConfidence(raw) {
    const cap = Number(confCap.value) / 100;
    const penalty = noiseToggle.checked ? 0.35 : 0;
    const base = raw == null || isNaN(raw) ? 1 : raw;
    return Math.min(cap, Math.max(0, base - penalty));
  }

  if (SpeechRecognition) {
    recognition = new SpeechRecognition();
    recognition.lang = 'ta-IN';
    recognition.interimResults = true;
    recognition.continuous = false;
    recognition.maxAlternatives = 1;

    recognition.onstart = function () {
      listening = true;
      micBtn.classList.add('listening');
      // released before the mic was ready: stop straight away
      if (!wantListening) { try { recognition.stop(); } catch (err) { /* already stopping */ } }
    };

    recognition.onend = function () {
      listening = false;
      micBtn.classList.remove('listening');
      if (interimEl) { interimEl.remove(); interimEl = null; }
    };

    recognition.onerror = function (event) {
      listening = false;
      micBtn.classList.remove('listening');
      if (event.error === 'not-allowed' || event.error === 'service-not-allowed') {
        addBubble('system', 'Microphone blocked. Use the text box or the phrase chips.', '');
      } else if (event.error === 'no-speech') {
        addBubble('system', 'No speech heard. Hold the mic and speak again.', '');
      }
    };

    recognition.onresult = function (event) {
      const result = event.results[event.results.length - 1];
      const alternative = result[0];
      if (!alternative) return;
      if (!result.isFinal) {
        if (!interimEl) interimEl = addBubble('farmer interim', alternative.transcript, '');
        else interimEl.querySelector('.primary').textContent = alternative.transcript;
        return;
      }
      if (interimEl) { interimEl.remove(); interimEl = null; }
      send(alternative.transcript, 'speech', computeConfidence(alternative.confidence));
    };
  } else {
    micBtn.disabled = true;
    micBtn.title = 'Voice input needs Chrome or Edge';
  }

  function startMic(event) {
    if (event) event.preventDefault();
    if (!recognition || listening || wantListening) return;
    wantListening = true;
    // farmer starts talking: stop the assistant (barge-in)
    if ('speechSynthesis' in window) window.speechSynthesis.cancel();
    const begin = function () {
      if (!wantListening) return;
      // listen in the call's language; Tamil recognition also understands Tanglish
      recognition.lang = choosingLang || activeLang() === 'ta' ? 'ta-IN' : 'en-IN';
      try { recognition.start(); } catch (err) { /* already starting */ }
    };
    if (!session) startCall().then(begin);
    else begin();
  }

  function stopMic() {
    wantListening = false;
    if (recognition && listening) {
      try { recognition.stop(); } catch (err) { /* already stopping */ }
    }
  }

  // ---------- controls ----------

  callBtn.addEventListener('click', function () {
    if (session) return;
    startCall();
  });

  micBtn.addEventListener('pointerdown', startMic);
  micBtn.addEventListener('pointerup', stopMic);
  micBtn.addEventListener('pointerleave', stopMic);
  micBtn.addEventListener('pointercancel', stopMic);

  // Hold the Space bar to talk, wherever the focus is (except while typing in a box).
  function isTypingField(target) {
    if (!target) return false;
    const tag = target.tagName;
    if (tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable) return true;
    return tag === 'INPUT' && !['checkbox', 'radio', 'range', 'button', 'submit'].includes(target.type);
  }
  document.addEventListener('keydown', function (event) {
    if (event.code !== 'Space' || isTypingField(event.target)) return;
    event.preventDefault();             // stop Space from "clicking" a focused button or scrolling
    if (!event.repeat) startMic(event);
  });
  document.addEventListener('keyup', function (event) {
    if (event.code !== 'Space' || isTypingField(event.target)) return;
    event.preventDefault();
    stopMic();
  });
  window.addEventListener('blur', stopMic);

  PHRASES.forEach(function (phrase) {
    const button = el('button', null, phrase);
    button.type = 'button';
    button.addEventListener('click', function () { send(phrase, 'text', computeConfidence(0.9)); });
    chips.appendChild(button);
  });

  keypad.addEventListener('click', function (event) {
    const button = event.target.closest('button[data-key]');
    if (!button) return;
    send(button.getAttribute('data-key'), 'text', 1);
  });

  typeForm.addEventListener('submit', function (event) {
    event.preventDefault();
    const text = typeInput.value;
    typeInput.value = '';
    // typed test input goes through the same noise / confidence settings as the mic
    send(text, 'text', computeConfidence(0.9));
  });

  confCap.addEventListener('input', function () {
    capLabel.textContent = confCap.value + '%';
  });

  noiseToggle.addEventListener('change', function () {
    if (!noiseToggle.checked) {
      if (noiseNode) {
        try { noiseNode.stop(); } catch (err) { /* already stopped */ }
        noiseNode = null;
      }
      return;
    }
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    if (!audioCtx) audioCtx = new Ctx();
    const size = audioCtx.sampleRate * 2;
    const buffer = audioCtx.createBuffer(1, size, audioCtx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < size; i += 1) data[i] = (Math.random() * 2 - 1) * 0.06;
    noiseNode = audioCtx.createBufferSource();
    noiseNode.buffer = buffer;
    noiseNode.loop = true;
    noiseNode.connect(audioCtx.destination);
    noiseNode.start();
  });

  endBtn.addEventListener('click', function () {
    addBubble('system', 'Call ended.', '');
    endCall();
  });

  langSelect.addEventListener('change', function () {
    if (session && !choosingLang && langSelect.value !== 'ask') callLang = langSelect.value;
    warnedNoVoice = false;
    refreshVoices();
  });
  voiceSelect.addEventListener('change', refreshVoices);
  testVoiceBtn.addEventListener('click', function () {
    const lang = activeLang();
    if (lang === 'ta' && voicesFor('ta').length) speakParts([['வணக்கம்! இன்று தக்காளி விலை கிலோ 15 ரூபாய்.', 'ta']]);
    else speakParts([['Hello! Today tomato is 15 rupees a kilo.', 'en']]);
  });

  if ('speechSynthesis' in window) {
    refreshVoices();
    window.speechSynthesis.onvoiceschanged = refreshVoices;
    setTimeout(refreshVoices, 800);   // some browsers load voices late
  } else {
    refreshVoices();
  }

  capLabel.textContent = confCap.value + '%';
  refreshStats();
})();
