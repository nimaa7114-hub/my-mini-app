'use strict';
/* Military reference data (v0.9). NOT real order-of-battle: relative game scales only.
 *  GEO   – latitude, longitude of the capital (used for great-circle distances between countries).
 *  TIERS – military level 1 (superpower) … 5 (almost no armed forces); countries not listed are tier 4, or tier 3 when their GDP is large.
 *  The numbers of missiles / radars / air-defence systems of a country are derived from the tier, the GDP and the small override tables in military.js. */
const GEO_RAW = `af:34.5,69.2 al:41.3,19.8 dz:36.8,3.1 ad:42.5,1.5 ao:-8.8,13.2 ag:17.1,-61.8 ar:-34.6,-58.4 am:40.2,44.5 au:-35.3,149.1 at:48.2,16.4
az:40.4,49.9 bs:25.1,-77.3 bh:26.2,50.6 bd:23.8,90.4 bb:13.1,-59.6 by:53.9,27.6 be:50.8,4.4 bz:17.3,-88.8 bj:6.5,2.6 bt:27.5,89.6
bo:-16.5,-68.1 ba:43.9,18.4 bw:-24.7,25.9 br:-15.8,-47.9 bn:4.9,114.9 bg:42.7,23.3 bf:12.4,-1.5 bi:-3.4,29.4 cv:15.0,-23.5 kh:11.6,104.9
cm:3.9,11.5 ca:45.4,-75.7 cf:4.4,18.6 td:12.1,15.0 cl:-33.4,-70.7 cn:39.9,116.4 co:4.7,-74.1 km:-11.7,43.3 cg:-4.3,15.3 cd:-4.3,15.3
cr:9.9,-84.1 ci:6.8,-5.3 hr:45.8,16.0 cu:23.1,-82.4 cy:35.2,33.4 cz:50.1,14.4 dk:55.7,12.6 dj:11.6,43.1 dm:15.3,-61.4 do:18.5,-69.9
ec:-0.2,-78.5 eg:30.0,31.2 sv:13.7,-89.2 gq:3.8,8.8 er:15.3,38.9 ee:59.4,24.7 sz:-26.3,31.1 et:9.0,38.7 fj:-18.1,178.4 fi:60.2,24.9
fr:48.9,2.4 ga:0.4,9.5 gm:13.5,-16.6 ge:41.7,44.8 de:52.5,13.4 gh:5.6,-0.2 gr:38.0,23.7 gd:12.1,-61.7 gt:14.6,-90.5 gn:9.5,-13.7
gw:11.9,-15.6 gy:6.8,-58.2 ht:18.6,-72.3 hn:14.1,-87.2 hu:47.5,19.0 is:64.1,-21.9 in:28.6,77.2 id:-6.2,106.8 ir:35.7,51.4 iq:33.3,44.4
ie:53.3,-6.3 il:31.8,35.2 it:41.9,12.5 jm:18.0,-76.8 jp:35.7,139.7 jo:31.9,35.9 kz:51.2,71.4 ke:-1.3,36.8 ki:1.3,173.0 kp:39.0,125.8
kr:37.6,127.0 kw:29.4,48.0 kg:42.9,74.6 la:18.0,102.6 lv:56.9,24.1 lb:33.9,35.5 ls:-29.3,27.5 lr:6.3,-10.8 ly:32.9,13.2 li:47.1,9.5
lt:54.7,25.3 lu:49.6,6.1 mg:-18.9,47.5 mw:-14.0,33.8 my:3.1,101.7 mv:4.2,73.5 ml:12.6,-8.0 mt:35.9,14.5 mh:7.1,171.4 mr:18.1,-15.98
mu:-20.2,57.5 mx:19.4,-99.1 fm:6.9,158.2 md:47.0,28.9 mc:43.7,7.4 mn:47.9,106.9 me:42.4,19.3 ma:34.0,-6.8 mz:-25.97,32.6 mm:19.8,96.1
na:-22.6,17.1 nr:-0.5,166.9 np:27.7,85.3 nl:52.4,4.9 nz:-41.3,174.8 ni:12.1,-86.3 ne:13.5,2.1 ng:9.1,7.5 mk:42.0,21.4 no:59.9,10.8
om:23.6,58.4 pk:33.7,73.1 pw:7.5,134.6 ps:31.8,35.2 pa:9.0,-79.5 pg:-9.4,147.2 py:-25.3,-57.6 pe:-12.0,-77.0 ph:14.6,121.0 pl:52.2,21.0
pt:38.7,-9.1 qa:25.3,51.5 ro:44.4,26.1 ru:55.8,37.6 rw:-1.9,30.1 kn:17.3,-62.7 lc:14.0,-61.0 vc:13.2,-61.2 ws:-13.8,-171.8 sm:43.9,12.4
st:0.3,6.7 sa:24.7,46.7 sn:14.7,-17.5 rs:44.8,20.5 sc:-4.6,55.5 sl:8.5,-13.2 sg:1.3,103.8 sk:48.1,17.1 si:46.1,14.5 sb:-9.4,160.0
so:2.0,45.3 za:-25.7,28.2 ss:4.9,31.6 es:40.4,-3.7 lk:6.9,79.9 sd:15.6,32.5 sr:5.9,-55.2 se:59.3,18.1 ch:46.9,7.4 sy:33.5,36.3
tj:38.6,68.8 tz:-6.2,35.7 th:13.8,100.5 tl:-8.6,125.6 tg:6.1,1.2 to:-21.1,-175.2 tt:10.7,-61.5 tn:36.8,10.2 tr:39.9,32.9 tm:37.9,58.4
tv:-8.5,179.2 ug:0.3,32.6 ua:50.5,30.5 ae:24.5,54.4 gb:51.5,-0.1 us:38.9,-77.0 uy:-34.9,-56.2 uz:41.3,69.2 vu:-17.7,168.3 va:41.9,12.45
ve:10.5,-66.9 vn:21.0,105.8 ye:15.4,44.2 zm:-15.4,28.3 zw:-17.8,31.05`;
const GEO = {};
GEO_RAW.split(/\s+/).forEach(t => { const [id, ll] = t.split(':'), [la, lo] = ll.split(',').map(Number); GEO[id] = [la, lo]; });

