import { LANGS } from './langs.js';
import { T } from './text.js';
import { daily } from './daily.js';
import { serverMic, browserMic, hasBrowser } from './speech.js';

const UI = ['ar', 'en', 'de', 'ru', 'es'], $ = i => document.getElementById(i), all = s => document.querySelectorAll(s);
const store = { get(k) { try { return localStorage.getItem(k); } catch { return null; } }, set(k, v) { try { localStorage.setItem(k, v); } catch {} } };
const wish = (navigator.languages || [navigator.language || 'ar']).map(l => l.slice(0, 2));
let ui = store.get('ui') || wish.find(l => UI.includes(l)) || 'ar', lang = store.get('lang') || wish.find(l => LANGS[l]) || 'ar';
if (!LANGS[lang]) lang = 'ar';
const t = k => T[k][UI.indexOf(ui)] || T[k][1];
const mineList = () => { try { return JSON.parse(store.get('mine')) || []; } catch { return []; } };
let extra = null;
let code = null, key = null, host = false, room = null, ws = null, tries = 0, timer, beat, lines = new Map(), els = new Map(), showOrig = false, zoom = +store.get('zoom') || 1;
let mic = null, micState = 'idle', outbox = [], clips = [], buf = '', bufT, lock = null, notice = null;

function paint() {
  document.documentElement.lang = ui; document.documentElement.dir = ui === 'ar' ? 'rtl' : 'ltr'; document.title = t('title');
  all('[data-t]').forEach(e => e.textContent = t(e.dataset.t)); all('[data-a]').forEach(e => e.ariaLabel = e.title = t(e.dataset.a)); $('type').placeholder = t('ph'); $('ui').value = ui; micPaint(); extra?.paint(); if (notice) msg(...notice); myList(); if (room) { head(); render(); }
}
for (const s of all('.langs')) for (const [k, v] of Object.entries(LANGS)) s.add(new Option(v[0], k));
UI.forEach(k => $('ui').add(new Option(LANGS[k][0], k)));
$('jlang').value = lang; $('src').value = store.get('src') || 'ar'; $('mode').value = hasBrowser() && store.get('mode') === 'browser' ? 'browser' : 'server'; $('modew').hidden = !hasBrowser();
$('inst').hidden = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const setZoom = z => { zoom = Math.min(2.2, Math.max(.7, z)); store.set('zoom', zoom); $('room').style.setProperty('--z', zoom); }; setZoom(zoom);

