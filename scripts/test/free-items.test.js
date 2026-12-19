'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { formatPrice } = require('../price');
const {
  buildSearchUrl,
  resolveDaangnRegion,
  resolveDaangnRegions,
  matchesWatch,
  parseItems: parseDaangn,
  searchDaangn,
  describeMaxAge,
  isAvailable,
} = require('../daangn');
const { parseItems: parseJoongna } = require('../joongna');
const { parseItems: parseBunjang } = require('../bunjang');
const { buildHtml, buildText } = require('../mailer');

test('0원 감시는 무료 매물만 매칭한다', () => {
  const watch = { keyword: '의자', location: '', maxPrice: 0 };

  assert.equal(matchesWatch({ title: '의자 나눔', priceValue: 0 }, watch), true);
  assert.equal(matchesWatch({ title: '의자 판매', priceValue: 1 }, watch), false);
  assert.equal(matchesWatch({ title: '의자 가격제안', priceValue: null }, watch), false);
});

test('maxPrice 미지정은 기존처럼 가격 제한을 적용하지 않는다', () => {
  assert.equal(
    matchesWatch({ title: '의자 판매', priceValue: 100000 }, { keyword: '의자', location: '' }),
    true
  );
});

test('사이트별 0원 표시를 유지한다', () => {
  assert.equal(formatPrice(0), '나눔');
  assert.equal(formatPrice(0, '0원'), '0원');

  const joongnaHtml = `<script type="application/json">${JSON.stringify({
    id: 10101,
    title: '의자',
    price: 0,
  })}</script>`;
  assert.equal(parseJoongna(joongnaHtml)[0].price, '0원');
  assert.equal(parseJoongna(joongnaHtml)[0].priceValue, 0);

  const bunjang = parseBunjang({ list: [{ pid: 20202, name: '의자', price: 0 }] });
  assert.equal(bunjang[0].price, '0원');
  assert.equal(bunjang[0].priceValue, 0);
});

test('당근 카드의 나눔 문구와 숫자 0 가격을 무료 매물로 파싱한다', () => {
  const cardHtml = `
    <a href="/kr/buy-sell/벽돌-나눔-abc123/">
      <span class="title">벽돌</span>
      <span class="price">나눔</span>
      <span class="region">권선동</span>
    </a>`;
  const card = parseDaangn(cardHtml)[0];
  assert.equal(card.price, '나눔');
  assert.equal(card.priceValue, 0);
  assert.equal(matchesWatch(card, { keyword: '벽돌', location: '', maxPrice: 0 }), true);

  const jsonLd = `<script type="application/ld+json">${JSON.stringify({
    '@type': 'Product',
    name: '무료 벽돌',
    url: '/kr/buy-sell/무료-벽돌-def456/',
    price: 0,
  })}</script>`;
  const numeric = parseDaangn(jsonLd).find((item) => item.id === 'def456');
  assert.ok(numeric);
  assert.equal(numeric.price, '나눔');
  assert.equal(numeric.priceValue, 0);
});

test('당근 카드의 datetime 등록일을 파싱한다', () => {
  const html = `
    <a href="/kr/buy-sell/의자-나눔-date123/">
      <span class="title">의자</span><span class="price">나눔</span>
      <time datetime="2026-08-24T03:00:00Z">2일 전</time>
    </a>`;
  assert.equal(parseDaangn(html)[0].publishedAt, '2026-08-24T03:00:00.000Z');
});

test('무료 모드의 나눔 키워드는 제품명과 무관하게 무료 품목만 허용한다', () => {
  const watch = { keyword: '나눔', location: '', maxPrice: 0 };
  assert.equal(matchesWatch({ title: '벽돌', priceValue: 0 }, watch), true);
  assert.equal(matchesWatch({ title: '벽돌', priceValue: 10000 }, watch), false);
});

