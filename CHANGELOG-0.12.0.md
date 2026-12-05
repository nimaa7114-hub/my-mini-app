# v0.12.0 — Major Military Systems & Global Arms Market
New files: data/arms-data.js, defense.js, arms-market.js, arms-ui.js. Changed (small hooks): military.js, military-ui.js, market.js, market-ui.js, diplomacy.js (milOf), diplomacy-data.js (US–China), live.js (news kinds), script.js (save v7), index.html, style.css.
- Generic air defence unchanged (last layer; shared ammo). 9 specialized systems (8 + Arrow 3) data-driven in DEF_SYSTEMS.
- Technology and Inventory are separate; production uses the normal order queue (treasury, iron/oil, months, production lines, radar infrastructure).
- Global Market → Military Equipment: listings, requests, direct offers, weighted world vote through the v0.11.3 Decision Engine, real settlement, NPC supply/demand, news, relations.
- Old v0.11.3 saves load (new fields get defaults; real owners get their starting inventory once).
