// Povlači UCI bodove (Men Elite, cesta) za sve vozače iz public/data/riders.json
// s UCI DataRide sustava i sprema ih u public/data/results.json.
//
// Okolina:
//   FROM_DATE  početak razdoblja (default 2027-01-01)
//   TO_DATE    kraj razdoblja    (default 2027-12-31)
//   OUT        izlazna datoteka  (default public/data/results.json)
//
// Rezultati se spajaju s već spremljenima (po ResultId) i nikad se ne brišu,
// jer UCI rang lista gleda samo zadnja 52 tjedna pa stari rezultati s vremenom
// nestaju iz API-ja.

import { readFile, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';

const BASE = 'https://dataride.uci.ch/iframe';
const ROAD = 10;
const MEN_ELITE = 22;
const WORLD_RANKING = 1; // "UCI World Ranking", Individual
const UA = 'Mozilla/5.0 (compatible; uci-fantasy/1.0)';

const FROM = process.env.FROM_DATE || '2027-01-01';
const TO = process.env.TO_DATE || '2027-12-31';
const OUT = process.env.OUT || 'public/data/results.json';
const RIDERS = 'public/data/riders.json';

const parseMsDate = (s) => (s ? Number(String(s).match(/-?\d+/)[0]) : null);
const isoDay = (ms) => new Date(ms).toISOString().slice(0, 10);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function call(path, { method = 'GET', params = {} } = {}, tries = 4) {
  const body = new URLSearchParams(params).toString();
  const url = method === 'GET' ? `${BASE}${path}?${body}` : `${BASE}${path}`;
  for (let i = 1; ; i++) {
    try {
      const res = await fetch(url, {
        method,
        headers: {
          'User-Agent': UA,
          ...(method === 'POST' ? { 'Content-Type': 'application/x-www-form-urlencoded' } : {}),
        },
        body: method === 'POST' ? body : undefined,
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.json();
    } catch (e) {
      if (i >= tries) throw new Error(`${path} nije uspio: ${e.message}`);
      await sleep(1000 * i * i);
    }
  }
}

function kendoFilters(filters) {
  const p = {};
  filters.forEach(([field, value], i) => {
    p[`filter[filters][${i}][field]`] = field;
    p[`filter[filters][${i}][value]`] = value;
  });
  return p;
}

// UCI sezone traju otprilike od kraja listopada do kraja listopada, pa razdoblje
// može pokrivati dvije sezone.
async function seasonsFor(from, to) {
  const seasons = await call('/GetDisciplineSeasons/', { params: { disciplineId: ROAD } });
  const f = Date.parse(from), t = Date.parse(to) + 86400000;
  return seasons
    .map((s) => ({ id: s.Id, year: s.Year, start: parseMsDate(s.StartDate), end: parseMsDate(s.EndDate) }))
    .filter((s) => s.start < t && s.end >= f && s.start <= Date.now());
}

async function worldRanking(seasonId) {
  const groups = await call('/RankingsDiscipline/', {
    method: 'POST',
    params: {
      disciplineId: ROAD, take: 40, skip: 0, page: 1, pageSize: 40,
      ...kendoFilters([['RaceTypeId', 0], ['CategoryId', MEN_ELITE], ['SeasonId', seasonId]]),
    },
  });
  for (const g of groups) for (const r of g.Rankings || []) {
    if (r.Id === WORLD_RANKING) return r;
  }
  return null;
}

async function rankingTable(seasonId, momentId) {
  const res = await call('/ObjectRankings/', {
    method: 'POST',
    params: {
      rankingId: WORLD_RANKING, disciplineId: ROAD, rankingTypeId: 1,
      take: 1500, skip: 0, page: 1, pageSize: 1500,
      ...kendoFilters([
        ['RaceTypeId', 0], ['CategoryId', MEN_ELITE], ['SeasonId', seasonId],
        ['MomentId', momentId], ['CountryId', 0], ['IndividualName', ''], ['TeamName', ''],
      ]),
    },
  });
  return res.data || [];
}

async function riderResults(objectId, seasonId, momentId) {
  const res = await call('/IndividualEventRankings/', {
    method: 'POST',
    params: {
      individualId: objectId, rankingId: WORLD_RANKING, momentId, groupId: 1,
      baseRankingTypeId: 1, disciplineSeasonId: seasonId, disciplineId: ROAD,
      categoryId: MEN_ELITE, raceTypeId: 0, countryId: 0, teamId: 0,
      take: 1000, skip: 0, page: 1, pageSize: 1000,
    },
  });
  return res.data || [];
}

async function pool(items, n, fn) {
  const out = [];
  let i = 0;
  await Promise.all(Array.from({ length: n }, async () => {
    while (i < items.length) { const k = i++; out[k] = await fn(items[k]); }
  }));
  return out;
}

async function main() {
  const cfg = JSON.parse(await readFile(RIDERS, 'utf8'));
  const riders = [...cfg.players.flatMap((p) => p.riders), ...(cfg.ghosts || [])];

  const prev = existsSync(OUT) ? JSON.parse(await readFile(OUT, 'utf8')) : null;
  const results = new Map((prev?.results || []).map((r) => [r.id, r]));
  const fromMs = Date.parse(FROM), toMs = Date.parse(TO) + 86400000;

  const seasons = await seasonsFor(FROM, TO);
  console.log(`Razdoblje ${FROM} – ${TO}, UCI sezone: ${seasons.map((s) => s.year).join(', ') || 'nema'}`);

  let computedAt = prev?.rankingComputedAt || null;
  let standings = prev?.ranking || {};

  for (const season of seasons) {
    const wr = await worldRanking(season.id);
    if (!wr) { console.warn(`Sezona ${season.year}: nema rang liste`); continue; }
    const leader = wr.ObjectRankings?.[0];
    const comp = parseMsDate(leader?.ComputationDate);
    console.log(`Sezona ${season.year}: moment ${wr.MomentId}, izračun ${comp ? new Date(comp).toISOString() : '?'}`);

    const lists = await pool(riders, 4, async (r) => {
      const rows = await riderResults(r.uciObjectId, season.id, wr.MomentId);
      return rows.map((x) => ({ x, r }));
    });

    let added = 0;
    for (const { x, r } of lists.flat()) {
      const ms = parseMsDate(x.StartDate);
      if (ms < fromMs || ms >= toMs || x.IsInvalidResult) continue;
      if (!results.has(x.ResultId)) added++;
      results.set(x.ResultId, {
        id: x.ResultId,
        rider: r.uciObjectId,
        date: isoDay(ms),
        competition: x.CompetitionName,
        race: x.RaceName,
        event: x.EventName,
        cls: x.ClassCode,
        rank: x.Rank,
        points: x.Points,
      });
    }
    console.log(`  novih rezultata: ${added}`);

    // Trenutni UCI rang i momčad, samo za prikaz u aplikaciji (najnovija sezona pobjeđuje).
    if (comp && (!computedAt || comp >= Date.parse(computedAt))) {
      computedAt = new Date(comp).toISOString();
      const table = await rankingTable(season.id, wr.MomentId);
      const want = new Set(riders.map((r) => r.uciObjectId));
      standings = {};
      for (const row of table) if (want.has(row.ObjectId)) {
        standings[row.ObjectId] = { rank: row.Rank, points: row.Points, team: row.TeamName, teamCode: row.TeamCode };
      }
    }
  }

  const sorted = [...results.values()].sort((a, b) => a.date.localeCompare(b.date) || a.id - b.id);
  const data = {
    from: FROM,
    to: TO,
    fetchedAt: new Date().toISOString(),
    rankingComputedAt: computedAt,
    ranking: standings,
    results: sorted,
  };
  const json = JSON.stringify(data);
  // Ne mijenjaj datoteku ako se ništa osim vremena dohvata nije promijenilo.
  if (prev) {
    const same = JSON.stringify({ ...prev, fetchedAt: data.fetchedAt }) === json;
    if (same) { console.log('Nema promjena.'); return; }
  }
  await writeFile(OUT, json);
  console.log(`Spremljeno ${sorted.length} rezultata u ${OUT}`);
}

main().catch((e) => { console.error(e); process.exit(1); });