function msg(k, btn, fn) { notice = k ? [k, btn, fn] : null; const m = $('msg'), b = m.lastElementChild; m.hidden = !k; m.firstElementChild.textContent = k ? t(k) : ''; b.hidden = !btn; b.textContent = btn ? t(btn) : ''; b.onclick = fn || null; }
function ask(q, fn) { $('askT').textContent = t(q); $('askY').onclick = () => { $('dask').close(); fn(); }; $('dask').showModal(); }
function done(b) {                                      // shows a tick on icon buttons, "Copied" on worded ones
  if (b.dataset.t) { b.textContent = t('copied'); setTimeout(() => b.textContent = t(b.dataset.t), 1400); return; }
  const u = b.querySelector('use'); b.classList.add('ok'); u.setAttribute('href', '#i-ok'); setTimeout(() => { b.classList.remove('ok'); u.setAttribute('href', '#i-copy'); }, 1400);
}
async function clip(s, b) { try { await navigator.clipboard.writeText(s); done(b); } catch { $('lk').select(); } }
const link = () => location.origin + '/#' + code;
function parse(s) { s = s.replace(/[٠-٩]/g, d => d.charCodeAt(0) - 1632).replace(/[۰-۹]/g, d => d.charCodeAt(0) - 1776); const h = s.match(/#(\d{6})(?!\d)/); if (h) return h[1]; s = s.replace(/[\s-]/g, ''); return /^\d{6}$/.test(s) ? s : null; }

// ---------- connection ----------
function enter(c) {
  extra.stop(); extra.show('lesson');
  leave(true); code = c; key = mineList().find(m => m.code === c)?.key || null; $('jerr').textContent = '…'; connect();
}
function connect() {
  clearTimeout(timer); const c = code, s = ws = new WebSocket(location.origin.replace(/^http/, 'ws') + '/ws/' + c); let heard = Date.now();
  s.binaryType = 'arraybuffer';
  s.onopen = () => { tries = 0; if (notice?.[0] === 'off') msg(); send({ t: 'hi', lang, key }); };
  s.onmessage = e => { heard = Date.now(); if (s === ws && e.data !== 'pong') on(JSON.parse(e.data)); };
  s.onclose = e => {
    if (s !== ws) return; clearInterval(beat);
    if (e.code >= 4000) return;
    if (!room && tries >= 2) { $('jerr').textContent = t('nonet'); code = null; ws = null; return; }
    if (room) msg('off'); timer = setTimeout(connect, Math.min(8000, 500 * 2 ** tries++));
  };
  clearInterval(beat); beat = setInterval(() => { if (s.readyState !== 1) return; if (Date.now() - heard > 50000) s.close(); else s.send('ping'); }, 20000);
}
const up = () => ws?.readyState === 1, send = o => up() && ws.send(JSON.stringify(o));
function on(m) {
  if (m.t === 'none' || m.t === 'full') { const k = m.t === 'none' ? 'bad' : 'full'; if (m.t === 'none') store.set('mine', JSON.stringify(mineList().filter(x => x.code !== code))); leave(); $('jerr').textContent = t(k); }
  else if (m.t === 'gone') { store.set('mine', JSON.stringify(mineList().filter(x => x.code !== code))); leave(); $('jerr').textContent = t('gone'); }
  else if (m.t === 'you') { host = m.host; if (host) { outbox.forEach(send); clips.splice(0).forEach(b => ws.send(b)); } }
  else if (m.t === 'hist') { if (m.lang !== lang) return; lines = new Map(m.lines.map(l => [l.n, l])); if (room) render(); }
  else if (m.t === 'state') { const first = !room; room = m; if (first) show(); head(); render(); }
  else if (m.t === 'line') { if (!lines.has(m.n)) lines.set(m.n, { n: m.n, text: m.text, x: '' }); if (!host) $('live').textContent = ''; render(); }
  else if (m.t === 'tr') { const l = lines.get(m.n); if (l && m.lang === lang) { l.x = m.x; render(); } }
  else if (m.t === 'live') { $('live').textContent = lang === room?.src ? m.text : m.text ? '…' : ''; stick(); }
  else if (m.t === 'ack') outbox = outbox.filter(o => o.cid !== m.cid);
  else if (m.t === 'err') msg({ langs: 'langsE', quota: 'quota', stt: 'sttE', slow: 'slow' }[m.code] || 'fail', host && m.code !== 'slow' && m.code !== 'stt' ? 'retry' : null, () => { msg(); send({ t: 'retry' }); });
}
function show() {
  $('jerr').textContent = ''; $('home').hidden = true; $('room').hidden = false; $('dock').hidden = $('set').hidden = !host; $('rlang').value = lang; els.clear(); $('lines').replaceChildren(); msg(); follow = true;
  const can = !!navigator.mediaDevices?.getUserMedia || hasBrowser(); $('mic').hidden = !can; $('nomic').hidden = can;
  if (location.hash !== '#' + code) location.hash = code; awake();
}
function leave(quiet) {
  stopMic(); flush(); const s = ws; ws = null; if (s) try { s.close(1000); } catch {} clearTimeout(timer); clearInterval(beat);
  code = key = room = null; host = false; lines = new Map(); outbox = []; clips = []; tries = 0; $('live').textContent = ''; msg(); $('jump').hidden = true; lock?.release().catch(() => {}); lock = null; $('jerr').textContent = '';
  if (!quiet) { $('room').hidden = true; $('home').hidden = false; $('code').value = ''; if (location.hash) history.replaceState(null, '', '/'); myList(); }
}
async function awake() { try { lock = await navigator.wakeLock?.request('screen'); } catch {} }      // keep the screen on during a lesson
document.addEventListener('visibilitychange', () => { if (document.hidden) return; if (room) awake(); if (code && !up()) { tries = 0; connect(); } });
addEventListener('online', () => { if (code && !up()) { tries = 0; connect(); } });

// ---------- captions ----------
function head() { $('rt').textContent = room.title || t('unnamed'); $('rs').textContent = code + ' · ' + LANGS[room.src][0] + (room.people ? ' · ' + room.people + ' ' + t('people') : ''); $('orig').hidden = lang === room.src; }
let follow = true; const stick = () => { if (follow) $('scroll').scrollTop = 1e9; else $('jump').hidden = false; };
$('scroll').addEventListener('scroll', () => { const s = $('scroll'); follow = s.scrollHeight - s.scrollTop - s.clientHeight < 140; if (follow) $('jump').hidden = true; }, { passive: true });
$('jump').onclick = () => { follow = true; $('jump').hidden = true; stick(); };
function render() {
  if (!room) return; const box = $('lines'), hint = box.querySelector('.empty'), list = [...lines.values()].sort((a, b) => a.n - b.n), same = lang === room.src; let prev = null, grew = false;
  if (list.length) hint?.remove(); else { const p = hint || document.createElement('p'); p.className = 'empty'; p.textContent = t(host ? 'eH' : 'eL'); if (!hint) box.append(p); }
  for (const [n, e] of els) if (!lines.has(n)) { e.remove(); els.delete(n); }
  const top = list.length ? list[list.length - 1].n : 0;
  for (const l of list) {
    let e = els.get(l.n);
    if (!e) { e = document.createElement('div'); e.className = 'ln'; const p = document.createElement('p'), s = document.createElement('small'); p.dir = s.dir = 'auto'; e.append(p, s); prev ? prev.after(e) : box.prepend(e); els.set(l.n, e); grew = true; }
    const x = same ? l.text : l.x, soon = !x && l.n > top - 12 && !['quota', 'langsE', 'fail'].includes(notice?.[0]), main = x || (soon ? t('wait') : l.text), orig = !same && main !== l.text && (showOrig || host || soon) ? l.text : !same && !x && !soon ? t('untr') : '';
    const [p, s] = e.children; if (p.textContent !== main) { p.textContent = main; grew = true; } p.lang = x ? lang : soon ? ui : room.src; if (s.textContent !== orig) s.textContent = orig; s.lang = orig === l.text ? room.src : ui; s.hidden = !orig; e.classList.toggle('wait', !x); prev = e;
  }
  if (grew) stick();
}

// ---------- speaking ----------
function say(text) { text = text.trim(); if (!text || !host) return; const o = { t: 'say', text, cid: Date.now().toString(36) + Math.random().toString(36).slice(2, 8) }; outbox.push(o); send(o); follow = true; }
function flush() { clearTimeout(bufT); const s = buf; buf = ''; if (s.trim()) { say(s); live(''); } }
function heard(s) { buf = (buf + ' ' + s).trim(); clearTimeout(bufT); if (buf.length > 170 || (buf.length > 45 && /[.!?؟。…]$/.test(buf))) flush(); else bufT = setTimeout(flush, 2200); }
let liveT = 0, liveQ;
function live(s) { $('live').textContent = s; stick(); clearTimeout(liveQ); const go = () => { liveT = Date.now(); send({ t: 'live', text: s.slice(-500) }); }, w = 700 - (Date.now() - liveT); if (w <= 0) go(); else liveQ = setTimeout(go, w); }
function micPaint() { $('mic').lastElementChild.textContent = t(micState === 'on' ? 'micOff' : micState === 'idle' ? 'micOn' : 'micW'); $('mic').classList.toggle('on', micState === 'on'); $('mic').querySelector('use').setAttribute('href', micState === 'on' ? '#i-stop' : '#i-mic'); $('level').hidden = micState !== 'on' || !mic?.level; }
function stopMic() { mic?.stop(); mic = null; micState = 'idle'; micPaint(); }
function ended(why) { mic = null; micState = 'idle'; micPaint(); flush(); live(''); if (why) msg(why === 'not-allowed' ? 'micNo' : 'micStop'); }
$('mic').onclick = async () => {
  if (micState === 'on') return stopMic(); if (micState !== 'idle') return;
  msg(); follow = true;
  if ($('mode').value === 'browser' && hasBrowser() || !navigator.mediaDevices?.getUserMedia) {
    mic = browserMic({ lang: room.src, onText: heard, onPartial: p => live((buf + ' ' + p).trim()), onEnd: ended }); micState = 'on'; return micPaint();
  }
  micState = 'wait'; micPaint(); const c = code;
  try {
    const m = await serverMic({ onEnd: ended, onLevel: v => $('level').firstChild.style.width = Math.min(100, v * 700) + '%',
      onClip: b => { if (up() && host) ws.send(b); else if (clips.length < 20) clips.push(b); } });
    if (c !== code) return m.stop(); mic = m; mic.level = true; micState = 'on';
  } catch (e) { micState = 'idle'; msg(e?.name === 'NotAllowedError' ? 'micNo' : 'nomic'); }
  micPaint();
};
let typeT; $('type').oninput = () => { clearTimeout(typeT); if ($('type').value.trim()) typeT = setTimeout(sendTyped, 5000); };
$('type').onkeydown = e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); sendTyped(); } };
function sendTyped() { clearTimeout(typeT); const v = $('type').value; $('type').value = ''; say(v); }
$('send').onclick = sendTyped;

