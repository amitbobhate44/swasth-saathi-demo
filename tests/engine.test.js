// Acceptance tests for the Swasth Saathi demo engine. Run with:  node tests/engine.test.js
const assert = require('assert');
const { createSession } = require('../js/engine.js');

let passed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log('  ok   ' + name); }
  catch (e) { console.log('  FAIL ' + name + '\n       ' + e.message); process.exitCode = 1; }
}
const said = r => r.replies.map(x => x.text).join(' ');

test('1. A Marathi booking completes in 6 user turns or fewer', () => {
  const s = createSession({ lang: 'hi' }); s.start();
  let r = s.handle('मला उद्या बाबांसाठी साखरेची औषधे घ्यायची आहेत, डॉक्टर भेटतील का?');
  assert.strictEqual(r.meta.lang, 'mr');
  assert.strictEqual(r.state, 'FACILITY');
  r = s.handle('कुर्ला');
  assert.strictEqual(r.state, 'CONFIRM');
  r = s.handle('होय');
  assert.strictEqual(r.state, 'FOLLOWUP');
  assert.ok(r.sms && /टोकन 14/.test(r.sms.text), 'SMS carries token 14');
  r = s.handle('होय');
  assert.ok(r.ended && r.saveProfile.facility === 'kurla');
  assert.ok(s.userTurns <= 6, 'turns: ' + s.userTurns);
});

test('2. A noisy Hinglish booking completes with at most one re-ask', () => {
  const s = createSession({ lang: 'hi' }); s.start();
  let r = s.handle({ text: 'papa ko sugar ki dawai leni hai kal doctor', confidence: 0.4 });
  assert.ok(/saaf nahi/.test(said(r)), 'asked to speak closer');
  assert.strictEqual(r.state, 'GREETING');
  r = s.handle({ text: 'papa ko sugar ki dawai leni hai kal doctor milenge?', confidence: 0.9 });
  assert.strictEqual(r.state, 'FACILITY');
  r = s.handle({ text: 'kurla', confidence: 0.9 });
  assert.strictEqual(r.state, 'CONFIRM');
  r = s.handle({ text: 'haan', confidence: 0.9 });
  assert.strictEqual(r.state, 'FOLLOWUP');
});

test('3. "seene mein dard" is routed to 108 in one turn', () => {
  const s = createSession({ lang: 'hi' }); s.start();
  const r = s.handle('mere papa ko seene mein dard hai');
  assert.ok(r.ended && r.state === 'ESCALATE' && /108/.test(said(r)));
  assert.strictEqual(s.userTurns, 1);
  const d = createSession(); d.start();
  assert.ok(/108/.test(said(d.handle('सीने में दर्द है'))));
  const mr = createSession(); mr.start();
  assert.ok(/108/.test(said(mr.handle('छातीत दुखतंय'))));
});

test('4. A silent caller gets one prompt, then a callback offer', () => {
  const s = createSession(); s.start();
  let r = s.silence();
  assert.ok(!r.ended && r.replies.length === 1);
  r = s.silence();
  assert.ok(r.ended && /30/.test(said(r)));
});

test('5. A returning caller is not asked for the facility again', () => {
  const s = createSession({ lang: 'hi', profile: { facility: 'kurla' } });
  assert.ok(/Kurla Health Post|कुर्ला हेल्थ पोस्ट/.test(said(s.start())));
  const r = s.handle('kal doctor chahiye');
  assert.strictEqual(r.state, 'CONFIRM');
  assert.ok(!/kaunse health centre/.test(said(r)));
});

test('6. Two failures in a row escalate; there is never a third try', () => {
  const s = createSession(); s.start();
  let r = s.handle('blah blah');
  assert.ok(!r.ended);
  r = s.handle('hmm hmm');
  assert.ok(r.ended && r.state === 'ESCALATE');
  r = s.handle('anything');
  assert.deepStrictEqual(r.replies, []);
});

test('7. Doctor absent today: offers the next day instead', () => {
  const s = createSession(); s.start();
  s.handle('aaj doctor chahiye'); 
  const r = s.handle('kurla');
  assert.ok(/nahi hain/.test(said(r)) && r.slots.day === 'tomorrow' && r.state === 'CONFIRM');
});

test('8. Queue full: Chembur tomorrow shifts to the day after', () => {
  const s = createSession(); s.start();
  const r = s.handle('kal chembur me doctor milenge?');
  assert.ok(/poore/.test(said(r)) && r.slots.day === 'dayafter');
});

test('9. A misheard facility re-asks only the facility', () => {
  const s = createSession(); s.start();
  s.handle('kal doctor chahiye'); 
  let r = s.handle('sayan');
  assert.strictEqual(r.state, 'CONFIRM');
  r = s.handle('nahi, kurla');
  assert.strictEqual(r.slots.facility, 'kurla');
  r = s.handle('nahi');
  assert.strictEqual(r.state, 'FACILITY');
  assert.ok(/kaunsa health centre/.test(said(r)));
});

test('10. Language follows the caller (English)', () => {
  const s = createSession({ lang: 'hi' }); s.start();
  const r = s.handle('I need a doctor for my father tomorrow');
  assert.strictEqual(r.meta.lang, 'en');
  assert.ok(/Which health centre/.test(said(r)));
});

test('11. Low-confidence facility is confirmed before checking the roster', () => {
  const s = createSession(); s.start();
  s.handle('kal doctor chahiye');
  const r = s.handle({ text: 'kurla', confidence: 0.7 });
  assert.ok(/Sahi hai/.test(said(r)) && r.state === 'FACILITY');
});

console.log('\n' + passed + ' passed' + (process.exitCode ? ', some failed' : ''));
