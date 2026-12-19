'use strict';

// docs/assets/gh-data.js 검증: 이슈 목록 페이지네이션, 본문(매물) 파싱, 링크 스킴 안전성
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const SRC = fs.readFileSync(path.join(__dirname, '../../docs/assets/gh-data.js'), 'utf8');

function loadWith(fetchImpl) {
  const store = new Map();
  const sandbox = {
    console, URL, Date, JSON, Math, Number, String, Object, Array, Set, Map, Promise, RegExp, Error,
    location: { hostname: 'leemgs.github.io', pathname: '/used-notifier/index.html' },
    sessionStorage: {
      getItem: (k) => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => store.set(k, String(v)),
    },
    fetch: fetchImpl,
  };
  vm.createContext(sandbox);
  vm.runInContext(SRC + '\nthis.GHData = GHData;', sandbox);
  return sandbox.GHData;
}

const BODY_DAANGN = [
  '**사이트:** `당근마켓` · **키워드:** `나눔` · **지역:** `수원시` · **등록일:** 최근 1일 이내',
  '',
  '당근마켓에 조건에 맞는 신규 매물 **2건**이 올라왔습니다.',
  '',
  '### 1. 퀸 사이즈침대 무료나눔',
  '- 가격: 나눔',
  '- 지역: 인계동',
  '- 등록일: 2026. 12. 18. PM 8:10:18',
  '- 당근마켓 매물 보기: https://www.daangn.com/kr/buy-sell/abc/',
  '- 💬 빠른 채팅: https://leemgs.github.io/used-notifier/chat.html?url=x&site=daangn',
  '',
  '### 2. 서랍장 나눔합니다',
  '- 가격: 나눔',
  '- 지역: 영통동',
  '- 중고나라 매물 보기: javascript:alert(1)',
  '- 💬 빠른 채팅: javascript:alert(2)',
].join('\n');

const issue = (n, extra = {}) => ({
  number: n,
  title: "[당근마켓 신규] '나눔' (수원시) 1건 · 2026-12-18",
  html_url: `https://github.com/leemgs/used-notifier/issues/${n}`,
  state: 'open',
  created_at: '2026-12-18T00:00:00Z',
  labels: [{ name: '당근마켓-알림' }],
  body: BODY_DAANGN,
  ...extra,
});

test('이슈 본문의 사이트명이 붙은 "매물 보기" 링크를 읽는다', () => {
  const GHData = loadWith(async () => ({ ok: true, status: 200, headers: { get: () => null }, json: async () => [issue(1)] }));
  return GHData.fetchIssues(true).then((list) => {
    const html = GHData.issueCardHtml(list[0]);
    assert.match(html, /href="https:\/\/www\.daangn\.com\/kr\/buy-sell\/abc\/"/);
    assert.match(html, /🔗 보기/);
    assert.match(html, /💬 채팅/);
  });
});

test('이슈 개수가 100건을 넘으면 Link 헤더의 다음 쪽까지 이어 읽는다', async () => {
  let calls = 0;
  const GHData = loadWith(async (url) => {
    calls += 1;
    const page = Number(new URL(url).searchParams.get('page') || 1);
    const start = (page - 1) * 100;
    const arr = [];
    for (let i = 0; i < 100 && start + i < 230; i += 1) arr.push(issue(start + i + 1));
    const next = arr.length === 100 && page < 3
      ? `<https://api.github.com/repos/leemgs/used-notifier/issues?state=all&per_page=100&page=${page + 1}>; rel="next"`
      : null;
    return { ok: true, status: 200, headers: { get: (k) => (k.toLowerCase() === 'link' ? next : null) }, json: async () => arr };
  });
  const list = await GHData.fetchIssues(true);
  assert.equal(list.length, 230);
  assert.equal(calls, 3);
});

test('Link 헤더가 없어도 100건이 꽉 찬 쪽은 다음 page 로 이어 읽는다', async () => {
  let calls = 0;
  const GHData = loadWith(async (url) => {
    calls += 1;
    const page = Number(new URL(url).searchParams.get('page') || 1);
    const start = (page - 1) * 100;
    const arr = [];
    for (let i = 0; i < 100 && start + i < 130; i += 1) arr.push(issue(start + i + 1));
    return { ok: true, status: 200, headers: { get: () => null }, json: async () => arr };
  });
  const list = await GHData.fetchIssues(true);
  assert.equal(list.length, 130);
  assert.equal(calls, 2);
});

test('두 번째 쪽에서 오류가 나면 받은 데까지만 보여 준다', async () => {
  const GHData = loadWith(async (url) => {
    const page = Number(new URL(url).searchParams.get('page') || 1);
    if (page === 1) {
      const arr = [];
      for (let i = 0; i < 100; i += 1) arr.push(issue(i + 1));
      return { ok: true, status: 200, headers: { get: () => null }, json: async () => arr };
    }
    return { ok: false, status: 403, headers: { get: () => null }, json: async () => ({}) };
  });
  const list = await GHData.fetchIssues(true);
  assert.equal(list.length, 100);
});

test('위험한 링크 스킴(javascript:)은 렌더링하지 않는다', async () => {
  const GHData = loadWith(async () => ({ ok: true, status: 200, headers: { get: () => null }, json: async () => [issue(1)] }));
  assert.equal(GHData.safeHttpUrl('javascript:alert(1)'), '');
  assert.equal(GHData.safeHttpUrl(' https://a.example/x '), 'https://a.example/x');
  const html = GHData.issueCardHtml({
    number: 1, rawTitle: 't', url: 'javascript:alert(1)', state: 'open', createdAt: '2026-12-18T00:00:00Z',
    site: 'daangn', siteName: '당근마켓', keyword: 'k', location: 'l', count: 1,
    items: [{ title: 't', price: '0원', region: 'r', url: 'javascript:alert(1)', chat: 'javascript:alert(2)' }],
  });
  assert.ok(!html.includes('javascript:'), 'javascript: 스킴이 href 에 들어가면 안 된다');
});
