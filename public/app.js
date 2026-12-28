// UCI Fantasy: cijela aplikacija u jednoj datoteci, bez build koraka.

const $view = document.getElementById('view');
const DAY = 86400000;
const S = { cfg: null, data: null, demo: false, m: null, feedDays: 12 };

// ---------- pomoćne ----------
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = (n) => Math.round(n).toLocaleString('hr-HR');
const fmt2 = (n) => n.toLocaleString('hr-HR', { maximumFractionDigits: 2 });
const ms = (iso) => Date.parse(iso + 'T00:00:00Z');
const dLong = (iso) => new Date(ms(iso)).toLocaleDateString('hr-HR', { day: 'numeric', month: 'long', timeZone: 'UTC' });
const dShort = (iso) => new Date(ms(iso)).toLocaleDateString('hr-HR', { day: 'numeric', month: 'numeric', timeZone: 'UTC' });
const weekday = (iso) => new Date(ms(iso)).toLocaleDateString('hr-HR', { weekday: 'long', timeZone: 'UTC' });
const MONTHS = ['sij', 'velj', 'ožu', 'tra', 'svi', 'lip', 'srp', 'kol', 'ruj', 'lis', 'stu', 'pro'];
const MONTHS_LONG = ['Siječanj', 'Veljača', 'Ožujak', 'Travanj', 'Svibanj', 'Lipanj', 'Srpanj', 'Kolovoz', 'Rujan', 'Listopad', 'Studeni', 'Prosinac'];
const flag = (iso) => (iso && iso.length === 2 ? String.fromCodePoint(...[...iso.toUpperCase()].map((c) => 127397 + c.charCodeAt(0))) : '');
const sum = (arr, f = (x) => x) => arr.reduce((s, x) => s + f(x), 0);
const groupBy = (arr, key) => arr.reduce((m, x) => { const k = key(x); (m.get(k) || m.set(k, []).get(k)).push(x); return m; }, new Map());
const plural = (n, one, few, many) => { const a = n % 10, b = n % 100; return a === 1 && b !== 11 ? one : a >= 2 && a <= 4 && (b < 12 || b > 14) ? few : many; };

function kind(cls) {
  if (cls.startsWith('1.')) return 'jednodnevne';
  if (cls.startsWith('2.')) return 'etapne';
  return 'prvenstva';
}
const KIND_LABEL = { jednodnevne: 'Jednodnevne utrke', etapne: 'Etapne utrke', prvenstva: 'Prvenstva' };

function label(r) {
  const stage = (r.race || '').replace(/^Stage (\d+)$/, '$1. etapa').replace(/^Prologue$/i, 'Prolog');
  switch (r.event) {
    case 'Stage Classification': return stage;
    case 'Stage General Classification': return `${stage} · vodstvo u ukupnom poretku`;
    case 'Points Classification': return 'Bodovna klasifikacija';
    case 'Mountain Classification': return 'Brdska klasifikacija';
    case 'General Classification':
      if (r.cls.startsWith('2.')) return 'Ukupni poredak';
      if (/time trial/i.test(r.race)) return 'Kronometar';
      if (/road race/i.test(r.race)) return 'Cestovna utrka';
      return '';
    default: return r.event || r.race;
  }
}
const place = (r) => (r.event === 'Stage General Classification' ? '' : `${r.rank}. mjesto`);
const what = (r) => [label(r), place(r)].filter(Boolean).join(', ');
const isWin = (r) => r.rank === 1 && r.event !== 'Stage General Classification';

