/*
 * Country data — 195 countries (193 UN members + Palestine + Vatican City).
 *
 * DATA POLICY: no value in this file is random or invented. Every number comes from a published table;
 * the year and source of each indicator is stored in country.meta. null = unknown.
 *  - population: UN World Population Prospects 2024, medium variant, year 2026 (via StatisticsTimes).
 *  - popGrowth: derived from the same UN series (2026 → 2030 compound rate).
 *  - gdp (USD bn, nominal): IMF WEO Oct 2025 for the 12 countries in GDP_IMF_2025 (year 2025);
 *    World Bank current-USD GDP, year 2024 for the rest; older years listed in GDP_YEAR.
 *  - economicGrowth: IMF WEO April 2026, estimate for 2025.
 *  - inflation: INFLATION_2025 (World Bank, annual CPI %, year 2025) where available; otherwise the game fallback (DEFAULTS.inflation).
 *  - unemployment: no sourced table yet, so every country starts at the game default (DEFAULTS.unemployment).
 *  - Venezuela: game override (inflation 283 %, growth −12 %), see DEFAULTS.overrides.
 *  - gdpPerCapita is derived (gdp ÷ population), so it mixes the GDP year with the 2026 population.
 * Verify against IMF DataMapper / World Bank before release.
 */
const FLAG_BASE = 'https://flagcdn.com/'; // use 'assets/flags/' after adding <iso2>.svg files there
const DATA_META = { verified: false, sources: ['IMF WEO', 'World Bank', 'UN WPP 2024'] };

