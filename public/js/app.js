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
  const englishOnly = $('englishOnly');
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

  function tamilVoice() {
    if (!('speechSynthesis' in window)) return null;
    const voices = window.speechSynthesis.getVoices() || [];
    return voices.find((v) => v.lang && v.lang.toLowerCase().indexOf('ta') === 0) || null;
  }

  function speak(ta, en) {
    if (!('speechSynthesis' in window)) return;
    const voice = tamilVoice();
    const useTamil = !!voice && !englishOnly.checked;
    const utterance = new SpeechSynthesisUtterance(useTamil ? ta : en);
    utterance.lang = useTamil ? 'ta-IN' : 'en-IN';
    if (useTamil) utterance.voice = voice;
    utterance.rate = 0.95;
    window.speechSynthesis.cancel();
    window.speechSynthesis.speak(utterance);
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
    render(session.start(), 'greeting', true);
    callBtn.textContent = 'On call';
    callBtn.classList.add('live');
  }

  function render(result, source, firstTry) {
    addBubble('assistant', result.reply.ta, result.reply.en);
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
    event.preventDefault();
    if (!recognition || listening) return;
    if (!session) startCall();
    try { recognition.start(); } catch (err) { /* already starting */ }
  }

  function stopMic() {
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

  document.addEventListener('keydown', function (event) {
    if (event.code === 'Space' && event.target === document.body) {
      if (!event.repeat) startMic(event);
    }
  });
  document.addEventListener('keyup', function (event) {
    if (event.code === 'Space' && event.target === document.body) stopMic();
  });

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

  if ('speechSynthesis' in window) {
    window.speechSynthesis.getVoices();
    window.speechSynthesis.onvoiceschanged = function () { /* voices loaded */ };
  }

  capLabel.textContent = confCap.value + '%';
  refreshStats();
})();
