'use strict';

/* 매물 알림: GitHub 이슈(라벨 당근마켓-알림) 목록을 필터/검색해서 보여준다. */
(function () {
  const $ = (id) => document.getElementById(id);
  const esc = GHData.escapeHtml;

  let all = [];
  let stateFilter = 'open'; // open | closed | all
  let siteFilter = new URLSearchParams(location.search).get('site') || 'all'; // daangn | joongna | bunjang | all
  if (siteFilter !== 'all' && !(GHData.SITE_BY_KEY && GHData.SITE_BY_KEY[siteFilter])) siteFilter = 'all'; // 알 수 없는 ?site= 값은 전체로
  let keyword = '';
  let lastRows = [];

  const listEl = $('issue-list');
  const searchEl = $('search');
  const countEl = $('result-count');
  const titleEl = $('page-title');
  const csvBtn = $('csv-btn');
  if (csvBtn) csvBtn.addEventListener('click', downloadCsv);

  // 사이트에 맞춰 제목 갱신
  function siteName(key) {
    const s = (GHData.SITES || []).find((x) => x.key === key);
    return s ? s.name : '전체';
  }
  const SITE_EMOJI = { daangn: '🥕', joongna: '🟢', bunjang: '⚡' };
  if (titleEl) {
    titleEl.textContent =
      siteFilter === 'all' ? '🔔 매물 알림' : `${SITE_EMOJI[siteFilter] || '🔔'} ${siteName(siteFilter)} 알림`;
  }

  async function load(force) {
    listEl.innerHTML = '<p class="state-msg"><span class="spinner"></span> 불러오는 중…</p>';
    try {
      all = await GHData.fetchIssues(force);
      render();
    } catch (e) {
      listEl.innerHTML = `<p class="state-msg">${esc(e.message)}</p>`;
      countEl.textContent = '';
    }
  }

  function render() {
    let rows = all.filter(
      (it) =>
        (stateFilter === 'all' || it.state === stateFilter) &&
        (siteFilter === 'all' || it.site === siteFilter)
    );
    if (keyword) {
      const q = keyword.toLowerCase();
      rows = rows.filter(
        (it) =>
          String(it.keyword || '').toLowerCase().includes(q) ||
          String(it.location || '').toLowerCase().includes(q) ||
          String(it.rawTitle || '').toLowerCase().includes(q)
      );
    }
    rows.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
    lastRows = rows;

    countEl.textContent = `${rows.length}건`;
    if (csvBtn) csvBtn.disabled = rows.length === 0;

    if (!rows.length) {
      listEl.innerHTML =
        '<p class="state-msg">조건에 맞는 알림이 없습니다.</p>';
      return;
    }
    listEl.innerHTML = rows.map(GHData.issueCardHtml).join('');
  }

  // 현재 화면에 보이는(필터 적용된) 알림 목록을 CSV 로 내려받는다.
  function downloadCsv() {
    if (!lastRows.length) return;
    const cell = (v) => '"' + String(v == null ? '' : v).replace(/\s+/g, ' ').trim().replace(/"/g, '""') + '"';
    const header = ['번호', '사이트', '키워드', '지역', '건수', '상태', '알림시각', '제목', '매물수', '링크'];
    const lines = [header.map(cell).join(',')];
    for (const it of lastRows) {
      lines.push([
        it.number, it.siteName || it.site, it.keyword, it.location, it.count == null ? '' : it.count,
        it.state === 'open' ? '열림' : '닫힘', GHData.fmtDate(it.createdAt), it.rawTitle,
        (it.items || []).length, it.url,
      ].map(cell).join(','));
    }
    const blob = new Blob(['\ufeff' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `used-notifier_alerts_${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  // 상태 세그먼트 버튼
  document.querySelectorAll('.seg-state button').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.seg-state button').forEach((b) => b.classList.remove('on'));
      btn.classList.add('on');
      stateFilter = btn.dataset.state;
      render();
    });
  });

  // 사이트 세그먼트 버튼 (초기 선택은 ?site 값에 맞춤)
  document.querySelectorAll('.seg-site button').forEach((btn) => {
    btn.classList.toggle('on', btn.dataset.site === siteFilter);
    btn.addEventListener('click', () => {
      document.querySelectorAll('.seg-site button').forEach((b) => b.classList.remove('on'));
      btn.classList.add('on');
      siteFilter = btn.dataset.site;
      render();
    });
  });

  // 검색
  searchEl.addEventListener('input', () => {
    keyword = searchEl.value.trim();
    render();
  });

  $('reload-btn').addEventListener('click', () => load(true));

  load();
})();