test('매탄동 모든 무료나눔 감시는 제품 종류와 다른 동네를 구분한다', () => {
  const watch = {
    keyword: '나눔',
    allItems: true,
    location: '매탄동',
    daangnRegion: '매탄동-4535',
    maxPrice: 0,
  };

  assert.equal(matchesWatch({ title: '책장', region: '매탄3동', priceValue: 0 }, watch), true);
  assert.equal(matchesWatch({ title: '냉장고', region: '매탄동', priceValue: 0 }, watch), true);
  assert.equal(matchesWatch({ title: '책장', region: '매탄동', priceValue: 1000 }, watch), false);
  assert.equal(matchesWatch({ title: '책장', region: '영통동', priceValue: 0 }, watch), false);
});

test('allItems는 일반 검색어도 제품명 필터가 아닌 후보 조회용으로만 사용한다', () => {
  const watch = { keyword: '나눔', allItems: true, location: '', maxPrice: 5000 };
  assert.equal(matchesWatch({ title: '유아용 의자', region: '매탄동', priceValue: 3000 }, watch), true);
});

test('물품명 모두, 0원, 매탄동은 모든 종류의 매탄동 나눔만 매칭한다', () => {
  const watch = {
    keyword: '모두',
    location: '매탄동',
    daangnRegion: '매탄동-4535',
    maxPrice: 0,
  };
  assert.equal(matchesWatch({ title: '소파 나눔', region: '매탄2동', priceValue: 0 }, watch), true);
  assert.equal(matchesWatch({ title: '책상', region: '매탄동', priceValue: 0 }, watch), true);
  assert.equal(matchesWatch({ title: '책상', region: '매탄동', priceValue: 5000 }, watch), false);
  assert.equal(matchesWatch({ title: '책상', region: '원천동', priceValue: 0 }, watch), false);
});

test('물품명 모두인 무료 감시는 당근에서 나눔과 무료 검색 결과를 병합한다', async () => {
  const originalFetch = global.fetch;
  const requestedUrls = [];
  global.fetch = async (url) => {
    requestedUrls.push(url);
    return { ok: true, text: async () => '' };
  };
  try {
    await searchDaangn({ keyword: '모두', location: '매탄동', daangnRegion: '매탄동-4535', maxPrice: 0 });
    assert.deepEqual(requestedUrls, [
      'https://www.daangn.com/kr/buy-sell/?search=%EB%82%98%EB%88%94&in=%EB%A7%A4%ED%83%84%EB%8F%99-4535',
      'https://www.daangn.com/kr/buy-sell/?search=%EB%AC%B4%EB%A3%8C&in=%EB%A7%A4%ED%83%84%EB%8F%99-4535',
    ]);
  } finally {
    global.fetch = originalFetch;
  }
});

test('나눔 등록일 범위는 확인 가능한 날짜에 적용하고 등록일 불명은 놓치지 않는다', () => {
  const now = Date.now();
  const watch = { keyword: '모두', location: '', maxPrice: 0, maxAgeDays: 3 };
  assert.equal(matchesWatch({ title: '의자', priceValue: 0, publishedAt: new Date(now - 86400000).toISOString() }, watch), true);
  assert.equal(matchesWatch({ title: '의자', priceValue: 0, publishedAt: new Date(now - 5 * 86400000).toISOString() }, watch), false);
  assert.equal(matchesWatch({ title: '의자', priceValue: 0 }, watch), true);
});

test('시간 단위 등록일 범위(maxAgeHours)는 지금부터 롤링 윈도우로 적용한다', () => {
  const now = Date.now();
  const watch = { keyword: '모두', location: '', maxPrice: 0, maxAgeHours: 3 };
  // 3시간 이내는 통과, 그 이전은 제외
  assert.equal(matchesWatch({ title: '의자', priceValue: 0, publishedAt: new Date(now - 2 * 3600000).toISOString() }, watch), true);
  assert.equal(matchesWatch({ title: '의자', priceValue: 0, publishedAt: new Date(now - 4 * 3600000).toISOString() }, watch), false);
  // 등록일 불명은 놓치지 않는다
  assert.equal(matchesWatch({ title: '의자', priceValue: 0 }, watch), true);
});

