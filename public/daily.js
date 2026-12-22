// Everyday use: a two-way spoken conversation, and pasted or typed text.
import { serverMic } from './speech.js';
const $ = i => document.getElementById(i), MIC = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><rect x="9" y="2.5" width="6" height="12" rx="3"/><path d="M5 11.5a7 7 0 0 0 14 0M12 18.5v3"/></svg><span></span>';

export function daily({ t, LANGS, store, lang }) {
  const pick = (id, key, def) => { const v = store.get(key); $(id).value = v !== null && (LANGS[v] || v === '') ? v : def; $(id).addEventListener('change', () => store.set(key, $(id).value)); };
  let names; const nm = l => { try { const n = names?.of(l); return n && n !== l ? n : LANGS[l][0]; } catch { return LANGS[l][0]; } };
  function paintNames() { try { names = new Intl.DisplayNames([document.documentElement.lang], { type: 'language' }); } catch {} for (const i of ['ta', 'tb', 'xa', 'xb', 'src']) for (const o of $(i).options) if (o.value) o.text = nm(o.value); }
  const other = lang() === 'de' ? 'en' : 'de';
  $('xa').add(new Option('', ''), 0);
  pick('ta', 'ta', lang()); pick('tb', 'tb', other); pick('xa', 'xa', ''); pick('xb', 'xb', lang());
  $('tauto').checked = store.get('tauto') === '1'; $('tauto').onchange = () => { store.set('tauto', $('tauto').checked ? '1' : '0'); unlock(); };
  for (const b of ['mA', 'mB', 'mC']) $(b).innerHTML = MIC;
  let mic = null, side = null, starting = false, turn = 0, wrong = { t: '', x: '' }, shown = 'talk';
  const warn = (where, k) => { wrong[where] = k || ''; $(where + 'err').textContent = k ? t(k) : ''; };
  const why = e => ({ quota: 'quotaT', often: 'often', big: 'big' })[e] || 'fail';

  // ---------- reading aloud ----------
  const synth = self.speechSynthesis; let ready = false;
  function unlock() { if (synth && !ready) { ready = true; const u = new SpeechSynthesisUtterance(' '); u.volume = 0; synth.speak(u); } }   // iPhone wants the first one inside a tap
  function speak(text, l) { if (!synth) return; ready = true; synth.cancel(); const u = new SpeechSynthesisUtterance(text), v = synth.getVoices().find(v => v.lang.toLowerCase().startsWith(l)); u.lang = v?.lang || l; if (v) u.voice = v; synth.speak(u); }
  async function copy(s, b) { try { await navigator.clipboard.writeText(s); b.textContent = t('copied'); setTimeout(() => b.textContent = t('copyB'), 1400); } catch {} }
  async function post(url, body) { const r = await fetch(url, { method: 'POST', body, headers: typeof body === 'string' ? { 'content-type': 'application/json' } : { 'content-type': 'audio/wav' } }); return r.json().catch(() => ({ error: 'fail' })); }

  // ---------- conversation ----------
  function paintMics() {
    [['mA', 'a', nm($('ta').value)], ['mB', 'auto', t('both')], ['mC', 'b', nm($('tb').value)]].forEach(([id, s, name]) => { const on = side === s; $(id).classList.toggle('on', on); $(id).setAttribute('aria-pressed', on); $(id).lastElementChild.textContent = on ? t('stopB') : name; });
    $('tlevel').hidden = !side; $('tclear').hidden = !$('chat').querySelector('.say'); empty();
  }
  function empty() { let e = $('chat').querySelector('.empty'); if ($('chat').querySelector('.say')) { e?.remove(); return; } if (!e) { e = document.createElement('p'); e.className = 'empty'; $('chat').append(e); } e.textContent = t(side ? 'hearing' : 'talkE'); }
  function stop() { turn++; const m = mic; mic = null; side = null; starting = false; m?.stop(); paintMics(); }
  async function start(s) {
    if (starting) return; if (side === s) return stop(); if (side) stop();
    if ($('ta').value === $('tb').value) return warn('t', 'same');
    warn('t'); unlock(); starting = true; side = s; const mine = ++turn, a = $('ta').value, b = $('tb').value; paintMics();
    try {
      const m = await serverMic({ min: 1.2, quiet: .75, muted: () => !!synth?.speaking && ready && $('tauto').checked, onClip: w => said(w, a, b, s),
        onLevel: v => $('tlevel').firstChild.style.width = Math.min(100, v * 700) + '%', onEnd: w => { if (w && mine === turn) { mic = null; side = null; paintMics(); warn('t', 'micStop'); } } });
      if (mine !== turn) return m.stop(); mic = m;
    } catch (e) { if (mine === turn) { side = null; warn('t', e?.name === 'NotAllowedError' ? 'micNo' : 'nomic'); } }
    if (mine === turn) starting = false; paintMics();
  }
  async function said(wav, a, b, s) {
    const box = document.createElement('div'), p = document.createElement('p'), x = document.createElement('p'); box.className = 'say'; p.dir = x.dir = 'auto'; x.textContent = '…'; box.append(p, x); $('chat').append(box); paintMics(); down();
    let r; try { r = await post(`/api/talk?a=${a}&b=${b}&side=${s}`, wav); } catch { r = { error: 'nonet' }; }
    if (r.error && !r.text) { box.remove(); paintMics(); warn('t', r.error === 'nonet' ? 'nonet' : why(r.error)); if (r.error === 'quota') stop(); return; }
    if (!r.text) { box.remove(); return paintMics(); }
    warn('t'); p.textContent = r.text; if (!r.x) { x.textContent = t('fail'); return; }
    const to = r.from === a ? b : a; x.textContent = r.x; p.lang = r.from; x.lang = to;
    const c = document.createElement('button'), h = document.createElement('button'); c.dataset.t = 'copyB'; c.textContent = t('copyB'); c.onclick = () => copy(r.x, c); h.dataset.t = 'hear'; h.textContent = t('hear'); h.onclick = () => speak(r.x, to); h.hidden = !synth; box.append(h, c);
    down(); if ($('tauto').checked && box.isConnected) speak(r.x, to);
  }
  const down = () => { if (shown === 'talk') $('chat').lastElementChild?.scrollIntoView({ block: 'center' }); };
  $('mA').onclick = () => start('a'); $('mB').onclick = () => start('auto'); $('mC').onclick = () => start('b');
  $('tclear').onclick = () => { $('chat').replaceChildren(); paintMics(); };
  for (const i of ['ta', 'tb']) $(i).addEventListener('change', () => { if (side) stop(); warn('t'); paintMics(); });
  $('tswap').onclick = () => { const v = $('ta').value; $('ta').value = $('tb').value; $('tb').value = v; store.set('ta', $('ta').value); store.set('tb', v); if (side) stop(); paintMics(); };
  document.addEventListener('visibilitychange', () => { if (document.hidden && side) stop(); });

  // ---------- text ----------
  let run = 0, last = null;
  const count = () => { const n = $('xin').value.length; $('cnt').textContent = n ? n + ' / 5000' : ''; $('cnt').style.color = n > 5000 ? 'var(--red)' : ''; };
  async function go() {
    const text = $('xin').value.trim(), from = $('xa').value, to = $('xb').value; if (!text) return $('xin').focus();
    if (text.length > 5000) return warn('x', 'big'); if (from === to) return warn('x', 'same');
    const mine = ++run; warn('x'); $('xgo').disabled = true; $('xres').hidden = false; $('out').textContent = t('wait'); last = null; $('xcopy').disabled = $('xhear').disabled = true;
    let r; try { r = await post('/api/text', JSON.stringify({ text, from, to })); } catch { r = { error: 'nonet' }; }
    if (mine !== run) return; $('xgo').disabled = false;
    if (!r.x) { $('xres').hidden = true; return warn('x', r.error === 'nonet' ? 'nonet' : why(r.error)); }
    last = { x: r.x, text, to, from: from || r.from }; $('out').textContent = r.x; $('out').lang = to; $('xcopy').disabled = $('xhear').disabled = false; detected();
  }
  const detected = () => { $('xa').options[0].text = t('auto') + (last?.from && !$('xa').value ? ' · ' + nm(last.from) : ''); };
  const stale = () => { run++; last = null; $('xres').hidden = true; $('xgo').disabled = false; detected(); };
  $('xgo').onclick = go; $('xin').oninput = () => { count(); if (last && $('xin').value.trim() !== last.text) stale(); }; $('xin').onpaste = () => setTimeout(() => { count(); go(); });
  $('xa').addEventListener('change', stale); $('xb').addEventListener('change', () => { if (last) go(); });
  $('xclear').onclick = () => { run++; $('xin').value = ''; $('xres').hidden = true; $('xgo').disabled = false; last = null; warn('x'); count(); detected(); $('xin').focus(); };
  $('xswap').onclick = () => { const from = $('xa').value || last?.from || (lang() === $('xb').value ? other : lang()), to = $('xb').value, x = last?.x; $('xa').value = to; $('xb').value = from; store.set('xa', to); store.set('xb', from); if (x) { const was = last.text; $('xin').value = x; last = { x: was, text: x, from: to, to: from }; $('out').textContent = was; $('out').lang = from; count(); } detected(); };   // both texts are known: nothing to translate
  $('xcopy').onclick = e => last && copy(last.x, e.currentTarget); $('xhear').onclick = () => last && speak(last.x, last.to); $('xhear').hidden = !synth;

  function show(tab) {
    if (!['talk', 'text', 'lesson'].includes(tab)) tab = 'talk'; if (tab !== shown && side) stop(); shown = tab;
    document.querySelectorAll('[data-view]').forEach(e => e.hidden = !e.dataset.view.split(' ').includes(tab));
    document.querySelectorAll('[data-tab]').forEach(b => b.setAttribute('aria-pressed', b.dataset.tab === tab));
  }
  document.querySelectorAll('[data-tab]').forEach(b => b.onclick = () => { store.set('tab', b.dataset.tab); show(b.dataset.tab); scrollTo(0, 0); });
  return { show, stop: () => side && stop(), paint() { paintNames(); $('xin').placeholder = t('textP'); $('tswap').ariaLabel = $('xswap').ariaLabel = t('swap'); detected(); paintMics(); for (const w of ['t', 'x']) warn(w, wrong[w]); } };
}
