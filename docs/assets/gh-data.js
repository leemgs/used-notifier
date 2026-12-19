'use strict';

/**
 * 대시보드 / 매물 알림 페이지가 공유하는 데이터 접근 모듈.
 * 공개 저장소이므로 토큰 없이 브라우저에서 직접 읽는다.
 *   - 감시 목록: raw.githubusercontent 의 config/watches.json
 *   - 매물 알림: GitHub Issues API (라벨: 당근마켓-알림)
 */
const GHData = (function () {
  // 저장소를 GitHub Pages URL(owner.github.io/repo)에서 유추 → 레포 이름변경에도 안전.
  const REPO = (function () {
    try {
      const host = location.hostname;
      const seg = location.pathname.split('/').filter(Boolean)[0];
      if (host.endsWith('github.io') && seg) return host.split('.')[0] + '/' + seg;
    } catch (_) {}
    return 'leemgs/used-notifier';
  })();
  const BRANCH = 'main';

  // 사이트(소스)별 이슈 라벨
  const SITES = [
    { key: 'daangn', name: '당근마켓', label: '당근마켓-알림' },
    { key: 'joongna', name: '중고나라', label: '중고나라-알림' },
    { key: 'bunjang', name: '번개장터', label: '번개장터-알림' },
  ];
  const SITE_BY_LABEL = Object.fromEntries(SITES.map((s) => [s.label, s]));
  const SITE_BY_KEY = Object.fromEntries(SITES.map((s) => [s.key, s]));

  const RAW_CONFIG = `https://raw.githubusercontent.com/${REPO}/${BRANCH}/config/watches.json`;

  async function fetchWatches() {
    const res = await fetch(RAW_CONFIG, { cache: 'no-store' });
    if (!res.ok) throw new Error(`watches.json 로드 실패 (HTTP ${res.status})`);
    const cfg = await res.json();
    return {
      watches: Array.isArray(cfg.watches) ? cfg.watches : [],
      config: cfg,
    };
  }

  // 미인증 GitHub API 한도(60회/시간·IP)를 아끼기 위한 세션 캐시.
  // 회사망 공유 IP 환경에서 한도 초과 안내가 자주 뜨는 것을 완화한다.
  const CACHE_KEY = `ghIssues:${REPO}`;
  const CACHE_TTL_MS = 5 * 60 * 1000; // 5분 (여러 쪽을 읽으므로 한도 보호를 위해 조금 길게)

  function readIssuesCache() {
    try {
      const raw = sessionStorage.getItem(CACHE_KEY);
      if (!raw) return null;
      const { t, data } = JSON.parse(raw);
      if (!t || Date.now() - t > CACHE_TTL_MS || !Array.isArray(data)) return null;
      return data;
    } catch (_) {
      return null;
    }
  }

  function writeIssuesCache(data) {
    try {
      sessionStorage.setItem(CACHE_KEY, JSON.stringify({ t: Date.now(), data }));
    } catch (_) {
      /* 저장 실패(용량/프라이빗 모드)는 무시 */
    }
  }

  // 이슈에 우리 사이트 라벨(당근/중고나라/번개장터)이 하나라도 붙어 있는지.
  function hasSiteLabel(issue) {
    return (issue.labels || [])
      .map((l) => (typeof l === 'string' ? l : l && l.name))
      .some((n) => SITE_BY_LABEL[n]);
  }

  // 이슈를 GitHub API 로 모두 받아 클라이언트에서 사이트별로 분류한다.
  // 예전에는 per_page=100 한 페이지만 읽어, 알림 이슈가 100건을 넘으면 오래된 이슈가
  // 목록에서 통째로 사라졌다(2026-12 기준 320건 이상). Link 헤더의 rel="next" 를 따라
  // 페이지를 차례로 읽되, 미인증 API 한도(시간당 60회)를 아끼기 위해 최대 MAX_PAGES 쪽까지만 읽는다.
  const MAX_PAGES = 8;
  async function fetchIssues(force) {
    if (!force) {
      const cached = readIssuesCache();
      if (cached) return cached;
    }

    const out = [];
    let nextUrl = `https://api.github.com/repos/${REPO}/issues?state=all&per_page=100`;
    for (let page = 0; page < MAX_PAGES && nextUrl; page++) {
      let res;
      try {
        res = await fetch(nextUrl, { headers: { Accept: 'application/vnd.github+json' } });
      } catch (e) {
        if (out.length) break; // 첫 쪽을 받은 뒤 네트워크 오류면 받은 것만 보여준다
        throw new Error('네트워크 오류로 이슈 목록을 불러오지 못했습니다.');
      }
      if (!res.ok) {
        // 첫 쪽이 실패하면 오류를 알리고, 다음 쪽부터 실패하면(한도 초과 등) 받은 것만 보여준다.
        if (!out.length) {
          if (res.status === 403) {
            throw new Error('GitHub API 요청 한도를 초과했습니다. 잠시 후 다시 시도하세요.');
          }
          throw new Error(`이슈 목록 로드 실패 (HTTP ${res.status})`);
        }
        break;
      }
      const arr = await res.json();
      if (!Array.isArray(arr) || !arr.length) break;
      // PR 제외 + 우리 라벨이 붙은 이슈만. site 인자 없이 넘기면 parseIssue 가 라벨로 사이트를 유추.
      for (const it of arr) {
        if (!it.pull_request && hasSiteLabel(it)) out.push(parseIssue(it));
      }
      const link = res.headers.get('link') || '';
      const m = link.match(/<([^>]+)>;\s*rel="next"/);
      // Link 헤더를 읽지 못하는 환경(CORS 노출 제한 등)에서는 100건이 꽉 찬 경우에 한해 다음 page 로 이어 간다.
      nextUrl = m ? m[1] : arr.length === 100 ? `https://api.github.com/repos/${REPO}/issues?state=all&per_page=100&page=${page + 2}` : null;
    }
    writeIssuesCache(out);
    return out;
  }

  // 제목 형식: [당근마켓 신규] '키워드' (지역) N건 · YYYY-MM-DD
  function parseIssue(issue, site) {
    const m = (issue.title || '').match(/'([^']*)'\s*\(([^)]*)\)\s*(\d+)\s*건/);
    // site 인자가 없으면 라벨에서 유추
    let resolved = site;
    if (!resolved) {
      const labels = (issue.labels || []).map((l) => (typeof l === 'string' ? l : l.name));
      resolved = labels.map((n) => SITE_BY_LABEL[n]).find(Boolean) || SITE_BY_KEY.daangn;
    }
    if (!resolved) resolved = SITE_BY_KEY.daangn;
    return {
      number: issue.number,
      rawTitle: issue.title || '',
      url: issue.html_url,
      state: issue.state, // 'open' | 'closed'
      createdAt: issue.created_at,
      site: resolved.key,
      siteName: resolved.name,
      keyword: m ? m[1] : '',
      location: m ? m[2] : '',
      count: m ? parseInt(m[3], 10) : null,
      items: parseItems(issue.body),
    };
  }

  // 이슈 본문(마크다운)에서 매물 항목들을 파싱한다.
  // 형식:  ### 1. 제목 / - 가격: .. / - 지역: .. / - (사이트명) 매물 보기: URL / - 💬 빠른 채팅: URL
  // 사이트별 본문에는 링크 줄이 "- 당근마켓 매물 보기:" · "- 중고나라 매물 보기:" · "- 번개장터 매물 보기:" 처럼
  // 사이트명이 앞에 붙는다(예전 정규식은 사이트명 없는 "- 매물 보기:" 만 읽어 링크를 모두 놓쳤다).
  function parseItems(body) {
    if (!body) return [];
    const blocks = String(body).split(/(?:^|\n)###\s+/).filter((b, i) => i > 0); // 첫 블록(인트로) 제외
    return blocks.map((blk) => {
      const lines = blk.split('\n');
      const item = {
        title: lines[0].replace(/^\d+\.\s*/, '').trim(),
        price: '',
        region: '',
        posted: '',
        url: '',
        chat: '',
      };
      let mm;
      for (const ln of lines.slice(1)) {
        if ((mm = ln.match(/^-\s*가격:\s*(.+)$/))) item.price = mm[1].trim();
        else if ((mm = ln.match(/^-\s*지역:\s*(.+)$/))) item.region = mm[1].trim();
        else if ((mm = ln.match(/^-\s*(?:등록일|등록일시):\s*(.+)$/))) item.posted = mm[1].trim();
        else if ((mm = ln.match(/^-\s*(?:.+?\s+)?매물\s*보기:\s*(.+)$/))) item.url = mm[1].trim();
        else if ((mm = ln.match(/빠른\s*채팅:\s*(.+)$/))) item.chat = mm[1].trim();
      }
      return item;
    });
  }

  // 이슈 1건을 카드(헤더 + 매물 테이블)로 렌더링. 대시보드/매물알림 페이지 공용.
  function issueCardHtml(it) {
    const badge =
      it.state === 'open'
        ? '<span class="badge open">열림</span>'
        : '<span class="badge closed">닫힘</span>';
    const siteBadge = it.siteName
      ? `<span class="badge site site-${it.site}">${escapeHtml(it.siteName)}</span>`
      : '';
    const cnt = it.count != null ? `<span class="badge count">${it.count}건</span>` : '';
    const kw = it.keyword ? `<b>${escapeHtml(it.keyword)}</b>` : escapeHtml(it.rawTitle);
    const loc = it.location ? escapeHtml(it.location) : '전국';
    const issueUrl = safeHttpUrl(it.url);

    let table = '';
    const items = it.items || [];
    if (items.length) {
      const rows = items
        .map((m, i) => {
          const itemUrl = safeHttpUrl(m.url);
          const chatUrl = safeHttpUrl(m.chat);
          const link = itemUrl
            ? `<a href="${escapeHtml(itemUrl)}" target="_blank" rel="noopener">🔗 보기</a>`
            : '—';
          const chat = chatUrl
            ? `<a href="${escapeHtml(chatUrl)}" target="_blank" rel="noopener">💬 채팅</a>`
            : '—';
          return (
            `<tr><td>${i + 1}</td><td class="it-title">${escapeHtml(m.title || '(제목 없음)')}</td>` +
            `<td>${escapeHtml(m.price || '-')}</td><td>${escapeHtml(m.region || '-')}</td>` +
            `<td>${link}</td><td>${chat}</td></tr>`
          );
        })
        .join('');
      table =
        '<div class="table-scroll"><table class="item-table"><thead><tr>' +
        '<th>#</th><th>제목</th><th>가격</th><th>지역</th><th>매물</th><th>빠른채팅</th>' +
        '</tr></thead><tbody>' +
        rows +
        '</tbody></table></div>';
    }

    return (
      '<div class="issue-item static">' +
      `<div class="issue-top">${siteBadge}${badge}${cnt}<span class="issue-title">${kw} · ${loc}</span></div>` +
      `<div class="issue-meta"><span>#${it.number}</span>` +
      `<span>🕑 ${fmtRelative(it.createdAt)}</span>` +
      `<span>${fmtDate(it.createdAt)}</span>` +
      (issueUrl
        ? `<a href="${escapeHtml(issueUrl)}" target="_blank" rel="noopener" class="issue-link">GitHub 이슈 ↗</a>`
        : '') +
      '</div>' +
      table +
      '</div>'
    );
  }

  function fmtDate(iso) {
    if (!iso) return '';
    const d = new Date(iso);
    const p = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
  }

  function fmtRelative(iso) {
    if (!iso) return '';
    const diff = Date.now() - new Date(iso).getTime();
    const min = Math.floor(diff / 60000);
    if (min < 1) return '방금 전';
    if (min < 60) return `${min}분 전`;
    const hr = Math.floor(min / 60);
    if (hr < 24) return `${hr}시간 전`;
    const day = Math.floor(hr / 24);
    if (day < 30) return `${day}일 전`;
    return fmtDate(iso).slice(0, 10);
  }

  function escapeHtml(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
    }[c]));
  }

  // 이슈 본문에 적힌 링크는 http(s) 주소만 허용한다(javascript: 등 위험한 스킴 차단).
  function safeHttpUrl(u) {
    const s = String(u == null ? '' : u).trim();
    return /^https?:\/\//i.test(s) ? s : '';
  }

  return {
    REPO, SITES, SITE_BY_KEY,
    fetchWatches, fetchIssues, issueCardHtml, fmtDate, fmtRelative, escapeHtml, safeHttpUrl,
  };
})();