test('등록일 범위는 무료나눔이 아닌(유료) 감시에도 적용된다', () => {
  const now = Date.now();
  // maxPrice 를 두지 않은(=금액 제한 없음) 유료 매물 감시 + 시간 단위 등록일 범위
  const watch = { keyword: '의자', location: '', maxAgeHours: 3 };
  assert.equal(matchesWatch({ title: '의자 판매', priceValue: 50000, publishedAt: new Date(now - 1 * 3600000).toISOString() }, watch), true);
  assert.equal(matchesWatch({ title: '의자 판매', priceValue: 50000, publishedAt: new Date(now - 5 * 3600000).toISOString() }, watch), false);
  // 상한가(maxPrice 양수) 감시 + 일 단위도 동일하게 적용
  const watch2 = { keyword: '의자', location: '', maxPrice: 100000, maxAgeDays: 1 };
  assert.equal(matchesWatch({ title: '의자', priceValue: 90000, publishedAt: new Date(now - 3 * 3600000).toISOString() }, watch2), true);
  assert.equal(matchesWatch({ title: '의자', priceValue: 90000, publishedAt: new Date(now - 3 * 86400000).toISOString() }, watch2), false);
});

test('maxAgeHours 는 maxAgeDays 보다 우선한다', () => {
  const now = Date.now();
  // 시간(1h)이 우선이라 6시간 전 매물은 제외되어야 한다(일=3이 있어도).
  const watch = { keyword: '모두', location: '', maxPrice: 0, maxAgeDays: 3, maxAgeHours: 1 };
  assert.equal(matchesWatch({ title: '의자', priceValue: 0, publishedAt: new Date(now - 30 * 60000).toISOString() }, watch), true);
  assert.equal(matchesWatch({ title: '의자', priceValue: 0, publishedAt: new Date(now - 6 * 3600000).toISOString() }, watch), false);
});

test('거래완료/예약중 매물은 알리지 않고 판매중만 통과시킨다', () => {
  const watch = { keyword: '선반', location: '', maxPrice: 100000 };
  const base = { title: '메탈 선반', region: '매탄동', priceValue: 5000 };
  assert.equal(matchesWatch({ ...base, status: 'Ongoing' }, watch), true);
  assert.equal(matchesWatch({ ...base, status: 'Closed' }, watch), false); // 거래완료
  assert.equal(matchesWatch({ ...base, status: 'Reserved' }, watch), false); // 예약중
  // 상태를 파싱하지 못한(빈 값) 매물은 정상 매물을 놓치지 않도록 통과(fail-open)
  assert.equal(matchesWatch({ ...base, status: '' }, watch), true);
  assert.equal(matchesWatch({ ...base }, watch), true);
});

test('isAvailable: Ongoing 만 판매중으로 본다(상태 불명은 통과)', () => {
  assert.equal(isAvailable({ status: 'Ongoing' }), true);
  assert.equal(isAvailable({ status: 'Closed' }), false);
  assert.equal(isAvailable({ status: 'Reserved' }), false);
  assert.equal(isAvailable({ status: '' }), true);
  assert.equal(isAvailable({}), true);
});

test('RSC 매물 객체에서 상태·등록일·지역을 같은 객체 단위로 파싱한다', () => {
  // 거래완료 매물(1주 전 등록)과 판매중 매물(오늘)이 한 스트림에 섞인 경우.
  // 예전 방식은 등록일을 이웃 매물에서 잘못 가져왔다. 객체 단위 파싱은 섞이지 않는다.
  const stream =
    'self.__next_f.push([1,"...' +
    '{\\"href\\":\\"/kr/buy-sell/5단-메탈-선반-aaa111bbb222/\\",\\"title\\":\\"5단 메탈 선반\\",\\"price\\":\\"5000\\",\\"thumbnail\\":\\"https://img/x.webp\\",\\"status\\":\\"Closed\\",\\"createdAt\\":\\"2026-10-01T00:00:00.000Z\\",\\"region\\":{\\"name\\":\\"매탄동\\"}},' +
    '{\\"href\\":\\"/kr/buy-sell/새-메탈-선반-ccc333dd444/\\",\\"title\\":\\"새 메탈 선반\\",\\"price\\":\\"9000\\",\\"thumbnail\\":\\"https://img/y.webp\\",\\"status\\":\\"Ongoing\\",\\"createdAt\\":\\"2026-10-08T00:00:00.000Z\\",\\"region\\":{\\"name\\":\\"영통동\\"}}' +
    '..."])';
  const items = parseDaangn(stream);
  const closed = items.find((i) => i.id === 'aaa111bbb222');
  const open = items.find((i) => i.id === 'ccc333dd444');
  assert.ok(closed && open, '두 매물 모두 파싱되어야 한다');
  assert.equal(closed.status, 'Closed');
  assert.equal(closed.publishedAt, '2026-10-01T00:00:00.000Z'); // 이웃(10-08) 값이 섞이지 않음
  assert.equal(closed.region, '매탄동');
  assert.equal(open.status, 'Ongoing');
  assert.equal(open.publishedAt, '2026-10-08T00:00:00.000Z');
  // 거래완료는 매칭에서 제외, 판매중은 통과
  const watch = { keyword: '선반', location: '수원시', maxPrice: 100000 };
  assert.equal(matchesWatch(closed, watch), false);
  assert.equal(matchesWatch(open, watch), true);
});

