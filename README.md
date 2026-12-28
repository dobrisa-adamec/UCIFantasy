# UCIFantasy
praćenje rezultata po timovima izabranih biciklista

Grgur, Dodo i Martin izabrali su po 15 biciklista. Pobjeđuje onaj čiji vozači u 2027. skupe najviše UCI bodova (Men Elite, cesta).

## Kako radi

- **Izvor bodova:** UCI DataRide (`dataride.uci.ch`), isti podaci kao rang liste na uci.org. Za svakog vozača povlači se popis rezultata koji su donijeli bodove: utrka, datum, plasman i bodovi.
- **Razdoblje:** 1. 1. – 31. 12. 2027. Ne koristi se UCI rang lista jer ona zbraja zadnja 52 tjedna.
- **Automatika:** GitHub Actions dvaput dnevno pokreće `scripts/fetch.mjs`, sprema `public/data/results.json` i objavljuje aplikaciju na GitHub Pages. UCI preračunava bodove otprilike jednom tjedno, pa novi bodovi kasne do nekoliko dana.
- **Aplikacija:** statična PWA u `public/` (HTML, CSS i JS bez build koraka). Može se dodati na početni zaslon mobitela.

## Datoteke

| Datoteka | Što je |
|---|---|
| `data/players.xlsx` | izvorni odabir vozača |
| `public/data/riders.json` | momčadi i UCI ID-jevi vozača; ovdje se mijenja sastav momčadi |
| `public/data/results.json` | bodovi za 2027., puni ih skripta |
| `public/data/demo-2026.json` | stvarni bodovi iz 2026., za demo način rada |
| `scripts/fetch.mjs` | skripta koja povlači bodove |

## Lokalno

```sh
node scripts/fetch.mjs                      # bodovi za 2027.
FROM_DATE=2026-01-01 TO_DATE=2026-12-31 OUT=public/data/demo-2026.json node scripts/fetch.mjs
cd public && python -m http.server 8000     # http://localhost:8000  (demo: ?demo=1)
```