const MIL_TIERS = {
  1: ['us', 'ru', 'cn'],
  2: ['gb', 'fr', 'in', 'il', 'pk', 'ir', 'kp', 'kr', 'jp', 'tr', 'de', 'it', 'sa', 'ua', 'eg', 'au'],
  3: ['es', 'pl', 'ca', 'id', 'th', 'vn', 'sg', 'ph', 'bd', 'mm', 'my', 'kz', 'uz', 'az', 'am', 'gr', 'ro', 'se', 'no', 'fi', 'nl', 'be', 'ch', 'at', 'cz', 'dk', 'pt', 'hu', 'rs', 'by', 'dz', 'ma', 'ng', 'za', 'et', 'ae', 'qa', 'kw', 'iq', 'sy', 'jo', 'lb', 'ye', 'ar', 'mx', 'co', 'cl', 'pe', 've', 'cu', 'br', 'ly', 'sd', 'ps', 'om', 'bg', 'ge', 'sk', 'hr'],
  5: ['va', 'mc', 'sm', 'li', 'ad', 'is', 'cr', 'pa', 'ki', 'nr', 'tv', 'pw', 'mh', 'fm', 'ws', 'to', 'vu', 'sb', 'st', 'sc', 'mv', 'ag', 'dm', 'gd', 'kn', 'lc', 'vc', 'bb', 'bs', 'bz', 'cv', 'km', 'lu', 'mt', 'bn', 'fj', 'tl', 'gm', 'gw', 'mu', 'dj']
};
const MIL_TIER_OF = {};
Object.keys(MIL_TIERS).forEach(t => MIL_TIERS[t].forEach(id => { MIL_TIER_OF[id] = Number(t); }));
if (typeof module !== 'undefined') module.exports = { GEO, MIL_TIER_OF, MIL_TIERS };
