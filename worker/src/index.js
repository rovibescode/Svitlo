// «Є світло»: сервіс сповіщень на Cloudflare Workers.
// Зберігає лише підписку браузера (технічна адреса й ключі) та номери груп. Без адрес, імен чи IP.
import { getVapid, sendPush, b64u } from './webpush.js';

const ORIGIN = 'https://rovibescode.github.io';
const SUBJECT = 'https://rovibescode.github.io';
const LOE = 'https://api.loe.lviv.ua/api/menus?page=1&type=photo-grafic';
const FALLBACK = 'https://raw.githubusercontent.com/rovibescode/Svitlo/main/data/schedule.json';
const TZ = 'Europe/Kiev';
const GROUPS = []; for (let a = 1; a <= 6; a++) for (let b = 1; b <= 2; b++) GROUPS.push(a + '.' + b);
const PUSH_HOST = /^(fcm\.googleapis\.com|android\.googleapis\.com|updates\.push\.services\.mozilla\.com|[a-z0-9-]+\.notify\.windows\.com|web\.push\.apple\.com|[a-z0-9-]+\.push\.apple\.com)$/;
const PER_RUN = 40;          // безкоштовний план дозволяє 50 зовнішніх запитів за запуск
const REMIND = [25, 30];     // нагадування, коли до відключення лишилось від 25 до 30 хвилин (запуск кожні 5 хвилин)
const MONTHS = ['січня', 'лютого', 'березня', 'квітня', 'травня', 'червня', 'липня', 'серпня', 'вересня', 'жовтня', 'листопада', 'грудня'];

// ---------- HTTP ----------
const cors = { 'Access-Control-Allow-Origin': ORIGIN, 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Max-Age': '86400', Vary: 'Origin' };
const json = (obj, status = 200) => new Response(JSON.stringify(obj), { status, headers: { ...cors, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } });

const hits = new Map(); // обмеження частоти в межах одного екземпляра, без запису IP у сховище
function limited(ip) {
  const now = Date.now(), h = (hits.get(ip) || []).filter(t => now - t < 60000);
  h.push(now); hits.set(ip, h);
  if (hits.size > 5000) hits.clear();
  return h.length > 20;
}

async function idOf(endpoint) {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(endpoint));
  return 's:' + b64u(d).slice(0, 32);
}

async function readBody(req) {
  const t = await req.text();
  if (t.length > 4096) throw new Error('too big');
  return JSON.parse(t);
}

function validSub(sub) {
  if (!sub || typeof sub !== 'object' || typeof sub.endpoint !== 'string' || sub.endpoint.length > 1024) return null;
  let u; try { u = new URL(sub.endpoint); } catch (e) { return null; }
  if (u.protocol !== 'https:' || !PUSH_HOST.test(u.hostname)) return null;
  const k = sub.keys || {};
  if (typeof k.p256dh !== 'string' || typeof k.auth !== 'string' || !/^[A-Za-z0-9_-]{86,88}$/.test(k.p256dh) || !/^[A-Za-z0-9_-]{22,24}$/.test(k.auth)) return null;
  return { endpoint: sub.endpoint, keys: { p256dh: k.p256dh, auth: k.auth } };
}

async function handle(req, env) {
  const url = new URL(req.url);
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
  if (req.method === 'GET' && url.pathname === '/vapid') return json({ key: (await getVapid(env.KV)).pub });
  if (req.method === 'GET' && url.pathname === '/') return json({ ok: true });
  if (req.method === 'GET' && url.pathname === '/schedule') {
    let st = await env.KV.get('state', 'json');
    if (!st || !st.full) { await run(env); st = await env.KV.get('state', 'json'); } // одразу після першого розгортання
    if (!st || !st.full) return json({ error: 'not ready' }, 503);
    const r = json({ source: 'Львівобленерго, api.loe.lviv.ua', updatedAt: st.updatedAt || null, via: st.via || '', live: true,
      days: Object.keys(st.full).sort().map(d => st.full[d]) });
    r.headers.set('Cache-Control', 'public, max-age=60');
    return r;
  }
  if (req.method !== 'POST' || !['/subscribe', '/unsubscribe'].includes(url.pathname)) return json({ error: 'not found' }, 404);
  if (req.headers.get('Origin') !== ORIGIN) return json({ error: 'forbidden' }, 403);
  if (limited(req.headers.get('CF-Connecting-IP') || '?')) return json({ error: 'too many requests' }, 429);
  let body; try { body = await readBody(req); } catch (e) { return json({ error: 'bad request' }, 400); }
  if (url.pathname === '/unsubscribe') {
    if (typeof body.endpoint !== 'string' || body.endpoint.length > 1024) return json({ error: 'bad request' }, 400);
    await env.KV.delete(await idOf(body.endpoint));
    return json({ ok: true });
  }
  const sub = validSub(body.sub);
  const groups = Array.isArray(body.groups) ? [...new Set(body.groups.map(String))].filter(g => GROUPS.includes(g)) : [];
  if (!sub || !groups.length) return json({ error: 'bad request' }, 400);
  groups.sort();
  const id = await idOf(sub.endpoint), value = JSON.stringify({ sub, groups });
  if ((await env.KV.get(id)) !== value) await env.KV.put(id, value, { metadata: { g: groups.join(',') } });
  return json({ ok: true });
}