test('동네명 부분일치 오탐을 막는다(인천 부평동 ≠ 수원 평동)', () => {
  const w = { keyword: '메탈선반', location: '수원시' };
  const mk = (region) => ({ title: '5단 메탈 선반', region, status: 'Ongoing', priceValue: 5000 });
  // 수원 권선구의 '평동'이 인천 '부평동'에 부분일치해 수원으로 오매칭되던 문제
  assert.equal(matchesWatch(mk('부평동'), w), false);
  // 진짜 수원 동네는 그대로 매칭
  assert.equal(matchesWatch(mk('평동'), w), true); // 수원 권선구 평동
  assert.equal(matchesWatch(mk('영통동'), w), true);
  assert.equal(matchesWatch(mk('매탄3동'), w), true); // 행정동 표기도 매칭
  assert.equal(matchesWatch(mk('서초동'), w), false); // 서울은 제외
});

test('describeMaxAge 는 시간/일 조건 문구를 만든다', () => {
  assert.equal(describeMaxAge({ maxAgeHours: 3 }), '최근 3시간 이내');
  assert.equal(describeMaxAge({ maxAgeDays: 2 }), '최근 2일 이내');
  assert.equal(describeMaxAge({ maxAgeDays: 3, maxAgeHours: 6 }), '최근 6시간 이내'); // 시간 우선
  assert.equal(describeMaxAge({ maxAgeDays: 0 }), '최근 0일 이내');
  assert.equal(describeMaxAge({}), '');
});

test('영통구 감시는 당근의 서초 기본지역 대신 구 전역 코드를 자동 사용한다', async () => {
  // 구 단위 선택 → 대표 동(매탄동) 하나가 아니라 구 전역 코드로 조회해야 구 전체가 후보에 든다.
  assert.equal(resolveDaangnRegion({ location: '수원시영통구' }), '수원시-영통구-1293');
  assert.equal(
    resolveDaangnRegion({ location: '수원시영통구', daangnRegion: '영통동-1234' }),
    '영통동-1234'
  );

  const originalFetch = global.fetch;
  const requestedUrls = [];
  global.fetch = async (url) => {
    requestedUrls.push(url);
    return { ok: true, text: async () => '' };
  };
  try {
    await searchDaangn({ keyword: '모두', location: '수원시영통구', maxPrice: 0 });
    assert.deepEqual(requestedUrls, [
      'https://www.daangn.com/kr/buy-sell/?search=%EB%82%98%EB%88%94&in=%EC%88%98%EC%9B%90%EC%8B%9C-%EC%98%81%ED%86%B5%EA%B5%AC-1293',
      'https://www.daangn.com/kr/buy-sell/?search=%EB%AC%B4%EB%A3%8C&in=%EC%88%98%EC%9B%90%EC%8B%9C-%EC%98%81%ED%86%B5%EA%B5%AC-1293',
    ]);
  } finally {
    global.fetch = originalFetch;
  }
});

