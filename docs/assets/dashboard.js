'use strict';

/* 대시보드: 감시 목록 + 매물 알림 이슈를 요약해서 보여준다. */
(function () {
  const $ = (id) => document.getElementById(id);
  const esc = GHData.escapeHtml;

  async function load() {
    // 감시 목록과 이슈를 병렬로 로드 (한쪽 실패해도 나머지는 표시)
    const [watchesRes, issuesRes] = await Promise.allSettled([
      GHData.fetchWatches(),
      GHData.fetchIssues(),
    ]);

    renderWatches(watchesRes);
    renderIssues(issuesRes, watchesRes);
  }

  // 사이트별 알림 현황(열린 이슈·전체 이슈)을 카드로 보여 준다. 누르면 해당 사이트의 알림 목록으로 간다.
  function renderSiteBreakdown(issues) {
    const el = $('site-breakdown');
    if (!el || !Array.isArray(issues)) return;
    const sites = GHData.SITES || [];
    el.innerHTML = sites.map((s) => {
      const mine = issues.filter((it) => it.site === s.key);
      const open = mine.filter((it) => it.state === 'open').length;
      return `<a class="site-card site-${s.key}" href="./issues.html?site=${encodeURIComponent(s.key)}">
        <span class="site-name">${esc(s.name)}</span>
        <b class="site-open">${open}</b>
        <span class="site-sub">확인 대기 · 전체 ${mine.length}건</span>
        ${mine.length ? `<meter class="site-ratio" min="0" max="${mine.length}" value="${open}" aria-label="${esc(s.name)} 열린 이슈 비율">${open}/${mine.length}</meter>` : '<span class="site-ratio-empty">비율 없음 (전체 0건)</span>'}
      </a>`;
    }).join('');
  }

  // 감시 범위 요약: 활성 감시 항목을 사이트·지역·희망가 조건별로 센다(config/watches.json 그대로).
  function renderCoverage(watches) {
    const el = $('watch-coverage');
    if (!el) return;
    const active = watches.filter((w) => w.enabled !== false);
    if (!active.length) { el.innerHTML = ''; return; }
    const sites = GHData.SITES || [];
    const colors = { daangn: '#ff6f0f', joongna: '#0ba85c', bunjang: '#2563eb' };
    const siteOf = (w) => (Array.isArray(w.sites) && w.sites.length ? w.sites : sites.map((s) => s.key));
    const bars = sites.map((s) => {
      const n = active.filter((w) => siteOf(w).includes(s.key)).length;
      return `<div class="dv-bar"><span>${esc(s.name)}</span><span class="t" role="img" aria-label="${esc(s.name)} ${n}/${active.length}"><i style="width:${(100 * n) / active.length}%;--sc:${colors[s.key] || '#64748b'}"></i></span><b>${n}</b></div>`;
    }).join('');
    const has = (v) => v !== undefined && v !== null && v !== '';
    const local = active.filter((w) => has(w.location) || has(w.daangnRegion)).length;
    const free = active.filter((w) => has(w.maxPrice) && Number(w.maxPrice) === 0).length;
    const capped = active.filter((w) => has(w.maxPrice) && Number(w.maxPrice) > 0).length;
    const mix = (parts) => `<div class="dv-mix" role="img" aria-label="${parts.map((p) => `${p[0]} ${p[1]}`).join(', ')}">${parts.map((p) => (p[1] ? `<i style="width:${(100 * p[1]) / active.length}%;background:${p[2]}" title="${p[0]} ${p[1]}"></i>` : '')).join('')}</div>`
      + `<div class="dv-legend">${parts.map((p) => `<span style="--c:${p[2]}">${p[0]} ${p[1]}</span>`).join('')}</div>`;
    el.innerHTML = `<h3>📐 활성 감시 ${active.length}개의 범위</h3>${bars}`
      + `<div class="dv-mixrow">지역 조건${mix([['지역 지정', local, '#64748b'], ['전국', active.length - local, '#cbd5e1']])}</div>`
      + `<div class="dv-mixrow">희망가 조건${mix([['금액 이하', capped, '#64748b'], ['무료나눔(0원)', free, '#22a558'], ['제한 없음', active.length - capped - free, '#cbd5e1']])}</div>`;
  }

  function renderWatches(res) {
    const chipsEl = $('kw-chips');
    if (res.status !== 'fulfilled') {
      $('stat-watch').textContent = '—';
      $('stat-watch-sub').textContent = '감시 목록을 불러오지 못했습니다';
      chipsEl.innerHTML = `<p class="state-msg">${esc(res.reason.message || '로드 실패')}</p>`;
      return;
    }
    const watches = res.value.watches;
    const enabled = watches.filter((w) => w.enabled !== false);
    $('stat-watch').textContent = watches.length;
    $('stat-watch-sub').textContent = `활성 ${enabled.length} · 중지 ${watches.length - enabled.length}`;
    renderCoverage(watches);

    if (!watches.length) {
      chipsEl.innerHTML =
        '<p class="state-msg">등록된 감시 항목이 없습니다. ' +
        '<a href="./admin.html">감시 목록 관리</a>에서 추가하세요.</p>';
      return;
    }
    const siteNames = Object.fromEntries((GHData.SITES || []).map((s) => [s.key, s.name]));
    chipsEl.innerHTML = watches
      .map((w) => {
        const off = w.enabled === false;
        const loc = w.location ? ` · ${esc(w.location)}` : ' · 전국';
        const sites = Array.isArray(w.sites) && w.sites.length ? w.sites : ['daangn', 'joongna', 'bunjang'];
        const siteTag = ' · ' + sites.map((k) => esc(siteNames[k] || k)).join('+');
        const hasMaxPrice = w.maxPrice !== undefined && w.maxPrice !== null && w.maxPrice !== '';
        const price = hasMaxPrice
          ? Number(w.maxPrice) === 0
            ? ' · 0원(무료나눔)'
            : ` · ≤${Number(w.maxPrice).toLocaleString('ko-KR')}원`
          : '';
        return `<span class="chip${off ? ' off' : ''}"><span class="dot"></span>${esc(w.keyword)}<span style="opacity:.7">${loc}${siteTag}${price}</span></span>`;
      })
      .join('');
  }

  function renderIssues(res, watchesRes) {
    const listEl = $('recent-list');
    if (res.status !== 'fulfilled') {
      $('stat-open').textContent = '—';
      $('stat-total').textContent = '—';
      $('stat-items').textContent = '—';
      listEl.innerHTML = `<p class="state-msg">${esc(res.reason.message || '이슈 로드 실패')}</p>`;
      const sb = $('site-breakdown');
      if (sb) sb.innerHTML = '<p class="state-msg">사이트별 현황을 불러오지 못했습니다.</p>';
      return;
    }
    const issues = res.value;
    const open = issues.filter((i) => i.state === 'open');
    const totalItems = issues.reduce((s, i) => s + (i.count || 0), 0);
    renderSiteBreakdown(issues);

    $('stat-open').textContent = open.length;
    $('stat-open-sub').textContent = open.length ? '확인이 필요합니다' : '모두 확인됨 🎉';
    $('stat-total').textContent = issues.length;
    $('stat-items').textContent = totalItems;

    // 최근 알림 시각
    if (issues.length) {
      const latest = issues.reduce((a, b) =>
        new Date(a.createdAt) > new Date(b.createdAt) ? a : b
      );
      $('stat-last').textContent = GHData.fmtRelative(latest.createdAt);
      $('stat-last-sub').textContent = GHData.fmtDate(latest.createdAt);
    } else {
      $('stat-last').textContent = '—';
      $('stat-last-sub').textContent = '아직 알림이 없습니다';
    }

    // 키워드별로 "가장 최근" 알림 1건만 남긴다 (같은 키워드 중복 제거).
    const sorted = issues
      .slice()
      .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
    const seenKw = new Set();
    const recent = [];
    for (const it of sorted) {
      // 사이트 + 키워드 조합으로 최신 1건만 (당근/중고나라를 각각 표시)
      const key = `${it.site}::${it.keyword || it.rawTitle}`;
      if (seenKw.has(key)) continue;
      seenKw.add(key);
      recent.push(it);
    }

    if (!recent.length) {
      listEl.innerHTML =
        '<p class="state-msg">아직 매물 알림이 없습니다. 신규 매물이 발견되면 여기에 표시됩니다.</p>';
      return;
    }
    listEl.innerHTML = recent.map(GHData.issueCardHtml).join('');
  }

  load();
})();