// iso2,popM_2026,popM_2030,gdpUSDbn,growth2025,capitalFa  (empty = unknown)
const DATA = `
af,45.047,50.039,17.152,3.004,کابل
am,2.931,2.851,25.955,7.162,ایروان
az,10.455,10.665,74.316,1.400,باکو
bh,1.676,1.765,47.110,3.109,منامه
bd,177.818,186.072,450.119,3.490,داکا
bt,0.802,0.821,3.013,7.123,تیمفو
bn,0.470,0.482,15.341,0.600,بندر سری بگاوان
kh,18.051,18.827,46.353,5.013,پنوم پن
cn,1412.914,1398.154,18743.803,4.959,پکن
cy,1.382,1.422,37.635,3.767,نیکوزیا
ge,3.805,3.791,34.189,7.462,تفلیس
in,1476.626,1525.139,3909.892,7.618,دهلی نو
id,287.887,295.877,1396.300,5.108,جاکارتا
ir,93.168,95.487,475.252,-1.525,تهران
iq,48.007,51.937,279.641,-0.414,بغداد
il,9.648,10.176,540.380,2.931,اورشلیم
jp,122.428,119.584,4027.598,1.193,توکیو
jo,11.590,12.449,53.352,2.683,عمان
kz,21.084,22.003,291.480,6.485,آستانه
kw,5.103,5.324,160.227,3.468,شهر کویت
kg,7.400,7.804,17.478,11.096,بیشکک
la,7.974,8.357,16.503,4.772,وینتیان
lb,5.897,6.104,20.079,4.000,بیروت
my,36.385,37.962,422.227,5.171,کوالالامپور
mv,0.532,0.540,7.062,5.031,مالــه
mn,3.557,3.705,23.795,6.844,اولان‌باتور
mm,55.185,56.351,74.068,-1.964,نایپیداو
np,29.629,30.510,42.914,4.604,کاتماندو
kp,26.634,26.785,,,پیونگ‌یانگ
om,5.671,6.113,107.137,2.396,مسقط
pk,259.300,276.883,371.570,3.093,اسلام‌آباد
ps,5.693,6.122,13.711,4.300,رام‌الله
ph,117.724,121.409,461.618,4.403,مانیل
qa,3.174,3.334,219.163,2.798,دوحه
sa,35.166,37.444,1239.805,4.502,ریاض
sg,5.906,6.031,547.387,5.023,سنگاپور
kr,51.600,51.189,1875.388,1.007,سئول
lk,23.348,23.768,98.963,5.000,سری جایاواردنه‌پوره کوته
sy,26.472,29.396,23.623,,دمشق
tj,10.979,11.733,14.205,8.400,دوشنبه
th,71.560,71.215,526.518,2.413,بانکوک
tl,1.437,1.520,1.866,4.500,دیلی
tr,87.926,89.028,1359.124,3.605,آنکارا
tm,7.737,8.136,51.387,3.576,عشق‌آباد
ae,11.575,12.191,552.325,5.804,ابوظبی
uz,37.724,40.248,114.965,7.700,تاشکند
vn,102.177,104.255,476.388,8.019,هانوی
ye,42.962,47.668,21.606,-0.541,صنعا
al,2.751,2.672,27.046,3.705,تیرانا
ad,0.0838,0.0857,4.040,3.900,آندورا لا ولا
at,9.107,9.080,534.791,0.616,وین
by,8.937,8.688,75.962,1.263,مینسک
be,11.775,11.824,671.370,0.972,بروکسل
ba,3.114,3.014,29.614,2.000,سارایوو
bg,6.668,6.458,113.343,3.096,صوفیه
hr,3.822,3.726,92.984,3.154,زاگرب
cz,10.528,10.425,347.034,2.548,پراگ
dk,6.024,6.082,424.525,2.879,کپنهاگ
ee,1.331,1.303,43.130,0.584,تالین
fi,5.622,5.592,298.697,0.173,هلسینکی
fr,66.746,67.108,3160.443,0.928,پاریس
de,83.644,82.781,4685.593,0.240,برلین
gr,9.897,9.722,256.238,2.073,آتن
hu,9.586,9.449,222.723,0.409,بوداپست
is,0.402,0.414,33.255,1.279,ریکیاویک
ie,5.357,5.525,609.157,12.338,دوبلین
it,58.926,57.946,2380.825,0.540,رم
lv,1.836,1.778,43.684,2.138,ریگا
li,0.0404,0.0412,8.239,-1.200,فادوتس
lt,2.797,2.706,84.869,2.858,ویلنیوس
lu,0.687,0.714,93.280,0.638,لوکزامبورگ
mt,0.549,0.555,24.972,3.962,والتا
md,2.961,2.845,18.200,2.416,کیشینو
mc,0.0381,0.0374,11.126,,موناکو
me,0.626,0.613,8.270,2.700,پودگوریتسا
nl,18.449,18.757,1214.928,1.856,آمستردام
mk,1.804,1.762,16.952,3.487,اسکوپیه
no,5.653,5.729,483.593,1.085,اسلو
pl,37.843,37.199,917.767,3.573,ورشو
pt,10.395,10.318,313.271,1.864,لیسبون
ro,18.801,18.360,382.564,0.665,بخارست
ru,143.394,141.889,2173.836,0.981,مسکو
sm,0.0336,0.0337,2.028,1.500,سن‌مارینو
rs,6.642,6.461,90.098,2.030,بلگراد
sk,5.451,5.401,140.934,0.807,براتیسلاوا
si,2.115,2.099,72.972,1.060,لیوبلیانا
es,47.851,47.611,1725.672,2.766,مادرید
se,10.701,10.842,603.715,1.543,استکهلم
ch,9.008,9.130,936.564,1.272,برن
ua,39.536,38.354,190.741,1.800,کی‌یف
gb,69.932,71.287,3686.033,1.323,لندن
va,0.000506,,,,شهر واتیکان
dz,48.028,50.154,269.322,3.822,الجزایر
ao,40.215,45.160,100.999,3.130,لوآندا
bj,15.170,16.619,21.483,7.500,پورتونوو
bw,2.603,2.766,19.402,-0.887,گابورون
bf,24.602,26.730,23.125,4.995,اوآگادوگو
bi,14.729,16.182,3.082,3.904,گیتگا
cv,0.530,0.539,2.725,5.513,پرایا
cm,30.641,33.777,53.297,3.073,یائونده
cf,5.699,6.478,2.751,4.801,بانگی
td,21.560,24.207,19.519,5.606,انجامنا
km,0.899,0.964,1.441,3.776,مورونی
cg,6.638,7.282,15.720,2.367,برازاویل
cd,116.452,131.532,70.962,5.746,کینشاسا
ci,33.494,36.699,87.113,6.500,یاموسوکرو
dj,1.199,1.263,4.152,6.000,جیبوتی
eg,120.101,127.139,389.060,4.392,قاهره
gq,1.984,2.170,12.766,-6.358,مالابو
er,3.683,4.003,2.065,,اسمره
sz,1.270,1.321,4.859,3.613,امبابانه
et,138.902,152.855,149.740,9.151,آدیس‌آبابا
ga,2.647,2.867,20.896,2.512,لیبرویل
gm,2.884,3.130,2.405,6.004,بانجول
gh,35.698,38.222,82.308,5.954,آکرا
gn,15.442,16.807,25.009,6.687,کوناکری
gw,2.298,2.489,2.218,5.500,بیسائو
ke,58.636,63.102,120.340,4.880,نایروبی
ls,2.389,2.494,2.272,1.385,ماسرو
lr,5.854,6.366,4.779,5.140,مونروویا
ly,7.540,7.886,48.487,15.871,طرابلس
mg,33.522,36.693,17.421,2.835,آنتاناناریوو
mw,22.786,25.160,11.316,2.087,لیلانگوه
ml,25.932,29.003,26.795,4.900,باماکو
mr,5.461,6.063,10.908,4.215,نواکشوط
mu,1.265,1.250,14.938,3.100,پورت‌لوئیس
ma,38.762,39.953,160.611,4.900,رباط
mz,36.640,40.847,22.745,-0.524,ماپوتو
na,3.153,3.390,13.372,2.440,ویندهوک
ne,28.815,32.518,19.876,6.900,نیامی
ng,242.432,262.381,252.262,4.013,آبوجا
rw,14.890,16.155,14.252,6.978,کیگالی
st,0.245,0.265,0.822,2.100,سائوتومه
sn,19.367,21.163,32.808,7.881,داکار
sc,0.135,0.140,2.167,5.092,ویکتوریا
sl,8.997,9.695,6.971,4.377,فری‌تاون
so,20.306,22.915,11.967,3.000,مقدیشو
za,65.453,68.161,401.145,1.115,پرتوریا
ss,12.436,13.457,11.998,46.094,جوبا
sd,53.283,58.572,49.672,3.225,خارطوم
tz,72.564,80.913,78.844,5.876,دودوما
tg,9.931,10.793,10.651,5.889,لومه
tn,12.415,12.628,51.332,2.493,تونس
ug,52.761,58.313,53.912,6.725,کامپالا
zm,22.522,25.025,25.303,3.758,لوساکا
zw,17.274,18.610,41.539,7.540,هراره
ag,0.0946,0.0960,2.208,3.039,سنت جانز
bs,0.405,0.410,15.833,2.800,ناسائو
bb,0.283,0.282,7.498,2.743,بریج‌تاون
bz,0.429,0.450,3.204,2.747,بلموپان
ca,40.468,41.656,2243.637,1.743,اتاوا
cr,5.175,5.251,95.350,4.560,سن‌خوزه
cu,10.893,10.701,107.352,,هاوانا
dm,0.0655,0.0642,0.689,4.542,روسو
do,11.610,11.939,124.282,2.117,سانتو دومینگو
sv,6.391,6.486,35.365,3.700,سن‌سالوادور
gd,0.117,0.117,1.372,4.410,سنت جورج
gt,18.968,20.067,113.200,4.118,گواتمالاسیتی
ht,12.038,12.552,25.224,-2.713,پورتو پرنس
hn,11.185,11.885,37.094,3.700,تگوسیگالپا
jm,2.833,2.809,22.014,-0.060,کینگستون
mx,132.998,136.905,1856.366,0.562,مکزیکوسیتی
ni,7.097,7.442,19.694,4.924,ماناگوا
pa,4.626,4.834,86.524,4.350,پاناما
kn,0.0470,0.0471,1.122,1.495,باستر
lc,0.180,0.181,2.549,1.654,کاستریز
vc,0.0992,0.0969,1.157,3.390,کینگزتاون
tt,1.513,1.512,25.634,0.782,پورت آو اسپین
us,349.035,355.650,28750.956,2.117,واشینگتن
ar,46.004,46.585,638.365,4.367,بوئنوس آیرس
bo,12.749,13.406,54.881,-1.200,سوکره
br,213.563,216.074,2185.822,2.286,برازیلیا
cl,19.946,20.233,330.267,2.292,سانتیاگو
co,53.936,55.736,418.818,2.642,بوگوتا
ec,18.445,19.070,124.676,3.726,کیتو
gy,0.841,0.861,24.663,19.309,جورج‌تاون
py,7.095,7.408,44.458,6.000,آسونسیون
pe,34.922,36.194,289.222,3.439,لیما
sr,0.645,0.666,4.417,1.511,پاراماریبو
uy,3.383,3.373,80.962,1.785,مونته‌ویدئو
ve,28.634,29.152,119.803,1.533,کاراکاس
au,27.227,28.189,1757.022,1.971,کانبرا
fj,0.937,0.953,5.968,3.191,سووا
ki,0.138,0.146,0.308,4.288,تاراوا
mh,0.0351,0.0312,0.290,2.527,مجورو
fm,0.114,0.116,0.471,1.063,پالیکیر
nr,0.0121,0.0125,0.163,2.213,یارن
nz,5.287,5.407,260.172,0.176,ولینگتون
pw,0.0176,0.0174,0.277,6.324,نگرولمود
pg,10.948,11.671,31.800,5.637,پورت مورزبی
ws,0.221,0.226,1.176,4.204,آپیا
sb,0.858,0.938,1.584,2.679,هونیارا
to,0.103,0.102,0.591,2.800,نوکوالوفا
tv,0.00936,0.00905,0.062,2.159,فونافوتی
vu,0.343,0.372,1.118,3.053,پورت ویلا
`;