// ---------- izračun ----------
function model(cfg, data) {
  const players = cfg.players.map((p, i) => ({ ...p, i, cls: `p${i + 1}` }));
  const owner = new Map();
  const riders = new Map();
  players.forEach((p) => p.riders.forEach((r) => { owner.set(r.uciObjectId, p.i); riders.set(r.uciObjectId, r); }));
  (cfg.ghosts || []).forEach((r) => riders.set(r.uciObjectId, { ...r, ghost: true }));

  const all = data.results.map((r) => ({ ...r, competition: r.competition.trim() }));
  const results = all.filter((r) => owner.has(r.rider));
  const riderTotal = new Map();
  for (const r of all) riderTotal.set(r.rider, (riderTotal.get(r.rider) || 0) + r.points);
  const total = players.map((p) => sum(p.riders, (r) => riderTotal.get(r.uciObjectId) || 0));

  // dnevni zbroj i kumulativ
  const days = [...new Set(results.map((r) => r.date))].sort();
  const daily = new Map(days.map((d) => [d, players.map(() => 0)]));
  for (const r of results) daily.get(r.date)[owner.get(r.rider)] += r.points;
  const cum = [];
  let run = players.map(() => 0);
  let leader = -1;
  const leadChanges = [];
  let biggestDay = null;
  for (const d of days) {
    const dd = daily.get(d);
    run = run.map((v, i) => v + dd[i]);
    cum.push({ date: d, v: run.slice() });
    const max = Math.max(...run);
    const top = run.indexOf(max);
    if (leader === -1) leader = top;
    else if (run[leader] < max) { leadChanges.push({ date: d, from: leader, to: top, gap: max - run[leader] }); leader = top; }
    dd.forEach((v, i) => { if (!biggestDay || v > biggestDay.points) biggestDay = { date: d, player: i, points: v }; });
  }

  // "danas": u demo načinu zadnji dan s rezultatima
  const lastDate = days.at(-1) || null;
  const nowMs = S.demo && lastDate ? ms(lastDate) + DAY : Date.now();
  const week = players.map(() => 0);
  for (const r of results) if (ms(r.date) > nowMs - 7 * DAY - DAY) week[owner.get(r.rider)] += r.points;

  const months = new Map();
  for (const r of results) {
    const m = Number(r.date.slice(5, 7)) - 1;
    if (!months.has(m)) months.set(m, players.map(() => 0));
    months.get(m)[owner.get(r.rider)] += r.points;
  }
  const curMonth = new Date(nowMs - DAY).getUTCMonth();
  const curYear = new Date(nowMs - DAY).getUTCFullYear();
  const seasonYear = Number(data.from.slice(0, 4));
  const trophies = players.map(() => 0);
  for (const [m, v] of months) {
    const finished = curYear > seasonYear || m < curMonth;
    if (finished) trophies[v.indexOf(Math.max(...v))]++;
  }

  const kinds = { jednodnevne: players.map(() => 0), etapne: players.map(() => 0), prvenstva: players.map(() => 0) };
  for (const r of results) kinds[kind(r.cls)][owner.get(r.rider)] += r.points;

  const wins = players.map(() => 0);
  for (const r of results) if (isWin(r)) wins[owner.get(r.rider)]++;

  const order = players.map((p) => p.i).sort((a, b) => total[b] - total[a]);
  const mvp = players.map((p) => [...p.riders].sort((a, b) => (riderTotal.get(b.uciObjectId) || 0) - (riderTotal.get(a.uciObjectId) || 0))[0]);

  return { players, owner, riders, all, results, riderTotal, total, days, cum, leadChanges, biggestDay, lastDate, nowMs, week, months, trophies, kinds, wins, order, mvp };
}

// ---------- podaci ----------
async function load() {
  S.demo = new URLSearchParams(location.search).has('demo') || localStorage.getItem('demo') === '1';
  const file = S.demo ? 'data/demo-2026.json' : 'data/results.json';
  const [cfg, data] = await Promise.all([
    fetch('data/riders.json', { cache: 'no-cache' }).then((r) => r.json()),
    fetch(file, { cache: 'no-cache' }).then((r) => r.json()),
  ]);
  S.cfg = cfg; S.data = data; S.m = model(cfg, data);
  const year = data.from.slice(0, 4);
  document.getElementById('title').textContent = S.demo ? `UCI Fantasy · demo ${year}` : `UCI Fantasy ${year}`;
  document.title = S.demo ? `UCI Fantasy demo ${year}` : `UCI Fantasy ${year}`;
  const upd = data.rankingComputedAt ? new Date(data.rankingComputedAt) : null;
  document.getElementById('upd').innerHTML = upd ? `UCI izračun<br>${upd.toLocaleDateString('hr-HR')}` : '';
}

function setDemo(on) {
  localStorage.setItem('demo', on ? '1' : '0');
  const u = new URL(location.href); u.searchParams.delete('demo');
  history.replaceState(null, '', u);
  S.feedDays = 12;
  load().then(route);
}
window.setDemo = setDemo;

