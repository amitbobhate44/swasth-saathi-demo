/* Swasth Saathi demo: browser UI, speech in and out. The conversation logic lives in engine.js. */
(function () {
  'use strict';
  const $ = id => document.getElementById(id);
  const el = {
    dot: $('dot'), status: $('status'), lang: $('lang'), speakToggle: $('speakToggle'),
    transcript: $('transcript'), chips: $('chips'), startBtn: $('startBtn'), micBtn: $('micBtn'), micLabel: $('micLabel'),
    typed: $('typed'), sendBtn: $('sendBtn'), support: $('support'), sms: $('sms'), smsText: $('smsText'), smsRef: $('smsRef'),
    states: $('states'), log: $('log'), noiseBtn: $('noiseBtn'), silenceBtn: $('silenceBtn'), forgetBtn: $('forgetBtn')
  };
  const slotEls = { patient: $('s-patient'), reason: $('s-reason'), facility: $('s-facility'), day: $('s-day'), doctor: $('s-doctor'), token: $('s-token') };
  const PROFILE_KEY = 'saathi.profile';
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  const TTS = 'speechSynthesis' in window ? window.speechSynthesis : null;

  let session = null, rec = null, listening = false, speaking = false, noiseNext = false;
  let silenceTimer = null, visited = new Set();

  const getProfile = () => { try { return JSON.parse(localStorage.getItem(PROFILE_KEY)); } catch (e) { return null; } };
  const setProfile = p => { try { localStorage.setItem(PROFILE_KEY, JSON.stringify(p)); } catch (e) {} };
  const clearProfile = () => { try { localStorage.removeItem(PROFILE_KEY); } catch (e) {} };

  /* ---------- small view helpers ---------- */
  function setStatus(text, kind) { el.status.textContent = text; el.dot.className = 'dot' + (kind ? ' ' + kind : ''); }
  function addMsg(kind, text, small) {
    const empty = el.transcript.querySelector('.empty'); if (empty) empty.remove();
    const d = document.createElement('div'); d.className = 'msg ' + kind;
    d.appendChild(document.createTextNode(text));
    if (small) { const s = document.createElement('small'); s.textContent = small; d.appendChild(s); }
    el.transcript.appendChild(d); el.transcript.scrollTop = el.transcript.scrollHeight;
    return d;
  }
  function renderStates(active) {
    el.states.innerHTML = '';
    session.stateNames.forEach(n => {
      const li = document.createElement('li'); li.textContent = n;
      if (n === active) { li.className = 'now' + (n === 'ESCALATE' ? ' esc' : ''); }
      else if (visited.has(n)) li.className = 'seen';
      el.states.appendChild(li);
    });
  }
  function setSlot(key, text) { const n = slotEls[key]; n.textContent = text || 'not yet'; n.className = text ? '' : 'empty-v'; }
  function renderSlots(s) {
    const dayWord = { today: 'Today', tomorrow: 'Tomorrow', dayafter: 'Day after tomorrow' };
    setSlot('patient', s.patient ? ({ father: 'Father', mother: 'Mother', child: 'Child' })[s.patient] : '');
    setSlot('reason', s.reason ? session.reasonLabel(s.reason) : '');
    setSlot('facility', s.facility ? session.facilityName(s.facility) : '');
    setSlot('day', s.day ? dayWord[s.day] : '');
    setSlot('doctor', s.doctor ? ({ patil: 'Dr. Patil', shaikh: 'Dr. Shaikh', rao: 'Dr. Rao' })[s.doctor] + ', ' + ({ t10: '10:00 AM', t1130: '11:30 AM', t930: '9:30 AM' })[s.time] : '');
    setSlot('token', s.token ? String(s.token) : '');
  }
  function addLog(lines, trace) {
    el.log.querySelectorAll('.new').forEach(n => n.classList.remove('new'));
    trace.concat(lines).reverse().forEach(t => { const li = document.createElement('li'); li.className = 'new'; li.textContent = t; el.log.insertBefore(li, el.log.firstChild); });
    while (el.log.children.length > 40) el.log.removeChild(el.log.lastChild);
  }
  function renderChips(chips) {
    el.chips.innerHTML = '';
    chips.forEach(c => {
      const b = document.createElement('button'); b.type = 'button'; b.textContent = c.label;
      b.addEventListener('click', () => { stopListening(); stopSpeaking(); userSays(c.send, 1, c.label); });
      el.chips.appendChild(b);
    });
  }

  /* ---------- speech out ---------- */
  function pickVoice(tag) {
    if (!TTS) return null;
    const voices = TTS.getVoices(), base = tag.slice(0, 2);
    return voices.find(v => v.lang === tag) || voices.find(v => v.lang.replace('_', '-').startsWith(base)) || voices.find(v => v.lang.startsWith('en-IN')) || null;
  }
  function stopSpeaking() { if (TTS) TTS.cancel(); speaking = false; }
  function speakAll(replies, done) {
    if (!TTS || !el.speakToggle.checked || !replies.length) { setTimeout(done, 350); return; }
    speaking = true; setStatus('Swasth Saathi is speaking', 'live');
    let i = 0;
    const next = () => {
      if (!speaking) return;
      if (i >= replies.length) { speaking = false; done(); return; }
      const r = replies[i++]; const u = new SpeechSynthesisUtterance(r.speak);
      u.lang = r.lang; const v = pickVoice(r.lang); if (v) u.voice = v; u.rate = 0.9;
      u.onend = next; u.onerror = next; TTS.speak(u);
    };
    next();
  }

  /* ---------- speech in ---------- */
  function clearSilence() { clearTimeout(silenceTimer); silenceTimer = null; }
  function stopListening() {
    clearSilence(); listening = false; el.micBtn.setAttribute('aria-pressed', 'false'); el.micLabel.textContent = 'Tap to speak';
    if (rec) { try { rec.abort(); } catch (e) {} rec = null; }
  }
  function startListening() {
    if (!SR || !session || session.ended || listening || speaking) return;
    rec = new SR(); rec.lang = el.lang.value; rec.interimResults = false; rec.maxAlternatives = 1; rec.continuous = false;
    rec.onresult = ev => {
      const r = ev.results[ev.results.length - 1][0]; const text = r.transcript.trim();
      stopListening(); if (text) userSays(text, r.confidence || 0.9);
    };
    rec.onerror = ev => {
      if (ev.error === 'not-allowed' || ev.error === 'service-not-allowed') {
        stopListening(); addMsg('system', 'Microphone is blocked. Allow it in the address bar, or type or tap instead.');
      }
    };
    rec.onend = () => { if (listening && rec) { listening = false; el.micBtn.setAttribute('aria-pressed', 'false'); el.micLabel.textContent = 'Tap to speak'; } };
    try { rec.start(); } catch (e) { return; }
    listening = true; el.micBtn.setAttribute('aria-pressed', 'true'); el.micLabel.textContent = 'Listening, tap to stop';
    setStatus('Listening', 'hear');
    clearSilence(); silenceTimer = setTimeout(onSilence, 7000);
  }
  function onSilence() {
    stopListening(); if (!session || session.ended) return;
    addMsg('system', 'No speech heard for a few seconds.');
    present(session.silence());
  }

  /* ---------- turn handling ---------- */
  function userSays(text, confidence, label) {
    if (!session || session.ended) return;
    const conf = noiseNext ? 0.4 : confidence;
    addMsg('you', label || text, noiseNext ? 'simulated noisy line, confidence 0.40' : (confidence < 1 ? 'confidence ' + confidence.toFixed(2) : ''));
    if (noiseNext) { noiseNext = false; el.noiseBtn.classList.remove('armed'); }
    present(session.handle({ text, confidence: conf }));
  }
  function present(res) {
    res.replies.forEach(r => addMsg(res.state === 'ESCALATE' && /108/.test(r.text) ? 'bot alert' : 'bot', r.text));
    if (res.state) { visited.add(res.state); }
    res.trace.forEach(t => { const parts = t.split(' \u2192 '); parts.forEach(p => visited.add(p === 'CONFIRM_FAC' ? 'FACILITY' : p)); });
    renderStates(res.state); renderSlots(res.slots); renderChips(res.chips); addLog(res.events, res.trace);
    if (res.sms) { el.sms.hidden = false; el.smsText.textContent = res.sms.text; el.smsRef.textContent = 'Reference ' + res.sms.ref + '. A WhatsApp voice note with the same details is queued, and a reminder call is set for 7 PM the day before.'; }
    if (res.saveProfile) { setProfile(res.saveProfile); el.forgetBtn.hidden = false; }
    if (res.ended) { endCall(res); return; }
    setStatus('On the call', 'live');
    speakAll(res.replies, () => { if (session && !session.ended) { setStatus('Your turn', 'live'); if (SR) startListening(); } });
  }
  function endCall(res) {
    stopListening();
    const urgent = res.state === 'ESCALATE' && res.replies.some(r => /108/.test(r.text));
    speakAll(res.replies, () => setStatus(urgent ? 'Call ended: emergency advice given' : 'Call ended', urgent ? 'alert' : ''));
    setStatus(urgent ? 'Call ended: emergency advice given' : 'Call ended', urgent ? 'alert' : '');
    el.micBtn.hidden = true; el.typed.disabled = true; el.sendBtn.disabled = true; el.startBtn.hidden = false; el.startBtn.textContent = 'Start a new call';
    el.silenceBtn.disabled = true;
  }

  function startCall() {
    stopListening(); stopSpeaking();
    visited = new Set(); noiseNext = false; el.noiseBtn.classList.remove('armed');
    el.transcript.innerHTML = ''; el.sms.hidden = true; el.log.innerHTML = '';
    const profile = getProfile();
    session = window.SaathiEngine.createSession({ lang: el.lang.value.slice(0, 2), script: 'dev', profile });
    el.startBtn.hidden = true; el.micBtn.hidden = !SR; el.typed.disabled = false; el.sendBtn.disabled = false; el.silenceBtn.disabled = false;
    el.forgetBtn.hidden = !profile;
    addMsg('system', profile ? 'Returning caller: the saved centre will be used.' : 'Call connected.');
    present(session.start()); el.typed.focus();
  }
  function ensureCall(then) { if (!session || session.ended) startCall(); setTimeout(then, 0); }

  /* ---------- wiring ---------- */
  el.startBtn.addEventListener('click', startCall);
  el.micBtn.addEventListener('click', () => { if (listening) stopListening(); else { stopSpeaking(); speaking = false; startListening(); } });
  function sendTyped() {
    const v = el.typed.value.trim(); if (!v) return;
    el.typed.value = ''; stopListening(); stopSpeaking(); userSays(v, 1);
  }
  el.sendBtn.addEventListener('click', sendTyped);
  el.typed.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); sendTyped(); } });
  document.querySelectorAll('[data-say]').forEach(b => b.addEventListener('click', () => {
    ensureCall(() => { stopListening(); stopSpeaking(); userSays(b.getAttribute('data-say'), 1); });
  }));
  el.noiseBtn.addEventListener('click', () => { ensureCall(() => { noiseNext = !noiseNext; el.noiseBtn.classList.toggle('armed', noiseNext); if (noiseNext) addMsg('system', 'Your next message will arrive as a noisy line. Send or say anything.'); }); });
  el.silenceBtn.addEventListener('click', () => { ensureCall(() => { stopListening(); stopSpeaking(); addMsg('system', 'You stay silent.'); present(session.silence()); }); });
  el.forgetBtn.addEventListener('click', () => { clearProfile(); el.forgetBtn.hidden = true; addMsg('system', 'Saved centre removed from this browser.'); });
  el.lang.addEventListener('change', () => { if (listening) { stopListening(); startListening(); } });
  if (TTS) TTS.onvoiceschanged = () => {};

  if (!SR) {
    el.support.hidden = false;
    el.support.textContent = 'Voice input needs Chrome or Edge. In this browser you can still type, tap the quick replies, and hear the spoken replies.';
  }
  if (getProfile()) el.forgetBtn.hidden = false;
  window.addEventListener('pagehide', () => { stopSpeaking(); stopListening(); });
})();
