'use strict';
/* =========================================================
 * Diplomacy data (v0.10.2) — EDITABLE. Starting point only: during the game everything changes through the diplomacy engine (diplomacy.js).
 * All numbers are APPROXIMATE game values built from widely known political relations (alliances, disputes, sanctions); they are not
 * official indices. Country ids = ISO-2 lowercase (same as COUNTRIES). Relations are symmetric: a pair is written once.
 * ======================================================= */

// Real alliances / blocs. `alliance: true` = mutual-defence organisation (seeded as a real alliance with obligations); otherwise only a political/economic bloc.
const DIP_BLOCS = {
  nato: { fa: 'ناتو', alliance: true, tie: 22, members: 'us ca gb fr de it es pt nl be lu dk no is pl cz sk hu ro bg gr tr hr si al me mk ee lv lt fi se'.split(' ') },
  eu: { fa: 'اتحادیه اروپا', alliance: false, tie: 16, members: 'at be bg hr cy cz dk ee fi fr de gr hu ie it lv lt lu mt nl pl pt ro sk si es se'.split(' ') },
  gcc: { fa: 'شورای همکاری خلیج فارس', alliance: true, tie: 24, members: 'sa ae qa kw bh om'.split(' ') },
  csto: { fa: 'پیمان امنیت جمعی (CSTO)', alliance: true, tie: 20, members: 'ru by kz kg tj am'.split(' ') },
  usasia: { fa: 'شرکای آسیا–پاسیفیک آمریکا', alliance: false, tie: 12, members: 'us jp kr au nz ph'.split(' ') },
  resist: { fa: 'محور مقاومت', alliance: false, tie: 18, members: 'ir sy lb ye ps iq'.split(' ') },
  brics: { fa: 'بریکس و شرکا', alliance: false, tie: 8, members: 'br ru in cn za eg et ir ae id sa'.split(' ') },
  asean: { fa: 'آسه‌آن', alliance: false, tie: 12, members: 'id my sg th ph vn bn kh la mm'.split(' ') },
  au: { fa: 'اتحادیه آفریقا (هسته)', alliance: false, tie: 6, members: 'dz eg ng za ke et gh tz ma sn ao ug'.split(' ') },
  arab: { fa: 'اتحادیه عرب (هسته)', alliance: false, tie: 8, members: 'sa ae qa kw bh om eg jo ma dz tn iq sy lb ye sd ly ps'.split(' ') }
};

// Wider political camps: same camp +, opposite camps −. Applies only where no explicit pair value exists. Weight = how firmly a country belongs.
const DIP_CAMPS = {
  west: { w: 1, ids: 'us ca gb fr de it es pt nl be lu dk no is pl cz sk hu ro bg gr hr si al me mk ee lv lt fi se at ie cy mt ch au nz jp kr il ua ge md'.split(' ') },
  east: { w: 1, ids: 'cn ru ir kp by sy ve cu ni mm'.split(' ') },
  eastSoft: { w: 0.5, ids: 'la kh kz kg tj uz tm pk er sd bo zw et dz'.split(' ') },
  westSoft: { w: 0.5, ids: 'tr ph th sa ae qa kw bh jo eg ma mx co cl pe ar br tw sg my id in ng ke gh sn'.split(' ') }
};