function demoBanner() {
  if (S.demo) {
    return `<div class="banner"><span>🧪 <b>Demo:</b> stvarni UCI bodovi iz 2026. za vaše vozače, da se vidi kako će aplikacija izgledati tijekom sezone.</span><button onclick="setDemo(false)">Natrag na 2027.</button></div>`;
  }
  return '';
}

// ---------- komponente ----------
const pdot = (p) => `<span class="dot ${p.cls}"></span>`;
const riderLink = (id) => `#/vozac/${id}`;

function teamCards(m) {
  const lead = m.total[m.order[0]];
  const medals = ['🥇', '🥈', '🥉'];
  return `<div class="standings">${m.order.map((i, k) => {
    const p = m.players[i];
    const mvp = m.mvp[i];
    const mvpPts = m.riderTotal.get(mvp.uciObjectId) || 0;
    return `<a class="card team-card ${p.cls}" href="#/momcad/${i}">
      <div class="place">${m.results.length ? medals[k] || k + 1 : '🚲'}</div>
      <div class="name">${esc(p.name)}</div>
      <div class="total num">${fmt(m.total[i])}</div>
      <div class="meta">${m.wins[i]} ${plural(m.wins[i], 'pobjeda', 'pobjede', 'pobjeda')}${m.trophies[i] ? ` · ${'🏆'.repeat(m.trophies[i])}` : ''}</div>
      <div class="gap num">${!m.results.length ? '' : k === 0 ? 'vodi' : `−${fmt(lead - m.total[i])}`}</div>
      <div class="row3">
        <span>${!m.results.length ? `${p.riders.length} vozača spremno` : m.week[i] > 0 ? `<span class="up">+${fmt(m.week[i])}</span> zadnjih 7 dana` : 'bez bodova zadnjih 7 dana'}</span>
        ${mvpPts > 0 ? `<span>⭐ ${esc(mvp.name)} ${fmt(mvpPts)}</span>` : ''}
      </div>
    </a>`;
  }).join('')}</div>`;
}

function tiles(m) {
  const top = [...m.owner.keys()].sort((a, b) => (m.riderTotal.get(b) || 0) - (m.riderTotal.get(a) || 0))[0];
  const topR = m.riders.get(top);
  const bd = m.biggestDay;
  const winsAll = sum(m.wins);
  return `<div class="tiles">
    <div class="card tile"><div class="label">Promjene vodstva</div><div class="value num">${m.leadChanges.length}</div>
      <div class="sub">${m.leadChanges.length ? `zadnja ${dLong(m.leadChanges.at(-1).date)}` : '—'}</div></div>
    <a class="card tile" href="${riderLink(top)}" style="text-decoration:none"><div class="label">MVP lige</div><div class="value" style="font-size:17px">${esc(topR.name)}</div>
      <div class="sub">${pdot(m.players[m.owner.get(top)])} ${fmt(m.riderTotal.get(top) || 0)} bodova</div></a>
    <div class="card tile"><div class="label">Najveći dan</div><div class="value num">${bd ? fmt(bd.points) : '—'}</div>
      <div class="sub">${bd ? `${pdot(m.players[bd.player])} ${esc(m.players[bd.player].name)}, ${dLong(bd.date)}` : ''}</div></div>
    <div class="card tile"><div class="label">Pobjede ukupno</div><div class="value num">${winsAll}</div>
      <div class="sub">${m.players.map((p) => `${pdot(p)} ${m.wins[p.i]}`).join(' &nbsp;')}</div></div>
  </div>`;
}

