import { initializeApp } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js';
import { getAuth, onAuthStateChanged, signInWithEmailAndPassword, signOut } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js';
import { initializeFirestore, persistentLocalCache, persistentMultipleTabManager, doc, collection, onSnapshot, setDoc, deleteDoc, writeBatch } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js';
import { firebaseConfig, FAMILIA } from './firebase-config.js';

const fb = initializeApp(firebaseConfig);
const auth = getAuth(fb);
const db = initializeFirestore(fb, { localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }) });
const COL = { feeds: 'tomas', diapers: 'panales', weights: 'pesos' };
const root = doc(db, 'familia', FAMILIA);

if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});

const $ = s => document.querySelector(s);
let S = { baby: { name: '', birth: '', bw: null }, every: 3, feeds: [], diapers: [], weights: [] };
const pend = {}; let unsubs = [], started = false;

/* ---------- utilidades ---------- */
const esc = x => String(x ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pad = n => String(n).padStart(2, '0');
const isoDay = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
const iso = d => isoDay(d) + 'T' + pad(d.getHours()) + ':' + pad(d.getMinutes());
const parse = s => { const [a, b = '12:00'] = s.split('T'), [y, m, d] = a.split('-').map(Number), [h, mi] = b.split(':').map(Number); return new Date(y, m - 1, d, h, mi) };
const hm = t => { const d = new Date(t); return pad(d.getHours()) + ':' + pad(d.getMinutes()) };
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const nf = n => Number(n).toLocaleString('es-ES');
const sign = n => (n > 0 ? '+' : n < 0 ? '−' : '±') + nf(Math.abs(n));
const shortD = k => parse(k).toLocaleDateString('es-ES', { day: 'numeric', month: 'short' });
const fmtDay = k => { const D = 864e5, t = Date.now(); if (k === isoDay(new Date(t))) return 'Hoy'; if (k === isoDay(new Date(t - D))) return 'Ayer'; if (k === isoDay(new Date(t + D))) return 'Mañana'; return parse(k).toLocaleDateString('es-ES', { weekday: 'short', day: 'numeric' }) };
const ago = ms => { const m = Math.max(0, Math.floor(ms / 6e4)); if (m < 1) return 'ahora'; if (m < 60) return m + ' min'; const h = Math.floor(m / 60); if (h < 48) return h + ' h ' + pad(m % 60); return Math.floor(h / 24) + ' días' };
const hace = ms => { const a = ago(ms); return a === 'ahora' ? 'ahora mismo' : 'hace ' + a };
const hTxt = h => { const m = Math.round(h * 60); return Math.floor(m / 60) + ' h' + (m % 60 ? ' ' + pad(m % 60) : '') };
const ageOf = k => { if (!S.baby.birth) return ''; const d = Math.round((parse(k) - parse(S.baby.birth)) / 864e5); if (d < 0) return ''; return d < 14 ? d + (d === 1 ? ' día' : ' días') : Math.floor(d / 7) + ' sem' + (d % 7 ? ' ' + d % 7 + ' d' : '') };
const SIDE = { izq: 'izquierdo', der: 'derecho', ambos: 'ambos lados' };
const feedTxt = f => { const p = []; if (f.side) p.push('pecho ' + (SIDE[f.side] || '') + (f.min ? ' ' + f.min + ' min' : '')); if (f.mlM) p.push(f.mlM + ' ml materna'); if (f.mlF) p.push(f.mlF + ' ml fórmula'); const s = p.join(' + ') || 'toma'; return s[0].toUpperCase() + s.slice(1) };
const dTxt = d => d.pee && d.poo ? 'Pis y caca' : d.pee ? 'Pis' : 'Caca';
const byT = (a, b) => a.t < b.t ? 1 : -1;
const lastFeed = () => S.feeds.slice().sort(byT)[0];
const mig = f => { if (!f || !('type' in f)) return f; const b = f.type === 'biberon', fm = b && f.milk === 'formula'; return { id: f.id, t: f.t, side: b ? null : (f.side || 'izq'), min: b ? null : (f.min || null), mlM: b && !fm ? (f.ml || null) : null, mlF: fm ? (f.ml || null) : null, note: f.note || '' } };

/* ---------- base de datos ---------- */
const strip = o => { const { id, ...r } = o; return r };
const put = (list, o) => setDoc(doc(db, 'familia', FAMILIA, COL[list], o.id), strip(o)).catch(fail);
const del = (list, id) => deleteDoc(doc(db, 'familia', FAMILIA, COL[list], id)).catch(fail);
const meta = patch => setDoc(root, patch, { merge: true }).catch(fail);
function fail(e) { console.error(e); toast(/permission/i.test(e.code || '') ? 'Sin permiso: revisa las reglas de Firestore' : 'No se pudo guardar: ' + (e.code || e.message)) }
// guarda o borra y devuelve cómo deshacerlo
function upsert(list, o) { const prev = S[list].find(x => x.id === o.id); put(list, o); return prev ? () => put(list, prev) : () => del(list, o.id) }
function remove(list, id) { const prev = S[list].find(x => x.id === id); del(list, id); return () => prev && put(list, prev) }

function setStatus() {
  const p = Object.values(pend).some(Boolean);
  $('#status').textContent = !navigator.onLine ? 'Sin conexión' : p ? 'Guardando…' : 'Sincronizado';
}
addEventListener('online', setStatus); addEventListener('offline', setStatus);

function start() {
  if (started) return; started = true;
  unsubs.push(onSnapshot(root, { includeMetadataChanges: true }, d => {
    const v = d.data() || {}; S.baby = Object.assign({ name: '', birth: '', bw: null }, v.baby); S.every = +v.every || 3;
    pend.root = d.metadata.hasPendingWrites; render();
  }, fail));
  for (const [list, col] of Object.entries(COL)) unsubs.push(onSnapshot(collection(db, 'familia', FAMILIA, col), { includeMetadataChanges: true }, q => {
    S[list] = q.docs.map(d => ({ id: d.id, ...d.data() })); pend[list] = q.metadata.hasPendingWrites; render();
  }, fail));
}
function stop() { unsubs.forEach(u => u()); unsubs = []; started = false }

/* ---------- sesión ---------- */
onAuthStateChanged(auth, u => {
  $('#boot').classList.add('hide');
  document.body.classList.toggle('out', !u);
  $('#login').classList.toggle('hide', !!u); $('#app').classList.toggle('hide', !u);
  if (u) { $('#who').textContent = 'Has entrado como ' + u.email; start(); go(location.hash.slice(1) || localStorage.getItem('bx-tab') || 'inicio', 1) }
  else stop();
});
$('#loginF').addEventListener('submit', async e => {
  e.preventDefault(); const f = e.currentTarget; $('#lerr').textContent = '';
  try { await signInWithEmailAndPassword(auth, f.em.value.trim(), f.pw.value) }
  catch (er) { $('#lerr').textContent = /invalid|wrong|user-not-found/.test(er.code) ? 'Correo o contraseña incorrectos' : 'No se pudo entrar (' + er.code + ')' }
});
$('#logout').onclick = () => signOut(auth);

/* ---------- avisos con deshacer ---------- */
let undoFn = null, toastT = null;
function toast(msg, fn) { const t = $('#toast'); t.querySelector('span').textContent = msg; undoFn = fn || null; t.querySelector('button').classList.toggle('hide', !fn); t.classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('on'), 5000) }
$('#toast button').onclick = () => { if (!undoFn) return; const f = undoFn; undoFn = null; $('#toast').classList.remove('on'); f() };