// Real values that replace the World Bank 2024 GDP above (IMF WEO Oct 2025, nominal USD bn, year 2025)
const GDP_IMF_2025 = { us: 30615.743, cn: 19398.577, de: 5013.574, jp: 4279.828, in: 4125.213, gb: 3958.780,
  fr: 3361.557, it: 2543.677, ru: 2540.656, ca: 2283.599, id: 1443.256, br: 2256.910 };
// GDP year when it is not 2024 (World Bank latest available)
const GDP_YEAR = { af: 2023, bt: 2023, lb: 2023, li: 2023, sm: 2023, pw: 2023, to: 2023, tv: 2023,
  sy: 2022, cu: 2020, ye: 2018, ss: 2015, er: 2011 };
// Inflation, consumer prices (annual %), year 2025. Source: World Bank FP.CPI.TOTL.ZG (read from the HistorySaid mirror of the WB table;
// Lebanon from theglobaleconomy.com, also World Bank). Countries not listed here keep the game fallback (DEFAULTS.inflation).
const INFLATION_2025 = {
  ss: 97.47, zw: 89.05, sd: 87.21, ir: 42.35, ar: 41.26, bi: 37.33, tr: 34.89, mm: 31.00, mw: 28.16, ht: 27.82,
  ng: 23.05, ao: 21.64, bo: 20.82, ye: 20.44, eg: 20.42, gh: 16.65, zm: 14.20, ua: 12.64, kz: 11.38, bd: 10.03,
  lr: 9.82, st: 9.68, sl: 9.43, uz: 9.13, ru: 9.00, sr: 8.96, cd: 8.81, mg: 8.43, mn: 8.27, kg: 8.02,
  la: 7.84, ki: 7.79, md: 7.68, gm: 7.49, ro: 7.30, by: 7.01, rw: 7.00, nr: 6.13, tn: 5.91, az: 5.70,
  br: 5.19, mh: 5.18, ee: 5.07, co: 4.91, mz: 4.90, pg: 4.79, uy: 4.68, hn: 4.59, cf: 4.57, rs: 4.55,
  ls: 4.54, pk: 4.50, hu: 4.46, hr: 4.41, cl: 4.27, is: 4.22, sk: 4.21, jm: 4.20, ne: 4.20, fm: 4.08,
  me: 4.06, np: 4.06, ke: 4.00, ba: 4.00, td: 3.99, ge: 3.92, mx: 3.92, mu: 3.91, mk: 3.90, tm: 3.89,
  py: 3.89, mv: 3.87, tj: 3.84, pl: 3.80, ug: 3.79, lv: 3.76, do: 3.73, na: 3.70, cm: 3.68, bg: 3.64,
  gy: 3.62, cg: 3.60, so: 3.60, lt: 3.58, at: 3.56, ml: 3.50, dz: 3.48, sz: 3.45, ag: 3.45, sb: 3.44,
  gb: 3.40, vn: 3.40, bw: 3.36, za: 3.36, am: 3.33, tz: 3.30, km: 3.30, jp: 3.29, il: 3.16, gr: 3.11,
  gn: 3.10, to: 2.94, gq: 2.92, nl: 2.88, in: 2.82, dm: 2.82, nz: 2.74, us: 2.72, au: 2.58, be: 2.57,
  mr: 2.50, cz: 2.50, si: 2.48, tg: 2.43, bt: 2.42, no: 2.40, mt: 2.39, es: 2.36, se: 2.31, al: 2.27,
  lu: 2.26, bb: 2.26, jo: 2.19, kw: 2.18, ad: 2.18, pt: 2.16, de: 2.11, sa: 2.10, bj: 2.10, vc: 2.08,
  sm: 2.04, sn: 2.04, ni: 2.00, gw: 2.00, kr: 1.99, ca: 1.96, tv: 1.96, dk: 1.93, fi: 1.84, id: 1.84,
  ws: 1.83, pw: 1.83, ly: 1.82, vu: 1.74, pe: 1.73, kn: 1.70, gt: 1.69, ie: 1.67, it: 1.66, kh: 1.63,
  ae: 1.62, ph: 1.61, my: 1.59, dj: 1.55, iq: 1.53, cv: 1.50, tt: 1.46, bz: 1.40, ga: 1.37, bf: 1.30,
  gd: 1.19, ma: 1.19, fr: 1.14, ec: 1.06, ci: 1.00, sg: 0.93, om: 0.90, tl: 0.89, cy: 0.72, bs: 0.45,
  sc: 0.44, cr: 0.41, bn: 0.40, lc: 0.39, sv: 0.30, bh: 0.30, th: 0.15, li: 0.15, ch: 0.14, qa: 0.14,
  fj: 0.10, cn: 0.01, pa: -0.05, lb: 14.6,
};
// Game defaults for missing values (NOT real data; meta marks them as «پیش‌فرض بازی»).
const DEFAULTS = { inflation: 10, unemployment: 5.5, overrides: { ve: { inflation: 283, economicGrowth: -12 } } };