function pogacar(m) {
  const g = (S.cfg.ghosts || [])[0];
  if (!g) return '';
  const pts = m.riderTotal.get(g.uciObjectId) || 0;
  if (!pts) return '';
  // Što da je zadnjeplasirani uzeo Pogačara umjesto svog najslabijeg vozača?
  const last = m.order.at(-1);
  const p = m.players[last];
  const worst = [...p.riders].sort((a, b) => (m.riderTotal.get(a.uciObjectId) || 0) - (m.riderTotal.get(b.uciObjectId) || 0))[0];
  const alt = m.total[last] - (m.riderTotal.get(worst.uciObjectId) || 0) + pts;
  const altPlace = 1 + m.order.filter((i) => i !== last && m.total[i] > alt).length;
  const ownTop = sum(m.players.map((pl) => m.riderTotal.get(m.mvp[pl.i].uciObjectId) || 0)) / m.players.length;
  return `<a class="card ghost" href="${riderLink(g.uciObjectId)}" style="text-decoration:none">
    <div class="big">👻</div>
    <div><b>Pogačar indeks:</b> ${fmt(pts)} bodova. Nitko ga nije uzeo.
    <div class="small muted">Da je ${esc(p.name)} uzeo Pogačara umjesto svog najslabijeg vozača (${esc(worst.name)}), imao bi ${fmt(alt)} bodova i bio ${altPlace}. ${pts > ownTop ? 'Sam skuplja više od prosječnog MVP-a momčadi.' : ''}</div></div>
  </a>`;
}

function emptySeason() {
  const start = ms(S.data.from);
  const days = Math.ceil((start - Date.now()) / DAY);
  return `<div class="card empty">
    ${days > 0 ? `<div class="big num">${days}</div><div>${plural(days, 'dan', 'dana', 'dana')} do početka sezone ${S.data.from.slice(0, 4)}.</div>`
      : `<div class="big">⏳</div><div>Sezona je počela, čekamo prve UCI bodove.</div>`}
    <p class="small muted">Bodovi se broje od ${dLong(S.data.from)} ${S.data.from.slice(0, 4)}. i povlače se automatski s UCI-ja svaku noć.</p>
    <button class="btn primary" onclick="setDemo(true)">Pogledaj demo s bodovima iz 2026.</button>
  </div>`;
}

// ---------- graf ----------
function chartHTML() {
  return `<div class="card chart-wrap">
    <div class="legend">${S.m.players.map((p) => `<span>${pdot(p)} ${esc(p.name)}</span>`).join('')}</div>
    <div class="chart" id="chart"></div>
    <div class="tooltip" id="tip"></div>
  </div>`;
}