/* ---------- pestañas ---------- */
const TABS = ['inicio', 'historial', 'graficas', 'ajustes'];
function go(t, keep) {
  if (t === 'peso') t = 'graficas'; if (!TABS.includes(t)) t = 'inicio';
  document.querySelectorAll('[data-tab]').forEach(el => el.classList.toggle('hide', el.dataset.tab !== t));
  document.querySelectorAll('[data-go]').forEach(b => { if (b.dataset.go === t) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current') });
  try { localStorage.setItem('bx-tab', t) } catch (e) { } history.replaceState(null, '', '#' + t);
  if (!keep) scrollTo(0, 0); if (t === 'graficas') { draw(); drawAll() }
}
document.querySelectorAll('[data-go]').forEach(b => b.onclick = () => go(b.dataset.go));

/* ---------- inicio ---------- */
function hero() {
  $('#name').textContent = S.baby.name || 'Tu bebé';
  if (S.baby.birth) { const d = Math.floor((new Date() - parse(S.baby.birth + 'T00:00')) / 864e5); $('#age').textContent = (d < 0 ? 'Fecha de nacimiento futura' : d === 0 ? 'Nació hoy' : d < 14 ? d + (d === 1 ? ' día' : ' días') : Math.floor(d / 7) + ' semanas' + (d % 7 ? ' y ' + d % 7 + (d % 7 === 1 ? ' día' : ' días') : '')) + ' · nació el ' + parse(S.baby.birth).toLocaleDateString('es-ES', { day: 'numeric', month: 'long' }) }
  const now = Date.now(), f = lastFeed();
  $('#since').textContent = f ? ago(now - parse(f.t)) : '—';
  $('#lastFeedDet').textContent = f ? 'Última toma a las ' + f.t.slice(11, 16) + (f.t.slice(0, 10) !== isoDay(new Date()) ? ' (' + fmtDay(f.t.slice(0, 10)).toLowerCase() + ')' : '') + ' · ' + feedTxt(f) : 'Aún no hay tomas registradas';
  const nx = $('#nextc');
  if (!f) { nx.classList.remove('late'); nx.innerHTML = `<span class="lbl">Próxima toma:</span> se calcula al registrar la primera<small>cada ${hTxt(S.every)} · se cambia en Ajustes</small>` }
  else {
    const t = parse(f.t).getTime() + S.every * 36e5, late = t < now, dk = isoDay(new Date(t)), day = dk !== isoDay(new Date()) ? ' ' + fmtDay(dk).toLowerCase() : ''; nx.classList.toggle('late', late);
    nx.innerHTML = `<span class="lbl">Próxima toma</span> <b>${hm(t)}</b>${esc(day)} · ${late ? 'tocaba ' + hace(now - t) : (t - now < 6e4 ? 'ya' : 'en ' + ago(t - now))}<small>${hTxt(S.every)} desde el inicio de la última · se cambia en Ajustes</small>`
  }
  const ds = S.diapers.slice().sort(byT), p = ds.find(d => d.pee), c = ds.find(d => d.poo);
  $('#lastDiaper').textContent = [p && 'Último pis: ' + hace(now - parse(p.t)), c && 'última caca: ' + hace(now - parse(c.t))].filter(Boolean).join(' · ');
}
function dayStats(k) {
  const F = S.feeds.filter(f => f.t.startsWith(k)), D = S.diapers.filter(d => d.t.startsWith(k)), sum = key => F.reduce((a, f) => a + (+f[key] || 0), 0);
  return { n: F.length, min: sum('min'), mlM: sum('mlM'), mlF: sum('mlF'), pee: D.filter(d => d.pee).length, poo: D.filter(d => d.poo).length }
}
const item = e => e.k === 'feed' ? `<li class="it" data-edit="feed:${esc(e.id)}"><time>${esc(e.t.slice(11, 16))}</time><span class="d"></span><div>${esc(feedTxt(e))}${e.note ? '<small>' + esc(e.note) + '</small>' : ''}</div><button class="x" data-del="feeds:${esc(e.id)}" aria-label="Borrar">×</button></li>`
  : `<li class="it ${e.pee && e.poo ? 'both' : e.pee ? 'pee' : 'poo'}" data-edit="diaper:${esc(e.id)}"><time>${esc(e.t.slice(11, 16))}</time><span class="d"></span><div><b>${dTxt(e)}</b>${e.note ? '<small>' + esc(e.note) + '</small>' : ''}</div><button class="x" data-del="diapers:${esc(e.id)}" aria-label="Borrar">×</button></li>`;
const all = () => [...S.feeds.map(f => ({ ...f, k: 'feed' })), ...S.diapers.map(d => ({ ...d, k: 'diaper' }))].sort(byT);
let lim = 40, filt = 'all', rT = 0;
const EV = [2, 2.5, 3, 3.5, 4, 4.5, 5];
function render() { cancelAnimationFrame(rT); rT = requestAnimationFrame(renderNow) }
function renderNow() {
  hero(); const k = isoDay(new Date()), s = dayStats(k);
  $('#today').innerHTML = [[s.n, 'tomas'], [s.min, 'min pecho'], [s.mlM, 'ml materna'], [s.mlF, 'ml fórmula'], [s.pee, 'pis'], [s.poo, 'cacas']].map(([v, l]) => `<div class="st"><b>${nf(v)}</b><span>${l}</span></div>`).join('');
  const td = all().filter(e => e.t.startsWith(k));
  $('#todayList').innerHTML = td.length ? td.map(item).join('') : '<li class="empty">Nada registrado hoy todavía.</li>';
  const rows = []; for (let i = 0; i < 7; i++) { const dk = isoDay(new Date(Date.now() - i * 864e5)); rows.push([dk, dayStats(dk)]) }
  $('#days').innerHTML = rows.map(([dk, st]) => { const m = [st.min && st.min + ' min pecho', st.mlM && nf(st.mlM) + ' ml materna', st.mlF && nf(st.mlF) + ' ml fórmula'].filter(Boolean).join(' · '); return `<li><span class="dn">${esc(fmtDay(dk))}</span><div><b>${st.n}</b> ${st.n === 1 ? 'toma' : 'tomas'} · <b>${st.pee}</b> pis · <b>${st.poo}</b> ${st.poo === 1 ? 'caca' : 'cacas'}${m ? '<div class="m">' + m + '</div>' : ''}</div></li>` }).join('');
  const h = all().filter(e => filt === 'all' || e.k === filt); let out = '', last = '';
  h.slice(0, lim).forEach(e => { const dk = e.t.slice(0, 10); if (dk !== last) { out += `<li class="day">${esc(fmtDay(dk))}</li>`; last = dk } out += item(e) });
  $('#hist').innerHTML = out || '<li class="empty">Sin registros.</li>'; $('#more').classList.toggle('hide', h.length <= lim);
  $('#every').innerHTML = EV.map(v => `<label><input type="radio" name="ev" value="${v}"${+S.every === v ? ' checked' : ''}><span>${hTxt(v)}</span></label>`).join('');
  weights(); drawAll();
  const bf = $('#babyF'); if (!bf.contains(document.activeElement)) { bf.nm.value = S.baby.name || ''; bf.birth.value = S.baby.birth || ''; bf.bw.value = S.baby.bw || '' }
  setStatus();
}

/* ---------- peso ---------- */
const W = () => S.weights.slice().sort((a, b) => a.d < b.d ? -1 : 1);
const ref = () => +S.baby.bw || (W()[0] || {}).g;
function weights() {
  const w = W(), r = ref();
  if (!w.length) { $('#wSum').textContent = 'Aún no hay pesos.'; $('#wRows').innerHTML = '' }
  else {
    const l = w[w.length - 1], p = w[w.length - 2]; let t = `<b>${nf(l.g)} g</b> el ${esc(shortD(l.d))}`;
    if (p) { const dd = Math.round((parse(l.d) - parse(p.d)) / 864e5); t += dd > 0 ? ` · ${sign(l.g - p.g)} g en ${dd} ${dd === 1 ? 'día' : 'días'} (${sign(Math.round((l.g - p.g) / dd))} g/día)` : ` · ${sign(l.g - p.g)} g desde el peso anterior` }
    if (r && S.baby.bw) t += ` · ${sign(+((l.g - r) / r * 100).toFixed(1))} % sobre el peso al nacer`; $('#wSum').innerHTML = t;
    $('#wRows').innerHTML = w.slice().reverse().map((x, i, a) => {
      const pv = a[i + 1], ch = [pv && sign(x.g - pv.g) + ' g', r && sign(+((x.g - r) / r * 100).toFixed(1)) + ' %'].filter(Boolean).join(' · ');
      return `<li data-edit="weight:${esc(x.id)}"><div><b>${esc(shortD(x.d))}</b> <span class="note">${esc(ageOf(x.d))}</span>${x.note ? '<small>' + esc(x.note) + '</small>' : ''}</div><div class="g"><b>${nf(x.g)} g</b><small>${ch}</small></div><button class="x" data-del="weights:${esc(x.id)}" aria-label="Borrar">×</button></li>`
    }).join('')
  }
  draw();
}
const svg = $('#wsvg');
function draw() {
  const Wd = svg.clientWidth, H = svg.clientHeight; if (!Wd) return; const w = W(), bw = +S.baby.bw, css = getComputedStyle(document.body);
  const pts = w.map(x => ({ t: parse(x.d).getTime(), g: +x.g })); if (bw && S.baby.birth && !w.some(x => x.d === S.baby.birth)) pts.unshift({ t: parse(S.baby.birth).getTime(), g: bw, b: 1 });
  if (!pts.length) { svg.innerHTML = `<text x="${Wd / 2}" y="${H / 2}" text-anchor="middle" fill="currentColor" opacity=".55" font-size="15">La gráfica aparecerá con el primer peso</text>`; return }
  const narrow = Wd < 520, L = narrow ? 42 : 56, R = narrow ? 16 : 40, T = 24, B = 30;
  let t0 = Math.min(...pts.map(p => p.t)), t1 = Math.max(...pts.map(p => p.t)); if (t1 - t0 < 7 * 864e5) t1 = t0 + 7 * 864e5;
  const gs = pts.map(p => p.g).concat(bw ? [bw] : []); let g0 = Math.min(...gs), g1 = Math.max(...gs); const span = Math.max(g1 - g0, 300), stp = span > 1500 ? 500 : span > 600 ? 200 : 100;
  g0 = Math.floor((g0 - span * .12) / stp) * stp; g1 = Math.ceil((g1 + span * .12) / stp) * stp;
  const x = t => L + (t - t0) / (t1 - t0) * (Wd - L - R), y = g => T + (g1 - g) / (g1 - g0) * (H - T - B);
  let o = ''; for (let g = g0; g <= g1; g += stp) o += `<line x1="${L}" x2="${Wd - R}" y1="${y(g)}" y2="${y(g)}" stroke="currentColor" opacity=".1"/><text x="${L - 8}" y="${y(g) + 4}" text-anchor="end" font-size="12" fill="currentColor" opacity=".6">${nf(g)}</text>`;
  const days = Math.round((t1 - t0) / 864e5), dstep = Math.max(1, Math.ceil(days / (narrow ? 4 : 7))); const base = S.baby.birth ? parse(S.baby.birth).getTime() : t0;
  for (let d = 0; d <= days; d += dstep) { const t = t0 + d * 864e5, lab = S.baby.birth ? 'día ' + Math.round((t - base) / 864e5) : new Date(t).toLocaleDateString('es-ES', { day: 'numeric', month: 'short' }); const xx = x(t); o += `<text x="${xx}" y="${H - 8}" text-anchor="${xx < L + 20 ? 'start' : xx > Wd - R - 20 ? 'end' : 'middle'}" font-size="12" fill="currentColor" opacity=".6">${esc(lab)}</text>` }
  if (bw) o += `<line x1="${L}" x2="${Wd - R}" y1="${y(bw)}" y2="${y(bw)}" stroke="currentColor" stroke-dasharray="4 5" opacity=".45"/><text x="${Wd - R}" y="${y(bw) - 6}" text-anchor="end" font-size="12" fill="currentColor" opacity=".7">al nacer</text>`;
  const c = css.getPropertyValue('--wt').trim() || '#2f6fa8';
  o += `<path d="${pts.map((p, i) => (i ? 'L' : 'M') + x(p.t).toFixed(1) + ',' + y(p.g).toFixed(1)).join('')}" fill="none" stroke="${c}" stroke-width="3" stroke-linejoin="round" stroke-linecap="round"/>`;
  o += pts.map(p => `<circle cx="${x(p.t)}" cy="${y(p.g)}" r="${p.b ? 4 : 5}" fill="${p.b ? 'none' : c}" stroke="${c}" stroke-width="2"/>`).join('');
  const l = pts[pts.length - 1], lx = x(l.t), right = lx > Wd / 2; o += `<text x="${right ? lx - 8 : lx + 8}" y="${y(l.g) + 20}" text-anchor="${right ? 'end' : 'start'}" font-size="14" font-weight="800" fill="${c}">${nf(l.g)} g</text>`;
  svg.innerHTML = o
}
new ResizeObserver(() => draw()).observe(svg);

/* ---------- gráficas día a día ---------- */
let rng = 7;
function series() {
  const out = [], first = S.baby.birth || [...S.feeds, ...S.diapers].map(x => x.t.slice(0, 10)).sort()[0] || isoDay(new Date());
  for (let i = rng - 1; i >= 0; i--) { const dk = isoDay(new Date(Date.now() - i * 864e5)); if (dk < first) continue; out.push([dk, dayStats(dk)]) } return out
}
const cv = n => getComputedStyle(document.body).getPropertyValue(n).trim();
function bars(el, lab, ser, stack) {
  const Wd = el.clientWidth, H = el.clientHeight; if (!Wd) return; const n = lab.length; if (!n) { el.innerHTML = ''; return }
  const L = 34, R = 6, T = 18, B = 22, cw = Wd - L - R, ch = H - T - B, gw = cw / n;
  const tot = lab.map((_, i) => stack ? ser.reduce((a, s) => a + s.v[i], 0) : Math.max(...ser.map(s => s.v[i])));
  let mx = Math.max(1, ...tot); const st = [1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500].find(v => mx / v <= 4) || 1000; mx = Math.ceil(mx / st) * st;
  const y = v => T + ch - v / mx * ch; let o = '';
  for (let v = 0; v <= mx; v += st) o += `<line x1="${L}" x2="${Wd - R}" y1="${y(v)}" y2="${y(v)}" stroke="currentColor" opacity="${v ? .1 : .3}"/><text x="${L - 6}" y="${y(v) + 4}" text-anchor="end" font-size="11" fill="currentColor" opacity=".6">${v}</text>`;
  const bw = stack ? Math.min(28, gw * .62) : Math.min(14, gw * .8 / ser.length), lstep = Math.max(1, Math.ceil(34 / gw));
  lab.forEach((dk, i) => {
    const cx = L + gw * (i + .5), today = dk === isoDay(new Date());
    if (stack) { let acc = 0; ser.forEach(s => { const v = s.v[i]; if (v) { o += `<rect x="${cx - bw / 2}" y="${y(acc + v)}" width="${bw}" height="${y(acc) - y(acc + v)}" fill="${s.c}" opacity="${today ? .55 : 1}" rx="2"/>`; acc += v } }); if (tot[i] && gw >= 24) o += `<text x="${cx}" y="${y(tot[i]) - 5}" text-anchor="middle" font-size="11" font-weight="700" fill="currentColor">${tot[i]}</text>` }
    else ser.forEach((s, j) => { const v = s.v[i], x0 = cx - bw * ser.length / 2 + j * bw; if (v) o += `<rect x="${x0 + 1}" y="${y(v)}" width="${bw - 2}" height="${y(0) - y(v)}" fill="${s.c}" opacity="${today ? .55 : 1}" rx="2"/>`; if (v && gw >= 24) o += `<text x="${x0 + bw / 2}" y="${y(v) - 4}" text-anchor="middle" font-size="11" font-weight="700" fill="currentColor">${v}</text>` });
    if ((n - 1 - i) % lstep === 0) o += `<text x="${cx}" y="${H - 6}" text-anchor="middle" font-size="11" fill="currentColor" opacity=".65">${today ? 'hoy' : +dk.slice(8)}</text>`
  });
  el.innerHTML = o
}
function avg(rows, f) { const done = rows.filter(([dk, s]) => dk !== isoDay(new Date()) && (s.n || s.pee || s.poo)); if (!done.length) return null; return done.reduce((a, [, s]) => a + f(s), 0) / done.length }
const avgTxt = (v, u, d = 0) => v == null ? 'Las medias aparecerán cuando haya un día completo.' : `Media: <b>${nf(+v.toFixed(d))}</b> ${u}`;
function drawAll() {
  if (!$('#cMl').clientWidth) return; const r = series(), lab = r.map(x => x[0]);
  bars($('#cMl'), lab, [{ c: cv('--mat'), v: r.map(x => x[1].mlM) }, { c: cv('--for'), v: r.map(x => x[1].mlF) }], 1);
  bars($('#cMin'), lab, [{ c: cv('--mat'), v: r.map(x => x[1].min) }], 1);
  bars($('#cN'), lab, [{ c: cv('--tom'), v: r.map(x => x[1].n) }], 1);
  bars($('#cD'), lab, [{ c: cv('--pee'), v: r.map(x => x[1].pee) }, { c: cv('--poo'), v: r.map(x => x[1].poo) }], 0);
  const a1 = avg(r, s => s.mlM + s.mlF), am = avg(r, s => s.mlM), af = avg(r, s => s.mlF);
  $('#avgMl').innerHTML = a1 == null ? avgTxt(null) : avgTxt(a1, 'ml al día') + ` · ${nf(Math.round(am))} materna, ${nf(Math.round(af))} fórmula`;
  $('#avgMin').innerHTML = avgTxt(avg(r, s => s.min), 'min al día');
  const an = avg(r, s => s.n), ml = avg(r, s => s.n ? (s.mlM + s.mlF) / s.n : 0); $('#avgN').innerHTML = an == null ? avgTxt(null) : avgTxt(an, an === 1 ? 'toma al día' : 'tomas al día', 1) + (ml ? ` · unos ${nf(Math.round(ml))} ml por toma` : '');
  const ap = avg(r, s => s.pee), ac = avg(r, s => s.poo); $('#avgD').innerHTML = ap == null ? avgTxt(null) : `Media: <b>${nf(+ap.toFixed(1))}</b> pis y <b>${nf(+ac.toFixed(1))}</b> ${ac === 1 ? 'caca' : 'cacas'} al día`
}
const cro = new ResizeObserver(() => drawAll()); ['#cMl', '#cMin', '#cN', '#cD'].forEach(q => cro.observe($(q)));
$('#rng').addEventListener('change', e => { rng = +e.target.value; drawAll() });

/* ---------- formularios ---------- */
function openDlg(kind, id) {
  const d = $('#dlg-' + kind), f = d.querySelector('form'); f.reset(); f.eid.value = id || ''; const now = new Date();
  if (kind === 'feed') {
    const e = S.feeds.find(x => x.id === id), last = lastFeed();
    $('#feedH').textContent = e ? 'Editar toma' : 'Nueva toma';
    if (e) { f.t.value = e.t; f.side.value = e.side || 'no'; f.min.value = e.min || ''; f.mlM.value = e.mlM || ''; f.mlF.value = e.mlF || ''; f.note.value = e.note || '' }
    else { f.t.value = iso(now); f.side.value = !last ? 'izq' : !last.side ? 'no' : last.side === 'izq' ? 'der' : last.side === 'der' ? 'izq' : 'ambos'; if (last) { f.mlM.value = last.mlM || ''; f.mlF.value = last.mlF || '' } }
    togFeed(f)
  }
  if (kind === 'diaper') { const e = S.diapers.find(x => x.id === id); f.t.value = e ? e.t : iso(new Date(now - 30 * 6e4)); f.pee.checked = e ? !!e.pee : false; f.poo.checked = e ? !!e.poo : false; f.note.value = e ? e.note || '' : '' }
  if (kind === 'weight') { const e = S.weights.find(x => x.id === id); f.d.value = e ? e.d : isoDay(now); f.g.value = e ? e.g : ''; f.note.value = e ? e.note || '' : '' }
  if (d.showModal) d.showModal(); else d.setAttribute('open', '')
}
const closeDlg = d => { if (d.close) d.close(); else d.removeAttribute('open') };
function togFeed(f) { f.querySelector('.pm').classList.toggle('hide', f.side.value === 'no') }
$('#dlg-feed form').addEventListener('change', e => { if (e.target.name === 'side') togFeed(e.currentTarget) });
document.querySelectorAll('dialog form').forEach(f => f.addEventListener('submit', ev => {
  ev.preventDefault(); const d = f.closest('dialog'), kind = d.id.slice(4), isNew = !f.eid.value, id = f.eid.value || uid(); let msg, undo;
  if (kind === 'feed') {
    const side = f.side.value === 'no' ? null : f.side.value, mlM = Math.round(+f.mlM.value) || null, mlF = Math.round(+f.mlF.value) || null;
    if (!side && !mlM && !mlF) { toast('Marca un pecho o pon alguna cantidad'); return }
    if (f.t.value > iso(new Date())) { toast('La hora no puede ser futura'); return }
    undo = upsert('feeds', { id, t: f.t.value, side, min: side ? (+f.min.value || null) : null, mlM, mlF, note: f.note.value.trim() }); msg = 'Toma de las ' + f.t.value.slice(11) + ' apuntada'
  }
  if (kind === 'diaper') { if (!f.pee.checked && !f.poo.checked) { toast('Marca pis, caca o ambos'); return } undo = upsert('diapers', { id, t: f.t.value, pee: f.pee.checked, poo: f.poo.checked, note: f.note.value.trim() }); msg = 'Pañal de las ' + f.t.value.slice(11) + ' apuntado' }
  if (kind === 'weight') { const g = Math.round(+f.g.value); if (!g) return; undo = upsert('weights', { id, d: f.d.value, g, note: f.note.value.trim() }); msg = 'Peso apuntado' }
  closeDlg(d); toast(isNew ? msg : 'Cambios guardados', undo)
}));
document.addEventListener('click', e => {
  const b = e.target.closest('[data-open],[data-quick],[data-del],[data-close],[data-edit],[data-ago]'); if (!b) return;
  if (b.dataset.ago !== undefined) { const f = b.closest('form'); f.t.value = iso(new Date(Date.now() - b.dataset.ago * 6e4)); return }
  if (b.dataset.close !== undefined) return closeDlg(b.closest('dialog'));
  if (b.dataset.open) return openDlg(b.dataset.open);
  if (b.dataset.quick) { const q = b.dataset.quick, t = iso(new Date()); const u = upsert('diapers', { id: uid(), t, pee: q !== 'poo', poo: q !== 'pee', note: '' }); return toast(({ pee: 'Pis', poo: 'Caca', both: 'Pis y caca' })[q] + ' a las ' + t.slice(11), u) }
  if (b.dataset.del) { e.stopPropagation(); const [l, id] = b.dataset.del.split(':'); return toast('Borrado', remove(l, id)) }
  if (b.dataset.edit) { const [k, id] = b.dataset.edit.split(':'); openDlg(k, id) }
});
$('#every').addEventListener('change', e => { const prev = S.every; meta({ every: +e.target.value }); toast('Próxima toma cada ' + hTxt(+e.target.value), () => meta({ every: prev })) });
$('#filt').addEventListener('change', e => { filt = e.target.value; lim = 40; render() });
$('#more').onclick = () => { lim += 60; render() };
$('#babyF').addEventListener('submit', e => { e.preventDefault(); const f = e.currentTarget, prev = { ...S.baby }; meta({ baby: { name: f.nm.value.trim(), birth: f.birth.value, bw: Math.round(+f.bw.value) || null } }); document.activeElement.blur(); toast('Datos guardados', () => meta({ baby: prev })) });
$('#copy').onclick = async () => { const data = JSON.stringify({ baby: S.baby, every: S.every, feeds: S.feeds, diapers: S.diapers, weights: S.weights }); try { await navigator.clipboard.writeText(data); toast('Copia en el portapapeles') } catch (e) { $('#imp').value = data; $('#imp').select(); toast('Selecciona y copia el texto de abajo') } };
$('#doImp').onclick = async () => {
  let o; try { o = JSON.parse($('#imp').value); if (!Array.isArray(o.feeds) || !Array.isArray(o.diapers) || !Array.isArray(o.weights)) throw 0 } catch (e) { toast('Ese texto no es una copia válida'); return }
  const ops = []; o.feeds.map(mig).forEach(x => ops.push(['feeds', x])); o.diapers.forEach(x => ops.push(['diapers', x])); o.weights.forEach(x => ops.push(['weights', x]));
  try {
    for (let i = 0; i < ops.length; i += 400) { const b = writeBatch(db); ops.slice(i, i + 400).forEach(([l, x]) => x && x.id && b.set(doc(db, 'familia', FAMILIA, COL[l], x.id), strip(x))); await b.commit() }
    const m = {}; if (o.baby) m.baby = o.baby; if (o.every) m.every = +o.every; else if (Array.isArray(o.plan) && o.plan.length) m.every = +o.plan[o.plan.length - 1].h || 3; if (Object.keys(m).length) await setDoc(root, m, { merge: true });
    $('#imp').value = ''; toast(`Importados ${o.feeds.length} tomas, ${o.diapers.length} pañales y ${o.weights.length} pesos`)
  } catch (e) { fail(e) }
};
setInterval(hero, 30000);