// ---------- controls ----------
$('ui').onchange = e => { ui = e.target.value; store.set('ui', ui); paint(); };
function setLang(l) { lang = l; store.set('lang', l); $('jlang').value = $('rlang').value = l; if (UI.includes(l) && !host) { ui = l; store.set('ui', l); } if (room) { msg(); $('live').textContent = ''; for (const x of lines.values()) x.x = ''; send({ t: 'lang', lang }); follow = true; } paint(); }
$('jlang').onchange = $('rlang').onchange = e => setLang(e.target.value);
$('src').onchange = e => store.set('src', e.target.value); $('mode').onchange = e => { store.set('mode', e.target.value); stopMic(); };
$('orig').onclick = () => { showOrig = !showOrig; $('orig').setAttribute('aria-pressed', showOrig); render(); };
$('zi').onclick = () => setZoom(zoom + .15); $('zo').onclick = () => setZoom(zoom - .15);
$('copy').onclick = e => clip((room.title || t('unnamed')) + '\n\n' + [...lines.values()].map(l => (lang === room.src ? l.text : l.x) || l.text).join('\n'), e.currentTarget);
$('back').onclick = () => leave();
$('share').onclick = () => { $('big').textContent = code; $('lk').value = link(); const q = qrcode(0, 'M'); q.addData(link()); q.make(); $('qr').innerHTML = q.createSvgTag({ scalable: true, margin: 2 }); $('dshare').showModal(); };
$('cl').onclick = e => clip(link(), e.currentTarget); $('cc').onclick = e => clip(code, e.currentTarget);
all('.x').forEach(b => b.onclick = () => b.closest('dialog').close());
$('set').onclick = () => $('dset').showModal();
$('del').onclick = () => { $('dset').close(); ask('delQ', () => send({ t: 'delete' })); };
$('fjoin').onsubmit = e => { e.preventDefault(); const c = parse($('code').value); if (!c) { $('jerr').textContent = t('bad'); return; } setLang($('jlang').value); enter(c); };
$('fnew').onsubmit = async e => {
  e.preventDefault(); const b = e.target.querySelector('button'); b.disabled = true; $('nerr').textContent = '';
  try {
    const title = $('title').value.trim(), src = $('src').value, r = await fetch('/api/new', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ title, src, pin: $('pin').value.trim() }) }), j = await r.json();
    if (j.error === 'often') { $('nerr').textContent = t('often'); return; }
    if (j.error === 'pin') { $('pinw').hidden = false; $('nerr').textContent = t('pinE'); $('pin').focus(); return; }
    if (!j.code) throw j;
    store.set('mine', JSON.stringify([{ code: j.code, key: j.key, title }, ...mineList()].slice(0, 30))); $('title').value = ''; store.set('src', src); enter(j.code);
    const w = setInterval(() => { if (room) { clearInterval(w); if (host) $('share').click(); } else if (!code) clearInterval(w); }, 80);
  } catch { $('nerr').textContent = t('nonet'); } finally { b.disabled = false; }
};
function myList() {
  const rows = mineList(); $('mine').hidden = !rows.length;
  $('mlist').replaceChildren(...rows.map(r => { const li = document.createElement('li'), n = document.createElement('span'), o = document.createElement('button'); n.textContent = (r.title || t('unnamed')) + ' · ' + r.code; o.textContent = t('openB'); o.onclick = () => enter(r.code); li.append(n, o); return li; }));
}
function fromHash() { const c = parse(location.hash); if (c && c !== code) { if (room) leave(); location.hash = c; $('code').value = c; if (store.get('lang') || mineList().some(m => m.code === c)) enter(c); else $('fjoin').scrollIntoView(); } else if (!c && room) leave(); }
addEventListener('hashchange', fromHash);
extra = daily({ t, LANGS, store, done, lang: () => lang }); paint(); extra.show(parse(location.hash) ? 'lesson' : store.get('tab') || 'talk'); fromHash();
navigator.serviceWorker?.register('/sw.js').catch(() => {});