function drawChart() {
  const el = document.getElementById('chart');
  if (!el) return;
  const m = S.m;
  if (!m.cum.length) { el.innerHTML = '<p class="muted small">Graf se pojavljuje s prvim bodovima.</p>'; return; }
  const W = Math.max(300, el.clientWidth), H = Math.round(Math.min(360, Math.max(220, W * 0.55)));
  const padL = 44, padR = 92, padT = 10, padB = 24;
  const x0 = ms(S.data.from);
  const lastMs = ms(m.lastDate);
  const x1 = Math.min(ms(S.data.to), Math.max(lastMs, S.demo ? lastMs : Date.now())) + DAY;
  const ymaxRaw = Math.max(...m.total, 1);
  const step = niceStep(ymaxRaw / 4);
  const ymax = Math.ceil(ymaxRaw / step) * step;
  const X = (t) => padL + ((t - x0) / (x1 - x0)) * (W - padL - padR);
  const Y = (v) => padT + (1 - v / ymax) * (H - padT - padB);

  let g = '';
  for (let v = 0; v <= ymax; v += step) {
    g += `<line x1="${padL}" x2="${W - padR}" y1="${Y(v)}" y2="${Y(v)}"/>`;
  }
  let yl = '';
  for (let v = 0; v <= ymax; v += step) yl += `<text x="${padL - 6}" y="${Y(v) + 4}" text-anchor="end" class="num">${v >= 1000 ? `${v / 1000}k` : v}</text>`;
  let xl = '';
  const d0 = new Date(x0);
  for (let k = 0; k < 13; k++) {
    const t = Date.UTC(d0.getUTCFullYear(), k, 1);
    if (t < x0 || t > x1) continue;
    const span = (x1 - x0) / DAY;
    if (span > 200 && k % 2) continue;
    xl += `<text x="${X(t)}" y="${H - 6}" text-anchor="middle">${MONTHS[k]}</text>`;
  }

  // stepenaste linije
  const paths = m.players.map((p) => {
    let d = `M${X(x0)},${Y(0)}`;
    let prev = 0;
    for (const c of m.cum) {
      const x = X(ms(c.date));
      d += `H${x}V${Y(c.v[p.i])}`;
      prev = c.v[p.i];
    }
    d += `H${X(x1 - DAY)}`;
    return `<path class="series" style="stroke:var(--${p.cls})" d="${d}"/>`;
  }).join('');

  // oznake na kraju linija, razmaknute da se ne preklapaju
  const ends = m.players.map((p) => ({ p, y: Y(m.total[p.i]) })).sort((a, b) => a.y - b.y);
  for (let k = 1; k < ends.length; k++) if (ends[k].y - ends[k - 1].y < 15) ends[k].y = ends[k - 1].y + 15;
  const endX = X(x1 - DAY);
  const labels = ends.map(({ p, y }) => `<circle cx="${endX}" cy="${Y(m.total[p.i])}" r="4" style="fill:var(--${p.cls})" stroke="var(--surface)" stroke-width="2"/>
    <text class="endlabel" x="${endX + 8}" y="${y + 4}">${esc(p.name)} ${fmt(m.total[p.i])}</text>`).join('');

  el.innerHTML = `<svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="Kumulativni bodovi kroz sezonu">
    <g class="grid">${g}</g>
    <g class="axis"><line x1="${padL}" x2="${W - padR}" y1="${Y(0)}" y2="${Y(0)}"/></g>
    ${yl}${xl}${paths}${labels}
    <g id="hover" style="display:none"><line class="cross" y1="${padT}" y2="${H - padB}"/>${m.players.map((p) => `<circle r="5" style="fill:var(--${p.cls})" stroke="var(--surface)" stroke-width="2"/>`).join('')}</g>
    <rect x="${padL}" y="0" width="${W - padL - padR}" height="${H}" fill="transparent" id="hit"/>
  </svg>`;

  const svg = el.querySelector('svg');
  const hover = svg.querySelector('#hover');
  const tip = document.getElementById('tip');
  const hit = svg.querySelector('#hit');
  const move = (ev) => {
    const rect = svg.getBoundingClientRect();
    const px = ((ev.clientX - rect.left) / rect.width) * W;
    const t = x0 + ((px - padL) / (W - padL - padR)) * (x1 - x0);
    // zadnji dan s rezultatom <= t
    let lo = 0, hi = m.cum.length - 1, idx = -1;
    while (lo <= hi) { const mid = (lo + hi) >> 1; if (ms(m.cum[mid].date) <= t) { idx = mid; lo = mid + 1; } else hi = mid - 1; }
    const v = idx >= 0 ? m.cum[idx].v : m.players.map(() => 0);
    const day = new Date(Math.min(t, x1 - DAY)).toISOString().slice(0, 10);
    const cx = X(ms(day));
    hover.style.display = '';
    hover.querySelector('line').setAttribute('x1', cx);
    hover.querySelector('line').setAttribute('x2', cx);
    hover.querySelectorAll('circle').forEach((c, i) => { c.setAttribute('cx', cx); c.setAttribute('cy', Y(v[i])); });
    const rows = m.players.map((p) => ({ p, v: v[p.i] })).sort((a, b) => b.v - a.v);
    const dd = idx >= 0 && m.cum[idx].date === day ? m.cum[idx] : null;
    const prev = dd && idx > 0 ? m.cum[idx - 1].v : m.players.map(() => 0);
    tip.innerHTML = `<div class="t">${dLong(day)}</div>${rows.map(({ p, v: val }) => `<div class="r"><span>${pdot(p)} ${esc(p.name)}</span><span class="num"><b>${fmt(val)}</b>${dd && val - prev[p.i] > 0 ? ` <span class="up">+${fmt(val - prev[p.i])}</span>` : ''}</span></div>`).join('')}`;
    tip.style.display = 'block';
    const wrap = el.parentElement.getBoundingClientRect();
    const left = ev.clientX - wrap.left;
    tip.style.left = `${Math.min(Math.max(8, left + 14), wrap.width - tip.offsetWidth - 8)}px`;
    tip.style.top = `${40}px`;
    if (left + 14 + tip.offsetWidth > wrap.width - 8) tip.style.left = `${Math.max(8, left - tip.offsetWidth - 14)}px`;
  };
  const leave = () => { hover.style.display = 'none'; tip.style.display = 'none'; };
  hit.addEventListener('pointermove', move);
  hit.addEventListener('pointerdown', move);
  hit.addEventListener('pointerleave', leave);
}

function niceStep(raw) {
  const p = 10 ** Math.floor(Math.log10(raw || 1));
  const n = raw / p;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * p;
}

