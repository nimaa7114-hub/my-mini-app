# v0.13.0 — Advanced Fiscal, Treasury & NPC Economic Decision System
Layer on top of v0.12.0 (fiscal.js + hooks in economy.js / bank.js / world.js / military.js / economy-ui.js). Old saves load with a neutral fiscal state.
Tuned in this build: structural-balance range of NPC governments (some run surpluses, some are spendthrift) and a political cost for raising a tax far above its starting rate.
Tests (Node, headless): `node tools/headless/fiscal-longrun.js 30` (distribution of treasury coverage, debt/GDP, revenue/GDP, balance, growth, health, crises every 10 years) and `node tools/headless/fiscal-checks.js` (GDP→revenue, tax trade-offs, state revenue, welfare cut, thresholds, big vs small country).
Measured (v0.12.0 without the layer): after 5 years 174 of 193 countries have an empty treasury. With the layer, 30 years: median coverage ≈3.7 months, 95th pct ≈9.8 months, 11 countries near zero, 11 in crisis, GDP×start 0.96…7.3.