const num = s => (s === '' || s === undefined) ? null : Number(s);
const CORE = {};
DATA.trim().split('\n').forEach(line => {
  const [iso, p26, p30, gdp, growth, capitalFa] = line.split(',');
  const population = num(p26), p2030 = num(p30);
  CORE[iso] = {
    capitalFa, population, gdp: num(gdp), economicGrowth: num(growth),
    popGrowth: population && p2030 ? +((Math.pow(p2030 / population, 1 / 4) - 1) * 100).toFixed(2) : null
  };
});
Object.entries(GDP_IMF_2025).forEach(([iso, v]) => { CORE[iso].gdp = v; });

// continent → "ISO2=Capital" pairs. NA includes Central America & the Caribbean.
const IDENTITY = {
  AS: 'AF=Kabul;AM=Yerevan;AZ=Baku;BH=Manama;BD=Dhaka;BT=Thimphu;BN=Bandar Seri Begawan;KH=Phnom Penh;CN=Beijing;CY=Nicosia;GE=Tbilisi;IN=New Delhi;ID=Jakarta;IR=Tehran;IQ=Baghdad;IL=Jerusalem;JP=Tokyo;JO=Amman;KZ=Astana;KW=Kuwait City;KG=Bishkek;LA=Vientiane;LB=Beirut;MY=Kuala Lumpur;MV=Malé;MN=Ulaanbaatar;MM=Naypyidaw;NP=Kathmandu;KP=Pyongyang;OM=Muscat;PK=Islamabad;PS=Ramallah;PH=Manila;QA=Doha;SA=Riyadh;SG=Singapore;KR=Seoul;LK=Sri Jayawardenepura Kotte;SY=Damascus;TJ=Dushanbe;TH=Bangkok;TL=Dili;TR=Ankara;TM=Ashgabat;AE=Abu Dhabi;UZ=Tashkent;VN=Hanoi;YE=Sana\'a',
  EU: 'AL=Tirana;AD=Andorra la Vella;AT=Vienna;BY=Minsk;BE=Brussels;BA=Sarajevo;BG=Sofia;HR=Zagreb;CZ=Prague;DK=Copenhagen;EE=Tallinn;FI=Helsinki;FR=Paris;DE=Berlin;GR=Athens;HU=Budapest;IS=Reykjavik;IE=Dublin;IT=Rome;LV=Riga;LI=Vaduz;LT=Vilnius;LU=Luxembourg;MT=Valletta;MD=Chisinau;MC=Monaco;ME=Podgorica;NL=Amsterdam;MK=Skopje;NO=Oslo;PL=Warsaw;PT=Lisbon;RO=Bucharest;RU=Moscow;SM=San Marino;RS=Belgrade;SK=Bratislava;SI=Ljubljana;ES=Madrid;SE=Stockholm;CH=Bern;UA=Kyiv;GB=London;VA=Vatican City',
  AF: 'DZ=Algiers;AO=Luanda;BJ=Porto-Novo;BW=Gaborone;BF=Ouagadougou;BI=Gitega;CV=Praia;CM=Yaoundé;CF=Bangui;TD=N\'Djamena;KM=Moroni;CG=Brazzaville;CD=Kinshasa;CI=Yamoussoukro;DJ=Djibouti;EG=Cairo;GQ=Malabo;ER=Asmara;SZ=Mbabane;ET=Addis Ababa;GA=Libreville;GM=Banjul;GH=Accra;GN=Conakry;GW=Bissau;KE=Nairobi;LS=Maseru;LR=Monrovia;LY=Tripoli;MG=Antananarivo;MW=Lilongwe;ML=Bamako;MR=Nouakchott;MU=Port Louis;MA=Rabat;MZ=Maputo;NA=Windhoek;NE=Niamey;NG=Abuja;RW=Kigali;ST=São Tomé;SN=Dakar;SC=Victoria;SL=Freetown;SO=Mogadishu;ZA=Pretoria;SS=Juba;SD=Khartoum;TZ=Dodoma;TG=Lomé;TN=Tunis;UG=Kampala;ZM=Lusaka;ZW=Harare',
  NA: 'AG=St. John\'s;BS=Nassau;BB=Bridgetown;BZ=Belmopan;CA=Ottawa;CR=San José;CU=Havana;DM=Roseau;DO=Santo Domingo;SV=San Salvador;GD=St. George\'s;GT=Guatemala City;HT=Port-au-Prince;HN=Tegucigalpa;JM=Kingston;MX=Mexico City;NI=Managua;PA=Panama City;KN=Basseterre;LC=Castries;VC=Kingstown;TT=Port of Spain;US=Washington, D.C.',
  SA: 'AR=Buenos Aires;BO=Sucre;BR=Brasília;CL=Santiago;CO=Bogotá;EC=Quito;GY=Georgetown;PY=Asunción;PE=Lima;SR=Paramaribo;UY=Montevideo;VE=Caracas',
  OC: 'AU=Canberra;FJ=Suva;KI=Tarawa;MH=Majuro;FM=Palikir;NR=Yaren;NZ=Wellington;PW=Ngerulmud;PG=Port Moresby;WS=Apia;SB=Honiara;TO=Nuku\'alofa;TV=Funafuti;VU=Port Vila'
};