// ---------- pogledi ----------
function viewHome() {
  const m = S.m;
  const empty = !m.results.length;
  return `${demoBanner()}
    <section>${teamCards(m)}</section>
    ${empty ? emptySeason() : `
      <section>${tiles(m)}</section>
      <section>${pogacar(m)}</section>
      <h2>Zadnje s utrka</h2>
      ${feedHTML(3, false)}
      <p style="text-align:center"><a class="btn" href="#/novosti" style="text-decoration:none">Sve novosti</a></p>`}
  `;
}

function viewSezona() {
  const m = S.m;
  if (!m.results.length) return `${demoBanner()}${emptySeason()}`;
  const kindRows = Object.entries(m.kinds).map(([k, v]) => {
    const max = Math.max(...v, 1);
    return `<div style="margin-bottom:10px"><div class="small" style="font-weight:600">${KIND_LABEL[k]}</div>
      ${m.players.map((p) => `<div class="bar-row ${p.cls}"><span>${esc(p.name)}</span><div class="track"><div class="fill" style="width:${(v[p.i] / max) * 100}%"></div></div><span class="num" style="text-align:right">${fmt(v[p.i])}</span></div>`).join('')}</div>`;
  }).join('');
  const months = [...m.months.keys()].sort((a, b) => a - b);
  const curYear = new Date(m.nowMs - DAY).getUTCFullYear(), curMonth = new Date(m.nowMs - DAY).getUTCMonth();
  const monthRows = months.map((mo) => {
    const v = m.months.get(mo);
    const best = v.indexOf(Math.max(...v));
    const done = curYear > Number(S.data.from.slice(0, 4)) || mo < curMonth;
    return `<tr><td>${MONTHS_LONG[mo]}${done ? '' : ' <span class="muted small">(u tijeku)</span>'}</td>${m.players.map((p) => `<td class="num ${p.i === best ? 'win' : ''}">${p.i === best && done ? '🏆 ' : ''}${fmt(v[p.i])}</td>`).join('')}</tr>`;
  }).join('');
  const top = [...m.owner.keys()].map((id) => ({ id, pts: m.riderTotal.get(id) || 0 })).sort((a, b) => b.pts - a.pts).slice(0, 10);
  return `${demoBanner()}
    <h2>Utrka sezone</h2>
    ${chartHTML()}
    <h2>Po vrsti utrke</h2>
    <div class="card bars">${kindRows}</div>
    <h2>Mjesečni pobjednici</h2>
    <div class="card scroll-x"><table><thead><tr><th>Mjesec</th>${m.players.map((p) => `<th>${pdot(p)} ${esc(p.name)}</th>`).join('')}</tr></thead><tbody>${monthRows}</tbody>
      <tfoot><tr><td><b>Trofeji</b></td>${m.players.map((p) => `<td class="num"><b>${m.trophies[p.i]}</b></td>`).join('')}</tr></tfoot></table></div>
    <h2>Top 10 vozača lige</h2>
    <div class="card">${top.map((t, k) => riderRow(t.id, k + 1, null)).join('')}</div>
    <h2>Promjene vodstva</h2>
    <div class="card">${m.leadChanges.length ? m.leadChanges.map((c) => `<div class="res"><span class="dot ${m.players[c.to].cls}"></span><span><b>${esc(m.players[c.to].name)}</b> preuzima vodstvo od ${esc(m.players[c.from].name)}</span><span class="muted small">${dLong(c.date)}</span></div>`).join('') : '<p class="muted small">Još nije bilo promjene vodstva.</p>'}</div>
  `;
}

function feedHTML(maxDays, withLeadChanges = true) {
  const m = S.m;
  const byDay = groupBy([...m.results].reverse(), (r) => r.date);
  const changes = new Map(m.leadChanges.map((c) => [c.date, c]));
  const days = [...byDay.keys()].slice(0, maxDays);
  return days.map((d) => {
    const lc = withLeadChanges && changes.get(d);
    const races = groupBy(byDay.get(d), (r) => r.competition);
    return `<div class="day">${weekday(d)}, ${dLong(d)}</div>
      ${lc ? `<div class="lead-change ${m.players[lc.to].cls}">🔁 ${esc(m.players[lc.to].name)} preuzima vodstvo od ${esc(m.players[lc.from].name)}!</div>` : ''}
      ${[...races].map(([comp, rs]) => raceCard(comp, rs)).join('')}`;
  }).join('') || '<p class="muted">Još nema rezultata.</p>';
}