// Explicit pair relations [a, b, value]: baseline −100…+100 (what the world looks like at the start). Rivals (rivals-data.js) are NOT automatically enemies.
const DIP_PAIRS = [
  ['us','gb',86],['us','ca',90],['us','au',86],['us','jp',84],['us','kr',84],['us','il',78],['us','de',76],['us','fr',68],['us','it',72],['us','pl',76],['us','sa',52],['us','ae',60],
  ['us','qa',56],['us','tr',22],['us','in',46],['us','pk',8],['us','eg',40],['us','ph',72],['us','mx',38],['us','br',30],['us','iq',8],['us','cn',-22],['us','ru',-68],['us','ir',-92],
  ['us','kp',-94],['us','cu',-62],['us','ve',-72],['us','sy',-76],['us','by',-62],['us','nz',80],['us','ua',62],['us','mm',-36],['us','af',-34],['us','ni',-42],['us','tw',0],
  ['cn','ru',76],['cn','kp',66],['cn','ir',56],['cn','pk',82],['cn','in',-34],['cn','jp',-36],['cn','ph',-42],['cn','vn',-8],['cn','au',-30],['cn','kr',2],['cn','by',62],['cn','sa',42],
  ['cn','ve',50],['cn','cu',56],['cn','ru',76],['cn','us',-26],['cn','id',14],['cn','mm',40],['cn','kh',60],['cn','la',58],['cn','za',40],['cn','br',34],['cn','de',20],['cn','ua',-5],
  ['ru','by',86],['ru','ir',56],['ru','kp',62],['ru','sy',56],['ru','in',56],['ru','tr',-4],['ru','ua',-96],['ru','pl',-72],['ru','de',-62],['ru','fr',-56],['ru','gb',-76],['ru','fi',-52],
  ['ru','ee',-62],['ru','lv',-62],['ru','lt',-62],['ru','ge',-52],['ru','kz',62],['ru','am',40],['ru','az',-10],['ru','cu',56],['ru','ve',56],['ru','il',-18],['ru','sa',16],['ru','ro',-45],
  ['ir','il',-95],['ir','sa',-56],['ir','ae',-30],['ir','iq',30],['ir','sy',70],['ir','lb',55],['ir','ye',54],['ir','ps',60],['ir','tr',-10],['ir','az',-20],['ir','pk',14],['ir','af',-14],
  ['ir','bh',-60],['ir','eg',-20],['ir','qa',20],['ir','om',26],['ir','kw',-20],['ir','jo',-30],['ir','ru',56],['ir','cn',56],['ir','gb',-62],['ir','fr',-45],['ir','de',-38],['ir','ca',-70],
  ['il','eg',16],['il','jo',20],['il','ae',30],['il','bh',26],['il','ma',26],['il','sa',4],['il','tr',-46],['il','lb',-86],['il','sy',-82],['il','ye',-82],['il','ps',-90],['il','iq',-60],
  ['il','qa',-20],['il','za',-46],['il','de',50],['il','gb',55],['il','fr',40],['il','in',42],['il','cn',-12],['il','ru',-18],
  ['in','pk',-72],['in','cn',-34],['in','bd',36],['in','np',26],['in','lk',30],['in','fr',60],['in','jp',58],['in','au',54],['in','ru',56],
  ['kr','kp',-90],['kr','jp',26],['kr','cn',2],['kp','jp',-82],['kp','cn',66],['kp','ru',62],['kp','kr',-90],
  ['sa','ae',70],['sa','qa',56],['sa','eg',66],['sa','tr',16],['sa','ye',-62],['sa','ir',-56],['sa','pk',60],['sa','jo',50],['sa','kw',60],['sa','bh',66],
  ['tr','gr',-42],['tr','cy',-46],['tr','am',-46],['tr','az',86],['tr','pk',60],['tr','qa',70],['tr','de',30],['tr','sy',-26],['tr','ly',30],['tr','iq',-8],
  ['gr','cy',76],['az','am',-86],['ge','ru',-52],['ua','pl',66],['ua','us',62],['ua','gb',70],['ua','de',48],['ua','by',-70],['by','pl',-60],['by','lt',-55],['by','ua',-70],
  ['rs','hr',-14],['rs','al',-20],['rs','me',-5],['rs','ru',45],['mk','gr',-6],['pk','af',-26],['pk','in',-72],['et','er',-24],['et','eg',-50],['et','sd',-10],['eg','sd',10],
  ['ss','sd',-30],['rw','cd',-60],['ma','dz',-62],['ma','es',10],['ve','gy',-50],['ve','co',-30],['ar','gb',-24],['ar','cl',10],['co','ve',-30],['ni','us',-42],['jp','ru',-46],['jp','cn',-36],
  ['au','cn',-30],['ph','cn',-42],['vn','cn',-8],['th','kh',-24],['kh','th',-24],['mm','th',-8],['kz','ru',62],['tj','uz',-18],['kg','tj',-40],['uz','tj',-18],['af','us',-34],['cu','us',-62],
  ['de','fr',74],['de','pl',34],['de','ru',-62],['fr','gb',46],['gb','ie',40],['es','ma',10],['it','de',60],['us','mx',38],['ca','mx',48],['br','ar',46],['br','us',30],['cl','pe',-6],['bo','cl',-30]
];