const NAME_OVERRIDES = {
  fa: { PS: 'فلسطین', VA: 'واتیکان' },
  en: { PS: 'Palestine', VA: 'Vatican City', TR: 'Turkey', CD: 'DR Congo', CG: 'Republic of Congo', MM: 'Myanmar', US: 'United States', CZ: 'Czechia' }
};
// Names used by the world-atlas map file when they differ from the English name
const MAP_ALIASES = {
  US: ['United States of America'], CD: ['Dem. Rep. Congo'], CG: ['Congo'], CI: ["Côte d'Ivoire"],
  CF: ['Central African Rep.'], GQ: ['Eq. Guinea'], SZ: ['eSwatini'], SS: ['S. Sudan'], BA: ['Bosnia and Herz.'],
  DO: ['Dominican Rep.'], SB: ['Solomon Is.'], PS: ['Palestine'], CV: ['Cabo Verde', 'Cape Verde'],
  AG: ['Antigua and Barb.'], KN: ['St. Kitts and Nevis'], VC: ['St. Vin. and Gren.'], ST: ['São Tomé and Principe'],
  MH: ['Marshall Is.'], FM: ['Micronesia'], VA: ['Vatican'], MK: ['North Macedonia'], TR: ['Turkey']
};

const regionNames = lang => { try { return new Intl.DisplayNames([lang], { type: 'region' }); } catch (e) { return null; } };
const dnFa = regionNames('fa'), dnEn = regionNames('en');
const regionName = (dn, code) => { try { return dn ? dn.of(code) : null; } catch (e) { return null; } };