test('시 단위 선택은 시 전역 코드로 조회하고 시내 모든 구를 허용한다', async () => {
  assert.deepEqual(resolveDaangnRegions({ location: '수원시' }), [
    '수원시-4179',
    '수원시-영통구-1293',
    '수원시-권선구-1270',
    '매탄동-4535',
  ]);
  // 코드 미확보 구(장안/팔달)는 시 전역 코드로 폴백한 뒤 location 필터로 좁힌다.
  assert.deepEqual(resolveDaangnRegions({ location: '수원시장안구' }), ['수원시-4179']);

  const originalFetch = global.fetch;
  const requestedUrls = [];
  global.fetch = async (url) => {
    requestedUrls.push(url);
    return { ok: true, text: async () => '' };
  };
  try {
    await searchDaangn({ keyword: '모두', location: '수원시', maxPrice: 0 });
    assert.equal(requestedUrls.length, 8); // 코드 4개 × 검색어 2개
    assert.ok(requestedUrls.some((url) => url.includes('search=%EB%82%98%EB%88%94')));
    assert.ok(requestedUrls.some((url) => url.includes('search=%EB%AC%B4%EB%A3%8C')));
  } finally {
    global.fetch = originalFetch;
  }
});

test('일부 지역 코드가 403이어도 나머지 코드 결과로 계속 검색한다', async () => {
  const originalFetch = global.fetch;
  // 시/구 코드는 403(막힘), 매탄동 코드만 정상 매물을 준다고 가정.
  global.fetch = async (url) => {
    if (url.includes('%EB%A7%A4%ED%83%84%EB%8F%99-4535')) {
      return {
        ok: true,
        text: async () => `
          <a href="/kr/buy-sell/의자-무료나눔-abc123def456/">
            <span class="title">의자 무료나눔</span>
            <span class="price">나눔</span>
            <span class="region">매탄동</span>
          </a>`,
      };
    }
    return { ok: false, status: 403, text: async () => '' };
  };
  try {
    const found = await searchDaangn({ keyword: '모두', allItems: true, location: '수원시', maxPrice: 0 });
    assert.equal(found.length, 1);
    assert.equal(found[0].region, '매탄동');
  } finally {
    global.fetch = originalFetch;
  }
});

test('모든 지역 코드가 실패하면 검색 오류로 처리한다', async () => {
  const originalFetch = global.fetch;
  global.fetch = async () => ({ ok: false, status: 403, text: async () => '' });
  try {
    await assert.rejects(
      searchDaangn({ keyword: '모두', allItems: true, location: '수원시', maxPrice: 0 }),
      /당근마켓 검색 요청 실패/
    );
  } finally {
    global.fetch = originalFetch;
  }
});

test('시 단위 감시는 시내 여러 구 매물을 통과시키되 다른 도시는 막는다', () => {
  const watch = { keyword: '모두', allItems: true, location: '수원시', maxPrice: 0 };
  assert.equal(matchesWatch({ title: '의자 나눔', region: '영통구 매탄동', priceValue: 0 }, watch), true);
  assert.equal(matchesWatch({ title: '책상 나눔', region: '권선구 권선동', priceValue: 0 }, watch), true);
  assert.equal(matchesWatch({ title: '소파 나눔', region: '팔달구 인계동', priceValue: 0 }, watch), true);
  assert.equal(matchesWatch({ title: '책장 나눔', region: '서초4동', priceValue: 0 }, watch), false);
});

test('구 단위 감시는 구 전역 조회 결과에서 다른 구 매물을 걸러낸다', () => {
  // 구 전역 코드는 자동 코드이므로 엄격 대조가 아닌 넓은 location 조건으로 구 범위를 좁힌다.
  const watch = { keyword: '모두', allItems: true, location: '수원시영통구', maxPrice: 0 };
  assert.equal(matchesWatch({ title: '의자 나눔', region: '영통구 영통동', priceValue: 0 }, watch), true);
  assert.equal(matchesWatch({ title: '책상 나눔', region: '권선구 권선동', priceValue: 0 }, watch), false);
});