function raceCard(comp, rs) {
  const m = S.m;
  const per = m.players.map((p) => ({ p, v: sum(rs.filter((r) => m.owner.get(r.rider) === p.i), (r) => r.points) })).filter((x) => x.v > 0).sort((a, b) => b.v - a.v);
  const sorted = [...rs].sort((a, b) => b.points - a.points);
  return `<div class="card race">
    <div class="race-h"><span class="n">${esc(comp)}</span><span class="cls">${esc(rs[0].cls)}</span></div>
    <div class="chips">${per.map(({ p, v }) => `<span class="chip">${pdot(p)} ${esc(p.name)} <b class="num">+${fmt(v)}</b></span>`).join('')}</div>
    ${sorted.map((r) => {
      const p = m.players[m.owner.get(r.rider)];
      const rd = m.riders.get(r.rider);
      return `<a class="res" href="${riderLink(r.rider)}" style="text-decoration:none"><span class="dot ${p.cls}"></span>
        <span>${isWin(r) ? '🥇 ' : ''}<b>${esc(rd.name)}</b> <span class="what">· ${esc(what(r))}</span></span>
        <span class="pts num">+${fmt2(r.points)}</span></a>`;
    }).join('')}
  </div>`;
}

function viewNovosti() {
  const m = S.m;
  if (!m.results.length) return `${demoBanner()}${emptySeason()}`;
  const totalDays = new Set(m.results.map((r) => r.date)).size;
  return `${demoBanner()}${feedHTML(S.feedDays)}
    ${S.feedDays < totalDays ? `<p style="text-align:center"><button class="btn" onclick="moreFeed()">Prikaži starije</button></p>` : ''}`;
}
window.moreFeed = () => { const y = scrollY; S.feedDays += 15; route(); scrollTo(0, y); };

function riderRow(id, idx, maxPts) {
  const m = S.m;
  const r = m.riders.get(id);
  const pts = m.riderTotal.get(id) || 0;
  const pi = m.owner.get(id);
  const p = pi != null ? m.players[pi] : null;
  const rs = m.all.filter((x) => x.rider === id);
  const w = rs.filter(isWin).length;
  const uci = S.data.ranking?.[id];
  return `<a class="rider ${p ? p.cls : ''}" href="${riderLink(id)}">
    <span class="i">${idx}</span>
    <span class="nm">${flag(r.nation)} ${esc(r.name)}${maxPts == null && p ? ` <span class="muted small">· ${esc(p.name)}</span>` : ''}</span>
    <span class="pt num">${fmt(pts)}</span>
    <span class="sub">
      ${maxPts != null ? `<span class="share"><i style="width:${maxPts ? (pts / maxPts) * 100 : 0}%"></i></span>` : ''}
      <span>${esc(uci?.teamCode || r.teamCode || '')}</span>
      ${rs.length ? `<span>${rs.length} ${plural(rs.length, 'rezultat', 'rezultata', 'rezultata')}${w ? `, ${w} 🥇` : ''}</span>` : '<span>bez bodova</span>'}
    </span>
  </a>`;
}

function viewMomcad(i) {
  const m = S.m;
  i = Number.isFinite(i) && m.players[i] ? i : m.order[0];
  const p = m.players[i];
  const rs = [...p.riders].sort((a, b) => (m.riderTotal.get(b.uciObjectId) || 0) - (m.riderTotal.get(a.uciObjectId) || 0));
  const max = m.riderTotal.get(rs[0].uciObjectId) || 0;
  const place = m.order.indexOf(i) + 1;
  return `${demoBanner()}
    <div class="seg">${m.players.map((pl) => `<a href="#/momcad/${pl.i}" class="${pl.i === i ? 'on' : ''}">${pdot(pl)} ${esc(pl.name)}</a>`).join('')}</div>
    <div class="card ${p.cls}">
      <div class="rider-head"><div><h3>${esc(p.name)}</h3><div class="muted small">${place}. mjesto · ${m.wins[i]} ${plural(m.wins[i], 'pobjeda', 'pobjede', 'pobjeda')} · ${rs.filter((r) => (m.riderTotal.get(r.uciObjectId) || 0) > 0).length}/15 vozača s bodovima</div></div>
      <div style="text-align:right"><div style="font-size:26px;font-weight:800" class="num">${fmt(m.total[i])}</div><div class="small muted">bodova</div></div></div>
    </div>
    <h2>Vozači</h2>
    <div class="card">${rs.map((r, k) => riderRow(r.uciObjectId, k + 1, max)).join('')}</div>`;
}

