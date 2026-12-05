'use strict';
/* Ranking screen (v0.7): a full table of all 195 countries, built from live game state through Ranking.
 * Header arrows only say how the list is ORDERED (they do not mean better/worse):  ↓ = smallest → largest,  ↑ = largest → smallest.
 * Rank 1 is always the largest value of the sorted criterion, so rank numbers stay true in both directions.
 * Saved in gameState.rank = { sort, dir ('desc' = largest first), weights }. */
const RankUI = {
  q: '',
  // Compact money for narrow columns: $25.00T / $850B / $320M
  short(b) {
    if (b == null) return '—';
    const sign = b < 0 ? '−' : '', v = Math.abs(b);
    return sign + '$' + (v >= 1000 ? fa(v / 1000, 2) + 'T' : v >= 1 ? fa(v, v >= 100 ? 0 : 1) + 'B' : v >= 0.001 ? fa(v * 1000, 0) + 'M' : '۰');
  },
  COLS: [
    { key: 'gdp', fa: 'GDP', text: r => RankUI.short(r.gdp) },
    { key: 'gdppc', fa: 'GDP سرانه', text: r => r.gdppc == null ? '—' : '$' + fa(r.gdppc, 0) },
    { key: 'pop', fa: 'جمعیت', text: r => r.pop == null ? '—' : (r.pop >= 1000 ? fa(r.pop / 1000, 2) + 'B' : r.pop >= 1 ? fa(r.pop, r.pop >= 100 ? 0 : 1) + 'M' : fa(r.pop * 1000, 0) + 'K') },
    { key: 'treasury', fa: 'خزانه دولت', text: r => RankUI.short(r.treasury) },
    { key: 'buildings', fa: 'ساختمان‌ها', text: r => fa(r.buildings, 0) },
    { key: 'debt', fa: 'Debt', text: r => RankUI.short(r.debt) },
    { key: 'fx', fa: 'ارزش پول (از ۳۰۰)', html: r => { const col = CentralBank.color(r.fx); return `<b style="color:${col.hex}">${fa(r.fx, 0)}</b>`; } },
    { key: 'influence', fa: 'نفوذ دیپلماتیک', text: r => r.influence == null ? '—' : fa(r.influence, 1) },
    { key: 'fxs', fa: 'وضعیت پول', nosort: true, html: r => { const col = CentralBank.color(r.fx); return `<span class="fx-pill" style="--c:${col.hex}">${CentralBank.state(r.fx).text}</span>`; } }
  ],

  init() {
    $('btn-rank').onclick = () => this.open();
    $('rank-back').onclick = () => UI.show('screen-game');
    $('rank-search').oninput = e => { this.q = e.target.value; this.render(); };
    $('rank-combined').onclick = () => { gameState.rank.sort = gameState.rank.sort === 'combined' ? 'gdp' : 'combined'; if (gameState.rank.sort === 'gdp') gameState.rank.dir = 'desc'; Store.save(); this.render(); };
    $('rank-me-btn').onclick = () => { this.q = ''; $('rank-search').value = ''; this.render(); const row = document.querySelector('#rank-body tr.me'); if (row) row.scrollIntoView({ block: 'center' }); };
    // click on a header = sort. A new column starts "smallest → largest" (↓), a second click flips it (↑).
    $('rank-head').addEventListener('click', e => {
      const th = e.target.closest('th[data-k]'); if (!th) return;
      const r = gameState.rank, k = th.dataset.k;
      if (r.sort === k) r.dir = r.dir === 'asc' ? 'desc' : 'asc'; else { r.sort = k; r.dir = 'asc'; }
      Store.save(); this.render(); $('rank-scroll').scrollTop = 0;
    });
    // a flag image that fails to load falls back to the emoji flag
    // v0.10.4: a tap on a country opens what changed there in the last period (public values only, read from the live world state)
    $('rank-body').addEventListener('click', e => { const tr = e.target.closest && e.target.closest('tr[data-id]'); if (tr && typeof LiveUI !== 'undefined') LiveUI.openCountry(tr.dataset.id); });
    $('rank-body').addEventListener('error', e => {
      if (e.target.tagName !== 'IMG') return;
      const s = document.createElement('span'); s.className = 'flag-emoji'; s.textContent = e.target.dataset.e; e.target.replaceWith(s);
    }, true);
  },

  open() { UI.show('screen-rank'); this.render(); },
  isOpen: () => typeof document !== 'undefined' && $('screen-rank').classList.contains('active'),
  refresh() { if (this.isOpen()) this.render(); },        // live: called after every time step and every action

  arrow(k) {
    const r = gameState.rank;
    return r.sort === k ? (r.dir === 'asc' ? '↓' : '↑') : '⇅';
  },

  render() {
    if (!gameState.world) return;
    const rk = gameState.rank, { sort, weights } = rk, combined = sort === 'combined', dir = rk.dir === 'asc' ? 'asc' : 'desc';
    $('rank-combined').classList.toggle('active', combined);
    this.renderWeights(combined);
    const all = Ranking.sorted(sort, weights, Ranking.rows(), dir), prev = gameState.prevRanks && gameState.prevRanks[sort];
    const me = all.find(r => r.me);
    $('rank-me').textContent = me ? `رتبه‌ی شما: ${fa(me.rank, 0)} از ${fa(all.length, 0)} (${combined ? 'ترکیبی' : (RANK_METRICS.find(m => m.key === sort) || {}).fa})` : '';
    const qFa = normFa(this.q), qEn = normEn(this.q);
    const rows = this.q ? all.filter(r => normFa(r.nameFa).includes(qFa) || (qEn && normEn(r.id).includes(qEn))) : all;
    const head = ['<th class="c-rank">#</th>', '<th class="c-name">کشور</th>'];
    this.COLS.forEach(c => c.nosort ? head.push(`<th>${c.fa}</th>`) : head.push(`<th data-k="${c.key}" class="sortable ${sort === c.key ? 'on' : ''}" aria-sort="${sort === c.key ? (dir === 'asc' ? 'ascending' : 'descending') : 'none'}">${c.fa} <span class="arr">${this.arrow(c.key)}</span></th>`));
    if (combined) head.push('<th class="on">امتیاز</th>');
    $('rank-head').innerHTML = `<tr>${head.join('')}</tr>`;
    const medal = ['🥇', '🥈', '🥉'];
    $('rank-body').innerHTML = rows.map(r => {
      const move = prev && prev[r.id] != null ? prev[r.id] - r.rank : 0;      // positive = moved up
      const mv = move ? `<small class="${move > 0 ? 'up' : 'down'}">${move > 0 ? '▲' : '▼'}${fa(Math.abs(move), 0)}</small>` : '';
      const cells = this.COLS.map(c => `<td class="num ${sort === c.key ? 'on' : ''}">${c.html ? c.html(r) : c.text(r)}</td>`).join('');
      return `<tr class="${r.me ? 'me' : ''}" data-id="${r.id}"><td class="c-rank">${r.rank <= 3 && !combined && dir === 'desc' ? medal[r.rank - 1] : fa(r.rank, 0)}${mv}</td>
        <td class="c-name"><img src="${r.flag}" data-e="${r.flagEmoji}" alt="" loading="lazy"><span>${r.nameFa}</span></td>${cells}${combined ? `<td class="num on">${fa(r.score, 1)}</td>` : ''}</tr>`;
    }).join('') || '<tr><td colspan="11" class="muted" style="text-align:center;padding:24px">کشوری پیدا نشد.</td></tr>';
  },

  renderWeights(show) {
    const box = $('rank-weights');
    box.hidden = !show;
    if (!show) return;
    const w = gameState.rank.weights, total = COMBINED_METRICS.reduce((a, m) => a + (w[m.key] || 0), 0);
    box.innerHTML = '<h3>وزن معیارها (Debt در امتیاز ترکیبی نیست)</h3>' + COMBINED_METRICS.map(m =>
      `<div class="wrow"><span>${m.fa}</span><input type="range" min="0" max="100" step="5" value="${w[m.key] || 0}" data-k="${m.key}"><b>${total ? fa(Math.round((w[m.key] || 0) / total * 100), 0) : '۰'}٪</b></div>`).join('');
    box.querySelectorAll('input').forEach(inp => inp.onchange = () => {
      gameState.rank.weights[inp.dataset.k] = Number(inp.value); Store.save(); this.render();
    });
  }
};