test('여러 지역 코드를 콤마로 지정하면 각각 조회해 병합한다', async () => {
  const originalFetch = global.fetch;
  const requested = [];
  global.fetch = async (url) => {
    requested.push(url);
    // 지역별로 서로 다른 매물 카드를 반환해 병합/중복제거를 확인한다.
    const id = url.includes('4535') ? 'aaa111' : 'bbb222';
    return {
      ok: true,
      text: async () =>
        `<a href="/kr/buy-sell/item-${id}/"><span class="title">의자 나눔</span><span class="price">나눔</span><span class="region">영통동</span></a>`,
    };
  };
  try {
    const found = await searchDaangn({
      keyword: '모두',
      allItems: true,
      location: '수원시영통구',
      daangnRegion: '매탄동-4535, 영통동-4537',
      maxPrice: 0,
    });
    assert.equal(requested.length, 4);
    assert.equal(found.length, 2);
  } finally {
    global.fetch = originalFetch;
  }
});

test('당근 매탄동 검색은 파싱 가능한 검색 경로와 in 파라미터를 사용한다', () => {
  assert.equal(
    buildSearchUrl('화분', '매탄동-4535'),
    'https://www.daangn.com/kr/buy-sell/?search=%ED%99%94%EB%B6%84&in=%EB%A7%A4%ED%83%84%EB%8F%99-4535'
  );
});

test('지역 검색된 매탄동 화분 무료나눔은 실제 카드 지역까지 일치해야 한다', () => {
  const watch = {
    keyword: '화분',
    location: '수원시영통구',
    daangnRegion: '매탄동-4535',
    maxPrice: 0,
  };
  assert.equal(matchesWatch({ title: '화분 무료나눔', region: '매탄3동', priceValue: 0 }, watch), true);
  assert.equal(matchesWatch({ title: '화분 무료나눔', region: '서초4동', priceValue: 0 }, watch), false);
  assert.equal(matchesWatch({ title: '화분 무료나눔', region: '', priceValue: 0 }, watch), false);
});

test('로그인 쿠키가 있어도 수원시영통구 감시에 서초4동 매물을 허용하지 않는다', () => {
  const watch = { keyword: '테이블', location: '수원시영통구', maxPrice: 0 };
  const item = { title: 'LIVART 원목 좌식 테이블', region: '서초4동', priceValue: 0 };
  assert.equal(matchesWatch(item, watch), false);
});

test('당근 검색 전체 흐름에서도 쿠키 응답의 서초4동 매물을 차단한다', async () => {
  const originalFetch = global.fetch;
  const originalCookie = process.env.DAANGN_COOKIE;
  process.env.DAANGN_COOKIE = 'session=test';
  global.fetch = async () => ({
    ok: true,
    text: async () => `
      <a href="/kr/buy-sell/LIVART-원목-좌식-테이블-cookie123/">
        <span class="title">LIVART 원목 좌식 테이블</span>
        <span class="price">나눔</span>
        <span class="region">서초4동</span>
      </a>`,
  });

  try {
    const found = await searchDaangn({
      keyword: '테이블',
      location: '수원시영통구',
      maxPrice: 0,
    });
    assert.deepEqual(found, []);
  } finally {
    global.fetch = originalFetch;
    if (originalCookie === undefined) delete process.env.DAANGN_COOKIE;
    else process.env.DAANGN_COOKIE = originalCookie;
  }
});

test('수원시(시 전체) 감시는 모든 구·동 매물을 매칭하고 타 지역은 제외한다', () => {
  const watch = { keyword: '모두', allItems: true, location: '수원시', maxPrice: 0 };
  // 4개 구 각각의 동 매물이 모두 통과해야 한다.
  assert.equal(matchesWatch({ title: '책상', region: '수원시 영통구 매탄동', priceValue: 0 }, watch), true);
  assert.equal(matchesWatch({ title: '의자', region: '권선동', priceValue: 0 }, watch), true); // 권선구
  assert.equal(matchesWatch({ title: '책장', region: '정자동', priceValue: 0 }, watch), true); // 장안구
  assert.equal(matchesWatch({ title: '선반', region: '행궁동', priceValue: 0 }, watch), true); // 팔달구
  // 수원이 아닌 지역은 걸러진다.
  assert.equal(matchesWatch({ title: '테이블', region: '서초4동', priceValue: 0 }, watch), false);
  // 지역 정보가 없는 카드는 오알림 방지를 위해 제외한다.
  assert.equal(matchesWatch({ title: '테이블', region: '', priceValue: 0 }, watch), false);
});

