# v0.14.0 — Social Stability, Strategic Chokepoints, War Influence & Dynamic Peace
Built on v0.13.0. Tests: `node tools/headless/test-*.js` (Node, headless). Real-browser check (Chromium, 390px) was run during development.
- gov.js: collapse = probabilistic outcome of the trend (no timer); armed suppression from riot level 1 with real costs/backlash; Standard health/welfare measured against society's needs.
- military.js: silo capacity 12 → 24 (derived from silo count: all countries/saves migrate by themselves, no missile lost).
- data/countries.js: fallback data layer (kp, va, er, sy, cu, mc), flagged as game estimates; world.js migrates old saves.
- strategy.js + strategy-ui.js: strait control (geography + capability), persuade-to-war, war help requests, NPC wars, relation drift, peace with reparations, global tension. All state lives in gameState.strat (saved).
- Relation scale cap 98 → 100 so the −99.8…−100 band of the spec exists.