function viewVozac(id) {
  const m = S.m;
  const r = m.riders.get(id);
  if (!r) return '<p>Nepoznat vozač.</p>';
  const pi = m.owner.get(id);
  const p = pi != null ? m.players[pi] : null;
  const rs = m.all.filter((x) => x.rider === id).reverse();
  const pts = m.riderTotal.get(id) || 0;
  const uci = S.data.ranking?.[id];
  const comps = groupBy(rs, (x) => `${x.competition}|${x.date.slice(0, 7)}`);
  return `${demoBanner()}
    <a class="back" href="${p ? `#/momcad/${p.i}` : '#/'}">‹ ${p ? esc(p.name) : 'Natrag'}</a>
    <div class="card ${p ? p.cls : ''}">
      <div class="rider-head"><div><h3>${flag(r.nation)} ${esc(r.name)}</h3>
        <div class="muted small">${esc(uci?.team || r.team || '')}</div>
        <div class="small" style="margin-top:6px">${p ? `${pdot(p)} momčad <b>${esc(p.name)}</b>` : '👻 nije ni u čijoj momčadi'}</div>
        ${uci ? `<div class="small muted">UCI rang (zadnjih 52 tjedna): ${uci.rank}. · ${fmt(uci.points)}</div>` : ''}</div>
        <div style="text-align:right"><div style="font-size:26px;font-weight:800" class="num">${fmt(pts)}</div><div class="small muted">bodova ${S.data.from.slice(0, 4)}.</div></div></div>
    </div>
    <h2>Rezultati</h2>
    ${rs.length ? [...comps].map(([key, list]) => `<div class="card race">
      <div class="race-h"><span class="n">${esc(list[0].competition)}</span><span class="num" style="font-weight:700">+${fmt2(sum(list, (x) => x.points))}</span></div>
      <div class="small muted" style="margin-bottom:4px">${list.length > 1 ? `${dShort(list.at(-1).date)} – ${dShort(list[0].date)}` : dLong(list[0].date)} · ${esc(list[0].cls)}</div>
      ${list.map((x) => `<div class="res"><span></span><span>${isWin(x) ? '🥇 ' : ''}${esc(what(x))}</span><span class="num">+${fmt2(x.points)}</span></div>`).join('')}
    </div>`).join('') : '<div class="card muted">Još nema bodova.</div>'}`;
}

// ---------- router ----------
function route() {
  if (!S.m) return;
  const [, a, b] = location.hash.replace(/^#/, '').split('/');
  let html, tab = 'home';
  if (a === 'sezona') { html = viewSezona(); tab = 'sezona'; }
  else if (a === 'novosti') { html = viewNovosti(); tab = 'novosti'; }
  else if (a === 'momcad') { html = viewMomcad(b === undefined ? NaN : Number(b)); tab = 'momcad'; }
  else if (a === 'vozac') { html = viewVozac(Number(b)); tab = 'momcad'; }
  else html = viewHome();
  $view.innerHTML = html;
  document.querySelectorAll('#tabs a').forEach((x) => x.classList.toggle('on', x.dataset.tab === tab));
  if (tab === 'sezona') drawChart();
}

let lastHash = location.hash;
addEventListener('hashchange', () => {
  route();
  if (location.hash !== lastHash) scrollTo(0, 0);
  lastHash = location.hash;
});
let rt;
addEventListener('resize', () => { clearTimeout(rt); rt = setTimeout(drawChart, 150); });

load().then(route).catch((e) => {
  console.error(e);
  $view.innerHTML = `<div class="card">Ne mogu učitati podatke. ${esc(e.message)}</div>`;
});

if ('serviceWorker' in navigator && location.protocol === 'https:') {
  navigator.serviceWorker.register('sw.js');
}
