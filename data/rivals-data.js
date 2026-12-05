'use strict';
/*
 * Rivals data (v0.9.2): 0–5 REAL geopolitical rivals per country, by country id (same ids as data/countries.js).
 * Editable by hand: add / remove ids in a list. The list of a country is what the country page, the map (orange) and the NPC competition use —
 * there is no second list anywhere else. A country with [] (or missing) has no specific rival: the UI says «رقیب مشخصی وجود ندارد».
 *
 * Basis: current / long-standing hostility, territorial or maritime disputes, regional competition for leadership, arms races,
 * opposing alliances, historical tensions that are still live. Countries that merely have normal relations are NOT listed to fill a quota.
 * The relation is not forced to be mutual (e.g. Cuba lists the US, the US lists its top five).
 * The order inside a list = how important the rival is for that country.
 */
const RIVALS = {
  // ---- great powers
  us: ['cn', 'ru', 'ir', 'kp', 've'],            // strategic competition with China & Russia; Iran, North Korea; Venezuela
  cn: ['us', 'in', 'jp', 'ph', 'vn'],             // US rivalry; border with India; East / South China Sea disputes
  ru: ['us', 'ua', 'gb', 'pl', 'fi'],             // NATO front; war with Ukraine
  gb: ['ru', 'ar'],                               // Russia; Falklands
  fr: ['ru'],
  de: ['ru'],
  // ---- East Asia
  jp: ['cn', 'kp', 'ru', 'kr'],                   // China, North Korea, Kuril islands, Dokdo/Takeshima
  kr: ['kp', 'jp', 'cn'],
  kp: ['kr', 'us', 'jp'],
  ph: ['cn'], vn: ['cn'],                         // South China Sea
  my: ['cn', 'ph'],                               // South China Sea / Sabah
  th: ['kh', 'mm'], kh: ['th'], mm: ['bd'],
  bd: ['mm'],
  au: ['cn'],
  // ---- South Asia
  in: ['pk', 'cn'], pk: ['in', 'af'], af: ['pk'],
  // ---- Middle East
  ir: ['us', 'il', 'sa'],                         // main adversaries of Iran
  il: ['ir', 'lb', 'ye', 'sy', 'ps'],
  sa: ['ir', 'ye', 'ae', 'tr'],                   // Iran; Yemen war; Gulf leadership competition
  ae: ['ir', 'sa'],
  qa: ['sa', 'ae'],                               // 2017–21 blockade
  bh: ['ir'],
  kw: ['iq'], iq: ['tr', 'kw'],
  tr: ['gr', 'cy', 'am', 'il', 'eg'],             // Aegean / Cyprus / Caucasus / East Med
  gr: ['tr'], cy: ['tr'],
  sy: ['il', 'tr'], lb: ['il'], ps: ['il'], ye: ['sa', 'ae'],
  eg: ['et'],                                     // Nile dam (GERD)
  // ---- Caucasus / Central Asia
  az: ['am'], am: ['az', 'tr'], ge: ['ru'],
  uz: ['tj', 'kg'], tj: ['uz', 'kg'], kg: ['tj', 'uz'],       // water and border disputes
  // ---- Eastern Europe
  ua: ['ru', 'by'], by: ['pl', 'lt', 'ua'], pl: ['ru', 'by'], lt: ['ru', 'by'], lv: ['ru'], ee: ['ru'], fi: ['ru'], ro: ['ru'], md: ['ru'],
  hu: ['ua', 'ro'],
  // ---- Balkans / Southern Europe
  rs: ['hr', 'ba'], hr: ['rs'], ba: ['rs'], al: ['rs'],
  es: ['gb', 'ma'],                               // Gibraltar; Ceuta & Melilla
  no: ['ru'], se: ['ru'],
  // ---- North Africa
  dz: ['ma'], ma: ['dz'],
  // ---- Horn / East / Central Africa
  et: ['eg', 'er', 'so'], er: ['et'], so: ['et', 'ke'], ke: ['so'], sd: ['ss', 'et'], ss: ['sd'],
  rw: ['cd', 'ug', 'bi'], cd: ['rw', 'ug'], ug: ['rw', 'cd'], bi: ['rw'],
  ng: ['za', 'cm'], za: ['ng'], cm: ['ng'],       // Africa's largest economies; Bakassi
  gq: ['ga'], ga: ['gq'], cg: ['cd'],
  km: ['fr'], mu: ['gb'],                         // Mayotte; Chagos
  // ---- Americas
  ve: ['gy', 'us', 'co'], gy: ['ve', 'sr'], sr: ['gy'],       // Essequibo; Suriname–Guyana maritime border
  co: ['ve', 'ni'], ni: ['co', 'cr'], cr: ['ni'],
  gt: ['bz'], bz: ['gt'],
  bo: ['cl'], cl: ['bo'], pe: ['cl'],
  br: ['ar'], ar: ['gb', 'br'],
  cu: ['us'],
  ht: ['do'], do: ['ht'],
  ca: ['ru']                                      // Arctic
};
if (typeof module !== 'undefined') module.exports = { RIVALS };