// Sanctions in force at the start. level: limited | broad | severe. domains: trade resources finance market energy industry companies (broad = all). `coalition`: countries that joined (mode full | limited).
const DIP_SANCTIONS = [
  { by: 'us', target: 'ir', level: 'severe', domains: ['trade', 'finance', 'energy', 'companies'], coalition: [['gb', 'limited'], ['ca', 'limited'], ['de', 'limited'], ['fr', 'limited'], ['au', 'limited'], ['jp', 'limited'], ['kr', 'limited']] },
  { by: 'us', target: 'ru', level: 'severe', domains: ['trade', 'finance', 'energy', 'industry', 'companies'], coalition: [['gb', 'full'], ['ca', 'full'], ['de', 'full'], ['fr', 'full'], ['it', 'full'], ['pl', 'full'], ['jp', 'full'], ['kr', 'limited'], ['au', 'full'], ['nz', 'full'], ['ch', 'limited'], ['nl', 'full'], ['es', 'full'], ['se', 'full'], ['fi', 'full'], ['no', 'full'], ['dk', 'full']] },
  { by: 'us', target: 'kp', level: 'severe', domains: ['trade', 'finance', 'resources', 'industry', 'companies'], coalition: [['jp', 'full'], ['kr', 'full'], ['au', 'full'], ['gb', 'full'], ['ca', 'full']] },
  { by: 'us', target: 'cu', level: 'broad', domains: ['trade', 'finance', 'companies'], coalition: [] },
  { by: 'us', target: 've', level: 'broad', domains: ['energy', 'finance', 'companies'], coalition: [['ca', 'limited'], ['gb', 'limited']] },
  { by: 'us', target: 'sy', level: 'severe', domains: ['trade', 'energy', 'finance'], coalition: [['gb', 'full'], ['ca', 'full'], ['de', 'limited'], ['fr', 'limited']] },
  { by: 'us', target: 'by', level: 'broad', domains: ['finance', 'industry', 'companies'], coalition: [['gb', 'full'], ['ca', 'full'], ['pl', 'full'], ['lt', 'full']] },
  { by: 'us', target: 'mm', level: 'limited', domains: ['finance', 'companies'], coalition: [['gb', 'limited'], ['ca', 'limited']] },
  { by: 'de', target: 'ru', level: 'severe', domains: ['trade', 'energy', 'finance'], coalition: [] }   // EU-wide measures are represented through the members listed under the US entry; this one only reinforces the EU core
];

// Defence pacts / alliances in force at the start: bilateral defence treaties. (Organisations come from DIP_BLOCS with alliance:true.)
const DIP_DEFENSE_PACTS = [['us', 'jp'], ['us', 'kr'], ['us', 'au'], ['us', 'ph'], ['cn', 'kp'], ['ru', 'kp'], ['us', 'nz'], ['gb', 'au'], ['fr', 'de'], ['pk', 'sa'], ['tr', 'az'], ['ir', 'sy']];

// Safe export for the Node test harness
if (typeof module !== 'undefined') module.exports = { DIP_BLOCS, DIP_CAMPS, DIP_PAIRS, DIP_SANCTIONS, DIP_DEFENSE_PACTS };