/* v0.14 FALLBACK DATA LAYER. These countries have no reliable published GDP / growth in the tables above. The game gives them fixed, conservative, clearly marked ESTIMATES
 * (never presented as official statistics) so that every country takes part in the economic simulation with valid numbers (no null / NaN / undefined reaches Economy, Market or Treasury).
 *  kp  GDP: order of magnitude of the South Korean central bank (Bank of Korea) estimates of North Korean GDP (≈ USD 25–30 bn at market rates in recent years); 24 bn is a deliberately low-side value. Growth: the game value is a conservative 1 %, not a statistic.
 *  va  No GDP exists for a city-state without national accounts; 0.5 bn is a game value of the order of the yearly budget of the Vatican City State + Holy See (hundreds of millions of euros). Euro-area inflation level.
 *  er, sy, cu, mc  only the growth is missing (GDP exists): conservative game values. */
const FALLBACK_ECON = {
  kp: { gdp: 24, economicGrowth: 1.0, inflation: 8, unemployment: 5.5 },
  va: { gdp: 0.5, economicGrowth: 1.0, inflation: 2.5, unemployment: 2 },
  er: { economicGrowth: 2.0 }, sy: { economicGrowth: 1.0 }, cu: { economicGrowth: -1.0 }, mc: { economicGrowth: 2.0 }
};
const COUNTRIES = Object.entries(IDENTITY).flatMap(([continent, list]) => list.split(';').map(pair => {
  const [iso2, capitalEn] = pair.split('=');
  const id = iso2.toLowerCase();
  const fb = FALLBACK_ECON[id] || null, d = { ...(CORE[id] || {}) };
  const estGdp = !!fb && d.gdp == null && fb.gdp != null, estGrowth = !!fb && d.economicGrowth == null && fb.economicGrowth != null;      // v0.14: estimates fill the holes
  if (estGdp) d.gdp = fb.gdp; if (estGrowth) d.economicGrowth = fb.economicGrowth;
  const nameEn = NAME_OVERRIDES.en[iso2] || regionName(dnEn, iso2) || iso2;
  const hasData = d.gdp != null && d.population != null;
  const imf = id in GDP_IMF_2025;
  const gdpYear = imf ? 2025 : (GDP_YEAR[id] || 2024);
  return {
    id, iso2, continent,
    nameFa: NAME_OVERRIDES.fa[iso2] || regionName(dnFa, iso2) || nameEn,
    nameEn,
    flag: FLAG_BASE + id + '.svg',
    flagEmoji: String.fromCodePoint(...[...iso2].map(ch => 127397 + ch.charCodeAt(0))),
    capital: d.capitalFa || capitalEn,
    population: d.population ?? null,
    gdp: d.gdp ?? null,
    gdpPerCapita: hasData ? Math.round(d.gdp / d.population * 1000) : null,
    economicGrowth: (DEFAULTS.overrides[id] || {}).economicGrowth ?? d.economicGrowth ?? null,
    inflation: (DEFAULTS.overrides[id] || {}).inflation ?? INFLATION_2025[id] ?? (estGdp && fb.inflation != null ? fb.inflation : DEFAULTS.inflation),
    unemployment: estGdp && fb.unemployment != null ? fb.unemployment : DEFAULTS.unemployment,
    estimated: estGdp || estGrowth,
    popGrowth: d.popGrowth ?? null,
    mapNames: [nameEn, ...(MAP_ALIASES[iso2] || [])],
    hasData,
    source: d.gdp == null ? null : (estGdp ? 'تخمین بازی' : imf ? 'IMF' : 'World Bank'),
    dataYear: d.gdp == null ? null : gdpYear,
    meta: {
      population: { year: 2026, source: 'UN WPP 2024' },
      gdp: d.gdp == null ? null : estGdp ? { year: null, source: 'تخمین محافظه‌کارانه‌ی بازی (آمار رسمی معتبر وجود ندارد)' } : { year: gdpYear, source: imf ? 'IMF WEO Oct 2025' : 'World Bank' },
      economicGrowth: 'economicGrowth' in (DEFAULTS.overrides[id] || {}) ? { year: null, source: 'تنظیم بازی' }
        : estGrowth ? { year: null, source: 'تخمین محافظه‌کارانه‌ی بازی' } : d.economicGrowth == null ? null : { year: 2025, source: 'IMF WEO Apr 2026' },
      inflation: 'inflation' in (DEFAULTS.overrides[id] || {}) ? { year: null, source: 'تنظیم بازی' }
        : id in INFLATION_2025 ? { year: 2025, source: 'World Bank' } : { year: null, source: 'پیش‌فرض بازی' },
      unemployment: { year: null, source: 'پیش‌فرض بازی' }
    }
  };
})).sort((a, b) => a.nameFa.localeCompare(b.nameFa, 'fa'));