// ---------- Графік ----------
function textOf(raw) {
  let t = String(raw || '').replace(/<\s*br\s*\/?>|<\/p>|<\/div>|<\/li>|<\/h\d>/gi, '\n').replace(/<[^>]+>/g, ' ');
  t = t.replace(/&nbsp;/g, ' ').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n)).replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16))).replace(/&amp;/g, '&');
  return t.replace(/[ \t\u00a0]+/g, ' ');
}
const hm = (h, m) => String(+h).padStart(2, '0') + ':' + m;
export function parseItem(raw) {
  const t = textOf(raw);
  const d = /Графік\s+погодинних\s+відключень\s+на\s+(\d{2})\.(\d{2})\.(\d{4})/.exec(t);
  if (!d) return null;
  const day = { date: `${d[3]}-${d[2]}-${d[1]}`, asOf: '', groups: {} };
  const i = /станом\s+на\s+(\d{1,2}):(\d{2})\s+(\d{2})\.(\d{2})\.(\d{4})/.exec(t);
  if (i) day.asOf = `${i[5]}-${i[4]}-${i[3]} ${hm(i[1], i[2])}`;
  for (const g of t.matchAll(/Група\s+(\d+\.\d+)\.\s*(.*?)(?=Група\s+\d+\.\d+\.|\n|$)/g))
    day.groups[g[1]] = [...g[2].matchAll(/з\s+(\d{1,2}):(\d{2})\s+до\s+(\d{1,2}):(\d{2})/g)].map(s => ({ from: hm(s[1], s[2]), to: hm(s[3], s[4]) }));
  return Object.keys(day.groups).length ? day : null;
}

let via = '';
async function fetchSchedule() {
  try {
    const r = await fetch(LOE + '&_=' + Date.now(), { headers: { Accept: 'application/ld+json, application/json', 'Cache-Control': 'no-cache' } });
    if (r.ok) {
      const data = await r.json(), days = {};
      for (const menu of data['hydra:member'] || []) for (const item of menu.menuItems || []) {
        const day = parseItem(item.rawHtml || item.rawMobileHtml || '');
        if (day && (!days[day.date] || day.asOf >= days[day.date].asOf)) days[day.date] = day;
      }
      if (Object.keys(days).length) { via = 'loe'; return days; }
    }
  } catch (e) { /* спробуємо копію з GitHub */ }
  via = 'github';
  const r = await fetch(FALLBACK, { headers: { 'Cache-Control': 'no-cache' } });
  if (!r.ok) return null;
  const days = {};
  for (const d of (await r.json()).days || []) if (d && d.date) days[d.date] = d;
  return Object.keys(days).length ? days : null;
}

// ---------- Тексти ----------
const mins = t => { const [h, m] = t.split(':'); return +h * 60 + +m; };
const at = t => (t.startsWith('11:') ? 'об ' : 'о ') + t;
const len = w => { const a = mins(w.from), b = mins(w.to); return (b > a ? b : b + 1440) - a; };
const hours = m => (Math.round(m / 60 * 100) / 100).toString().replace('.', ',') + ' год';
const nice = d => { const [, m, dd] = d.split('-'); return `${+dd} ${MONTHS[+m - 1]}`; };
function kyivNow() {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date()).map(x => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, min: +p.hour * 60 + +p.minute };
}