test('수원시 감시는 당근 기본지역(서초4동) 대신 시 전역 코드로 조회한다', () => {
  // 대표 동(매탄동) 하나가 아니라 시 전역 코드를 써야 시내 모든 구/동이 후보에 든다.
  assert.equal(resolveDaangnRegion({ location: '수원시' }), '수원시-4179');
  // 사용자가 지정한 지역 코드는 그대로 우선한다.
  assert.equal(
    resolveDaangnRegion({ location: '수원시', daangnRegion: '권선동-1234' }),
    '권선동-1234'
  );
});

test('location이 비어 있거나 미등록이어도 당근 기본지역(서초4동) 대신 매탄동-4535로 조회한다', async () => {
  assert.deepEqual(resolveDaangnRegions({ location: '' }), ['매탄동-4535']);
  assert.deepEqual(resolveDaangnRegions({}), ['매탄동-4535']);
  assert.equal(resolveDaangnRegion({ location: '' }), '매탄동-4535');
  // 자동 코드가 없는 미등록 지역도 in= 을 생략하지 않고 매탄동-4535로 폴백한다.
  assert.deepEqual(resolveDaangnRegions({ location: '김천시' }), ['매탄동-4535']);
  // 사용자가 직접 지정한 지역 코드는 여전히 우선한다.
  assert.deepEqual(resolveDaangnRegions({ location: '', daangnRegion: '영통동-4537' }), ['영통동-4537']);

  const originalFetch = global.fetch;
  const requestedUrls = [];
  global.fetch = async (url) => {
    requestedUrls.push(url);
    return {
      ok: true,
      text: async () => `
        <a href="/kr/buy-sell/S24-256GB-abc123def456/">
          <span class="title">S24+ 256GB 팝니다</span>
          <span class="price">400,000원</span>
          <span class="region">대전 유성구</span>
        </a>`,
    };
  };
  try {
    const found = await searchDaangn({ keyword: 'S24+ 256', location: '', maxPrice: 500000 });
    assert.deepEqual(requestedUrls, [
      'https://www.daangn.com/kr/buy-sell/?search=S24%2B%20256&in=%EB%A7%A4%ED%83%84%EB%8F%99-4535',
    ]);
    // 전국 감시(location 빈 값)는 매탄동으로 조회해도 타 지역 매물을 그대로 허용한다.
    assert.equal(found.length, 1);
    assert.equal(found[0].region, '대전 유성구');
  } finally {
    global.fetch = originalFetch;
  }
});

test('전국 감시는 타 지역 매물을 허용하고, 미등록 지역 감시는 지역 대조로 타 동네를 걸러낸다', () => {
  const nationwide = { keyword: 'S24+ 256', location: '', maxPrice: 500000 };
  assert.equal(
    matchesWatch({ title: 'S24+ 256GB 팝니다', region: '대전 유성구', priceValue: 400000 }, nationwide),
    true
  );
  const unmapped = { keyword: 'S24+ 256', location: '김천시', maxPrice: 500000 };
  assert.equal(
    matchesWatch({ title: 'S24+ 256GB 팝니다', region: '매탄동', priceValue: 400000 }, unmapped),
    false
  );
});

test('알림 이메일 하단에 중고 알리미 대시보드 링크를 표시한다', () => {
  const watch = { keyword: '화분', location: '매탄동' };
  const items = [{ id: 'item1', title: '화분 나눔', url: 'https://example.com/item1' }];
  const dashboard = 'https://leemgs.github.io/used-notifier/';

  const html = buildHtml(watch, items, '구매 가능할까요?', '당근마켓');
  const text = buildText(watch, items, '구매 가능할까요?', '당근마켓', { key: 'daangn' });

  assert.match(html, new RegExp(`href="${dashboard}"`));
  assert.match(html, /중고 알리미 대시보드 열기/);
  assert.match(text, new RegExp(`중고 알리미 대시보드: ${dashboard}`));
});