export function messages(prev, fresh, now) {
  const out = {}; // група -> [повідомлення]
  const add = (g, m) => (out[g] = out[g] || []).push(m);
  for (const date of Object.keys(fresh).sort()) {
    if (date < now.date) continue;
    for (const [g, wins] of Object.entries(fresh[date].groups || {})) {
      const old = prev[date] ? prev[date][g] : undefined;
      if (JSON.stringify(old) === JSON.stringify(wins)) continue;
      const when = date === now.date ? 'сьогодні' : nice(date);
      const body = wins.length ? wins.map(w => `${w.from}–${w.to}`).join(', ') + `. Разом без світла: ${hours(wins.reduce((s, w) => s + len(w), 0))}.` : 'Відключень не заплановано.';
      add(g, { title: `Група ${g}: ${old !== undefined ? 'змінився графік' : 'графік'} на ${when}`, body, tag: `day-${g}-${date}` });
    }
  }
  for (const [g, wins] of Object.entries((fresh[now.date] || {}).groups || {})) for (const w of wins) {
    const left = mins(w.from) - now.min;
    if (left > REMIND[0] && left <= REMIND[1]) add(g, { title: `Група ${g}: скоро вимкнуть світло`, body: `Вимкнуть ${at(w.from)}, до ${w.to} (${hours(len(w))}).`, tag: `soon-${g}-${now.date}-${w.from}` });
  }
  return out;
}

// ---------- Розсилка ----------
async function listSubs(kv) {
  const subs = []; let cursor;
  do {
    const r = await kv.list({ prefix: 's:', cursor });
    for (const k of r.keys) subs.push({ id: k.name, groups: ((k.metadata || {}).g || '').split(',').filter(Boolean) });
    cursor = r.list_complete ? null : r.cursor;
  } while (cursor);
  return subs;
}

async function deliver(env, jobs) {
  const vapid = await getVapid(env.KV);
  const rest = [];
  let sent = 0;
  for (const job of jobs) {
    if (sent >= PER_RUN) { rest.push(job); continue; }
    const v = await env.KV.get(job.id, 'json');
    if (!v) continue;
    const left = [];
    for (const m of job.msgs) {
      if (sent >= PER_RUN) { left.push(m); continue; }
      sent++;
      let st = 0; try { st = await sendPush(v.sub, m, vapid, SUBJECT); } catch (e) { st = 0; }
      if (st === 404 || st === 410) { await env.KV.delete(job.id); left.length = 0; break; }
    }
    if (left.length) rest.push({ id: job.id, msgs: left });
  }
  return rest;
}

async function run(env) {
  const now = kyivNow();
  const pending = (await env.KV.get('pending', 'json')) || [];
  const fresh = await fetchSchedule();
  const state = (await env.KV.get('state', 'json')) || null;
  let jobs = [...pending];
  if (fresh) {
    const flat = {}; for (const [d, day] of Object.entries(fresh)) flat[d] = day.groups;
    const prev = state ? state.days : null;
    const byGroup = prev ? messages(prev, fresh, now) : {}; // перший запуск лише запам'ятовує графік
    if (Object.keys(byGroup).length) {
      for (const s of await listSubs(env.KV)) {
        const msgs = s.groups.flatMap(g => byGroup[g] || []);
        if (msgs.length) jobs.push({ id: s.id, msgs });
      }
    }
    const keep = Object.fromEntries(Object.entries({ ...(prev || {}), ...flat }).filter(([d]) => d >= now.date).sort());
    // Повний графік за останні 14 днів для сайту (GET /schedule).
    const full = { ...((state && state.full) || {}) };
    for (const [d, day] of Object.entries(fresh)) full[d] = { date: d, asOf: day.asOf || '', groups: day.groups };
    const fullKept = Object.fromEntries(Object.keys(full).sort().slice(-14).map(d => [d, full[d]]));
    const changed = JSON.stringify(keep) !== JSON.stringify(prev) || JSON.stringify(fullKept) !== JSON.stringify(state && state.full);
    if (changed || (state && state.via !== via))
      await env.KV.put('state', JSON.stringify({ days: keep, full: fullKept, via, updatedAt: changed ? new Date().toISOString() : state.updatedAt }));
  }
  const rest = jobs.length ? await deliver(env, jobs) : [];
  if (rest.length || pending.length) await env.KV.put('pending', JSON.stringify(rest));
  // Раз на добу (о 08:00 за Києвом) — скільки підписок на кожну групу. Видно лише в KV власника.
  if (now.min >= 480 && now.min < 485) {
    const counts = {}; for (const s of await listSubs(env.KV)) for (const g of s.groups) counts[g] = (counts[g] || 0) + 1;
    await env.KV.put('stats', JSON.stringify({ date: now.date, counts }));
  }
}

export default {
  fetch: (req, env) => handle(req, env).catch(() => json({ error: 'server error' }, 500)),
  scheduled: (event, env, ctx) => ctx.waitUntil(run(env))
};
