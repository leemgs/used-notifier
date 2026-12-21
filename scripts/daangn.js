'use strict';

/**
 * 당근마켓(중고거래) 검색 및 파싱 모듈.
 *
 * 당근마켓 웹 검색 페이지를 가져와서 매물 목록을 구조화된 객체 배열로 변환한다.
 * 당근마켓은 SSR(Next.js 계열) 페이지이므로 다음 순서로 데이터를 추출한다.
 *   1) JSON-LD (<script type="application/ld+json">) 의 ItemList / Product
 *   2) __NEXT_DATA__ 등 페이지에 임베드된 JSON
 *   3) 위 방법이 실패하면 매물 링크(<a href>) 기반 정규식 파싱 (폴백)
 *
 * 마크업이 바뀌면 parseItems() 내부의 추출기만 손보면 된다.
 */

// 시/도 → 시/군/구 → 읍/면/동 데이터 (시 단위 입력을 동 목록으로 확장해 매칭)
let REGIONS = {};
try {
  REGIONS = require('./regions-data');
} catch (_) {
  /* 데이터 파일이 없어도 기본 매칭은 동작 */
}

// 가격 정규화 유틸 (당근/중고나라 공용)
const { formatPrice, parsePriceValue } = require('./price');
// 상대 시간 문구("3분 전", "방금 전" 등) 해석 (등록일 범위 필터용)
const { parseRelativeMinutes } = require('./free');

// 검색 URL 템플릿. {kw} 는 URL 인코딩된 키워드로 치환된다.
// 기존 경로(/kr/buy-sell/)는 SSR 로 매물 데이터를 실어주어 서버측 파싱이 가능하며,
//   in=<지역코드>(예: 매탄동-4535)를 붙이면 그 동네로 검색된다(로그인 불필요, 실측 확인).
//   지역코드 없이 호출하면 기본지역(서초4동) 결과가 나온다.
// 참고: 신형 경로(/kr/buy-sell/s/)도 in= 를 반영하지만 결과가 클라이언트 렌더링 +
//   PoW(봇 차단)로 보호돼 서버측 파싱이 불가하므로 사용하지 않는다.
// 환경변수 DAANGN_SEARCH_URL 로 재정의 가능.
const DEFAULT_SEARCH_URL = 'https://www.daangn.com/kr/buy-sell/?search={kw}';

// 당근 검색은 in=이 없으면 실행 환경과 무관하게 서초4동 결과를 돌려준다. 관리 화면에서
// 시/군/구만 선택한 기존 감시도 엉뚱한 기본 지역으로 조회되지 않도록 지역 코드를 자동 지정한다.
//
// ⚠️ 핵심: 당근의 in= 코드는 "동 단위"(예: 매탄동-4535)뿐 아니라 "구 단위"(예:
//   수원시-영통구-1293)·"시 단위"(예: 수원시-4179) 코드도 지원한다. 동 코드 하나로 조회하면
//   그 동네 반경 매물만 나오므로, 시/군/구 전체를 선택했는데도 대표 동(매탄동) 매물만 오는
//   문제가 생긴다. 따라서 선택한 행정 단위에 맞는 코드(시→시 코드, 구→구 코드)를 사용한다.
// 값은 코드 배열이다(여러 코드를 조회해 병합·중복제거). 대부분 한 개면 충분하지만, 구 전역
//   코드를 확보하지 못한 구는 시 전역 코드로 넓게 조회한 뒤 location 필터로 범위를 좁힌다.
// 사용자가 daangnRegion을 직접 지정하면(문자열/콤마구분/배열) 그 값을 항상 우선한다.
const DEFAULT_REGIONS_BY_LOCATION = Object.freeze({
  // 시 전역 결과 한 페이지만 조회하면 인기순/검색 랭킹 때문에 일부 구의 신규 매물이 잘린다.
  // 시 코드와 확인된 구 코드를 함께 조회해 수원시 전체의 후보 풀을 넓힌다.
  // 매탄동-4535 는 SSR 파싱이 검증된 동 코드로, 시/구 코드가 막히거나 파싱 불가한 응답을
  //   줄 때도 최소한 수원 중심부 매물은 확보하는 안전판이다(여러 코드는 병합·중복제거).
  수원시: ['수원시-4179', '수원시-영통구-1293', '수원시-권선구-1270', '매탄동-4535'],
  // 구 단위 선택: 해당 구 전역 코드로 조회한다(대표 동 하나에 고정하지 않는다).
  수원시영통구: ['수원시-영통구-1293'],
  영통구: ['수원시-영통구-1293'],
  수원시권선구: ['수원시-권선구-1270'],
  권선구: ['수원시-권선구-1270'],
  // 구 전역 코드를 아직 확보하지 못한 구는 시 전역 코드로 조회하고, 이후 location 필터가
  //   해당 구 범위로 좁힌다(다른 구 매물은 지역 대조에서 걸러진다).
  수원시장안구: ['수원시-4179'],
  장안구: ['수원시-4179'],
  수원시팔달구: ['수원시-4179'],
  팔달구: ['수원시-4179'],
});

// location이 비어 있거나(전국 감시) 자동 코드가 없는 지역일 때 in= 없이 조회하면 당근 서버가
// 실행 환경과 무관하게 기본지역(서초4동) 결과를 돌려준다. 그 대신 SSR 파싱이 검증된 수원
// 매탄동 코드를 기본 조회 지역으로 사용한다. 전국 감시의 지역 대조는 matchesWatch가 담당한다.
const DEFAULT_DAANGN_REGION = '매탄동-4535';

// 지역 코드가 시/도만 알려진 경우 그 시 전역 코드로 폴백 (예: '수원시XX동' → 수원시-4179).
const CITY_FALLBACK_CODE = Object.freeze({
  수원시: '수원시-4179',
});

// 매물 상세 페이지의 기본 도메인 (상대경로 -> 절대경로 변환용)
const BASE_URL = 'https://www.daangn.com';

const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 ' +
  '(KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36';

/**
 * 검색어로 당근마켓 검색 결과 HTML 을 가져온다.
 * @param {string} keyword
 * @returns {Promise<string>} HTML 문자열
 */
function buildSearchUrl(keyword, region) {
  const template = process.env.DAANGN_SEARCH_URL || DEFAULT_SEARCH_URL;
  let url = template.replaceAll('{kw}', encodeURIComponent(keyword));
  if (region) url += `${url.includes('?') ? '&' : '?'}in=${encodeURIComponent(region)}`;
  return url;
}

// daangnRegion 입력(문자열/콤마구분 문자열/배열)을 코드 배열로 정규화한다.
function parseRegionList(value) {
  if (Array.isArray(value)) {
    return value.map((v) => String(v || '').trim()).filter(Boolean);
  }
  return String(value || '')
    .split(',')
    .map((v) => v.trim())
    .filter(Boolean);
}

// 사용자가 직접 지정한 지역 코드만 반환(자동 대표 코드는 제외). 엄격 지역 대조에 쓴다.
function explicitRegions(watch) {
  return parseRegionList(watch && watch.daangnRegion);
}

// 감시 항목을 조회할 당근 지역 코드 배열을 결정한다.
//   1) 사용자가 직접 지정한 daangnRegion(들)이 있으면 최우선
//   2) location에 맞는 기본 코드(시→시 코드, 구→구 코드)
//   3) 코드를 모르는 시/구는 상위 시 전역 코드로 폴백
//   4) location이 비어 있거나(전국) 그래도 코드가 없으면 DEFAULT_DAANGN_REGION(매탄동-4535)
//      → in= 없이 조회해 당근 기본지역(서초4동)이 되는 것을 막는다(지역 대조는 location 필터가 처리).
function resolveDaangnRegions(watch) {
  const explicit = explicitRegions(watch);
  if (explicit.length) return explicit;

  const loc = normalize(watch && watch.location);
  if (!loc) return [DEFAULT_DAANGN_REGION];
  if (DEFAULT_REGIONS_BY_LOCATION[loc]) return [...DEFAULT_REGIONS_BY_LOCATION[loc]];

  // 시 접두어로 폴백 (예: 미등록 '수원시XX동' → 수원시 전역 코드)
  for (const city of Object.keys(CITY_FALLBACK_CODE)) {
    if (loc.startsWith(normalize(city))) return [CITY_FALLBACK_CODE[city]];
  }
  return [DEFAULT_DAANGN_REGION];
}

// 하위 호환용: 대표 지역 코드 한 개를 반환(없으면 빈 문자열).
function resolveDaangnRegion(watch) {
  return resolveDaangnRegions(watch)[0] || '';
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function envInt(name, fallback) {
  const v = Number(process.env[name]);
  return Number.isFinite(v) && v >= 0 ? v : fallback;
}

// 당근이 매물 결과를 서버사이드(SSR)로 실어준 "정상 응답"인지 대략 판별한다.
// 결과가 있으면 JSON-LD ItemList 나 다수의 매물 링크가 실린다. 반대로 짧은 버스트
// 요청 뒤에는 200 OK 이지만 앱 셸만 담긴 축약 페이지(JSON-LD 없음 · 링크 2개 수준)를
// 돌려주는데, 이때 파서는 조용히 0건이 된다. 이 신호로 재시도/진단이 가능하다.
function looksLikeSsrResults(html) {
  const s = String(html || '');
  if (/application\/ld\+json/.test(s) && s.includes('ItemList')) return true;
  return (s.match(/\/kr\/buy-sell\//g) || []).length > 4;
}

async function fetchOnce(url) {
  // /s/ 검색의 in=으로 동네를 지정하고, 로그인 전용 결과가 필요한 경우에는
  // DAANGN_COOKIE 시크릿의 브라우저 세션도 함께 전달한다.
  const headers = {
    'User-Agent': USER_AGENT,
    Accept:
      'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8',
    'Accept-Language': 'ko-KR,ko;q=0.9,en;q=0.8',
  };
  if (process.env.DAANGN_COOKIE) headers.Cookie = process.env.DAANGN_COOKIE;

  const res = await fetch(url, { headers });
  if (!res.ok) {
    throw new Error(`당근마켓 검색 요청 실패: HTTP ${res.status} (${url})`);
  }
  return res.text();
}

async function fetchSearchHtml(keyword, region) {
  const url = buildSearchUrl(keyword, region);
  const debug = process.env.DEBUG === 'true';
  // 축약(비-SSR) 페이지를 받으면 몇 초 뒤 다시 시도한다. 짧은 스로틀 창이면 회복되고,
  // 진짜로 결과가 없는 검색어면 몇 번 더 받아도 무해하게 축약 페이지가 온다.
  const retries = envInt('DAANGN_RETRY', 2);
  const backoffMs = envInt('DAANGN_RETRY_BACKOFF_MS', 1500);

  // 축약 셸(스로틀) 페이지는 앱 마크업까지 담겨 크기가 크다(수만 자). 반대로 진짜로
  // 결과가 0건인 응답이나 테스트 픽스처의 짧은 본문은 재시도해도 얻을 게 없으므로,
  // "본문이 충분히 큰데도 SSR 결과 신호가 없는" 경우에만 재시도한다.
  const looksThrottled = (h) => !looksLikeSsrResults(h) && String(h).length > 20000;

  let html = await fetchOnce(url);
  for (let attempt = 1; attempt <= retries && looksThrottled(html); attempt++) {
    if (debug) {
      console.log(
        `    [DEBUG] 축약(비-SSR) 응답 감지 → ${attempt}/${retries} 재시도 (${backoffMs * attempt}ms 대기): ${url}`
      );
    }
    await sleep(backoffMs * attempt);
    html = await fetchOnce(url);
  }
  return html;
}

/**
 * 문자열을 비교용으로 정규화 (공백 제거 + 소문자).
 */
function normalize(s) {
  return String(s || '')
    .replace(/\s+/g, '')
    .toLowerCase();
}

// 지역(동/읍/면/가/리) 토큰 하나로만 이루어진 문자열인지 판별한다.
// 광역 텍스트 스캔이 이웃 매물의 동네 이름을 제목으로 잘못 주워오는 경우를 걸러낸다.
// (예: '망포2동', '중산동', '서초동' → true / 'UAG 노트20 케이스' → false)
function looksLikeNeighborhood(s) {
  return /^[가-힣]{2,}\d{0,2}(?:동|읍|면|가|리)$/.test(String(s || '').trim());
}

// 매물 URL 슬러그에서 상품명을 복원한다. 당근 URL 은
//   /kr/buy-sell/<한글-슬러그>-<id>/  형태라 슬러그 자체가 상품명이다.
// 마크업(JSON/RSC)이 바뀌어 구조적 제목을 얻지 못해도 최소한의 제목을 확보한다.
function titleFromUrl(url) {
  const m = String(url || '').match(/\/kr\/buy-sell\/([^/?#]+)\/?(?:[?#]|$)/);
  if (!m) return '';
  let slug = m[1];
  try {
    slug = decodeURIComponent(slug);
  } catch (_) {
    /* 인코딩이 깨져도 원본 슬러그를 그대로 사용 */
  }
  slug = slug.replace(/-[0-9a-z]{6,}$/i, ''); // 끝의 매물 id 세그먼트 제거
  return slug.replace(/-/g, ' ').replace(/\s+/g, ' ').trim();
}

/**
 * HTML 에서 매물 항목들을 추출한다.
 * @param {string} html
 * @returns {Array<{id:string,title:string,price:string,region:string,url:string,image:string}>}
 */
function parseItems(html) {
  const byId = new Map();

  const add = (item) => {
    if (!item || !item.id) return;
    const id = String(item.id);
    const existing = byId.get(id) || {};
    // 가격은 먼저 확보된(구조적으로 더 신뢰할 수 있는) 값을 보존한다.
    // 나중에 도는 광역 텍스트 스캔(extractFromText)이 이웃 매물의 가격을 덮어써
    // 나눔(0원) 매물에 엉뚱한 고가가 붙어 maxPrice 필터에 탈락하는 것을 막는다.
    const hasExistingPrice = existing.rawPrice != null && existing.rawPrice !== '';
    const rawPrice = hasExistingPrice
      ? existing.rawPrice
      : item.price != null && item.price !== ''
        ? item.price
        : '';
    const url = item.url || existing.url || `${BASE_URL}/kr/buy-sell/${id}/`;

    // 제목/지역은 가격과 마찬가지로 "먼저 확보된(구조적으로 더 신뢰할 수 있는)" 값을
    // 우선 보존한다. JSON-LD(파트 1)가 정확한 상품명을 넣어도, 나중에 도는 광역 텍스트
    // 스캔(extractFromText)이 이웃 매물의 "동네 이름"을 제목/지역으로 덮어써 키워드
    // 매칭이 전부 실패하던(→ 알림 0건) 문제를 막는다. (당근 검색 페이지가 RSC/NEXT JSON
    // 대신 다른 마크업으로 바뀌면서 URL 주변 최근접 필드가 동네명이 되어 발생했다.)
    let title = existing.title || item.title || '';
    // 제목이 없거나 "동네 이름 한 토큰"뿐이면(스캔 오염) URL 슬러그에서 상품명을 복원한다.
    // 당근 URL 은 /kr/buy-sell/<한글-슬러그>-<id>/ 라서 슬러그가 곧 상품명이다.
    if (!title || looksLikeNeighborhood(title)) {
      title = titleFromUrl(url) || title;
    }

    byId.set(id, {
      id,
      title,
      rawPrice,
      price: formatPrice(rawPrice),
      priceValue: parsePriceValue(rawPrice), // 숫자 가격(원). 나눔=0, 불명=null
      region: existing.region || item.region || '',
      url,
      image: existing.image || item.image || '',
      publishedAt: existing.publishedAt || item.publishedAt || '',
      // 카드에 표시된 상대 시간 문구("방금 전", "3분 전" 등). publishedAt 이 없을 때 경과 시간 판단에 쓴다.
      postedText: existing.postedText || item.postedText || '',
      // 매물 상태: Ongoing(판매중) / Reserved(예약중) / Closed(거래완료). 먼저 확보된 값 우선.
      status: existing.status || item.status || '',
    });
  };

  // --- 0) RSC 매물 객체 구조적 파싱 (가장 신뢰도 높음, 먼저 실행해 우선권 확보) ---
  // 당근 검색 결과는 RSC 스트림에 매물별 JSON 객체로 담긴다. 한 객체 안에 제목·가격·
  //   상태(status)·등록일(createdAt)·지역(region)이 함께 있으므로, 객체 단위로 묶어
  //   추출하면 예전 "URL 주변 ±500자 최근접" 추정이 이웃 매물의 값(특히 등록일)을 잘못
  //   가져오던 문제를 없앤다. 상태(거래완료/예약중)도 이 단계에서만 확보된다.
  extractArticleObjects(deEscape(html), add);

  // --- 1) JSON-LD ---
  for (const block of extractJsonLd(html)) {
    for (const node of flattenJsonLd(block)) {
      if (!node || typeof node !== 'object') continue;
      const type = node['@type'];
      if (type === 'Product' || type === 'ListItem' || node.url || node.name) {
        const target = node.item && typeof node.item === 'object' ? node.item : node;
        const url = target.url || node.url;
        const id = extractIdFromUrl(url);
        if (!id && !target.name) continue;
        add({
          id: id || slugId(target.name),
          title: target.name,
          price: extractPrice(target),
          region: target.address || target.areaServed || '',
          url: absolutize(url),
          image: firstImage(target.image),
          publishedAt: normalizePublishedAt(
            target.datePosted || target.datePublished || target.uploadDate || target.createdAt
          ),
          // offers.availability(InStock/OutOfStock)로 상태 보강. 구조적 파싱이 놓친 경우만 채워진다.
          status: availabilityToStatus(target.offers),
        });
      }
    }
  }

  // --- 2) <a> 태그 기반 매물 카드 파싱 ---
  const linkRe =
    /<a[^>]+href="((?:https?:\/\/[^"]+)?\/(?:kr\/buy-sell|articles)\/[^"]*?)"[^>]*>([\s\S]*?)<\/a>/gi;
  let m;
  while ((m = linkRe.exec(html)) !== null) {
    const href = m[1];
    const inner = m[2];
    const id = extractIdFromUrl(href);
    if (!id) continue;
    const text = stripTags(inner);
    add({
      id,
      title: pickTitle(inner) || text,
      price: pickPrice(inner),
      region: pickRegion(inner),
      url: absolutize(href),
      image: pickImage(inner),
      publishedAt: pickPublishedAt(inner),
      postedText: pickPostedText(inner),
    });
  }

  // --- 3) 임베드 JSON / RSC 스트림 파싱 ---
  // 최신 당근 웹은 Next.js RSC 스트림(self.__next_f.push[...])에 매물 데이터를
  // 이스케이프된 문자열로 담는다. 원본과 언이스케이프본 양쪽에서 매물 URL과
  // 주변 필드(title/price/region)를 추출한다.
  extractFromText(html, add);
  extractFromText(deEscape(html), add);

  return Array.from(byId.values());
}

// 이스케이프된 JSON 문자열( /, \" 등 )을 실제 문자로 복원
function deEscape(s) {
  return String(s)
    .replace(/\\u002[fF]/g, '/')
    .replace(/\\u0026/g, '&')
    .replace(/\\\//g, '/')
    .replace(/\\"/g, '"');
}

// JSON-LD offers.availability(schema.org URL)를 매물 상태로 변환.
//   InStock → Ongoing(판매중), OutOfStock/SoldOut/Discontinued → Closed(거래완료/예약 등)
function availabilityToStatus(offers) {
  const offer = Array.isArray(offers) ? offers[0] : offers;
  const a = String((offer && offer.availability) || '').toLowerCase();
  if (!a) return '';
  if (a.includes('instock')) return 'Ongoing';
  if (a.includes('outofstock') || a.includes('soldout') || a.includes('discontinued')) return 'Closed';
  return '';
}

// RSC 스트림의 매물 객체를 "객체 단위"로 구조적으로 파싱한다.
//   {... "href":"/kr/buy-sell/<슬러그>-<id>/","title":"...","price":"...","status":"Ongoing",
//        ...,"createdAt":"...","region":{"name":"..."} ...}
// href 기준으로 한 객체의 범위를 다음 href 직전까지로 잘라, 같은 객체 안의 필드만 뽑는다.
// 이렇게 하면 제목·가격·상태·등록일·지역이 서로 뒤섞이지 않는다(이웃 매물 값 오염 방지).
function extractArticleObjects(text, add) {
  const hrefRe = /"href":"(\/kr\/buy-sell\/[^"]*?-[0-9a-zA-Z]{5,}\/?)"/g;
  const hrefs = [];
  let m;
  while ((m = hrefRe.exec(text)) !== null) hrefs.push({ idx: m.index, href: m[1] });
  const field = (rec, re) => {
    const mm = rec.match(re);
    return mm ? mm[1] : '';
  };
  for (let i = 0; i < hrefs.length; i++) {
    const start = hrefs[i].idx;
    // 다음 매물 href 직전까지(없으면 넉넉히 6000자)를 한 객체로 본다 → 객체 경계를 넘지 않음.
    const end = i + 1 < hrefs.length ? Math.min(hrefs[i + 1].idx, start + 6000) : start + 6000;
    const rec = text.slice(start, end);
    const href = hrefs[i].href;
    const id = extractIdFromUrl(href);
    if (!id) continue;
    add({
      id,
      title: field(rec, /"title":"([^"]{1,200})"/),
      price: field(rec, /"price":\s*"?(\d{1,12})"?/),
      region: field(rec, /"region":\s*\{\s*"name":"([^"]{1,40})"/),
      status: field(rec, /"status":"([A-Za-z]+)"/),
      url: absolutize(href),
      image: field(rec, /"thumbnail":"([^"]{1,300})"/),
      publishedAt: normalizePublishedAt(field(rec, /"createdAt":"([^"]{4,40})"/)),
      postedText: pickPostedText(rec),
    });
  }
}

// 당근 매물 JSON 은 보통 {title, price, region, url} 순서라, 한 매물의 필드는 자기 url "앞"에 온다.
// 따라서 url 위치(center) 기준으로 "바로 앞의 가장 가까운" 값을 고른다(없으면 뒤쪽 최근접).
// 예전엔 창 안 첫 매칭(leftmost)을 써서 이웃 매물의 title/price 가 잘못 붙었다.
function nearestValue(matches, center) {
  let before = null;
  let beforeIdx = -1;
  let after = null;
  let afterDist = Infinity;
  for (const { idx, val } of matches) {
    if (idx <= center) {
      if (idx > beforeIdx) {
        beforeIdx = idx;
        before = val;
      }
    } else {
      const d = idx - center;
      if (d < afterDist) {
        afterDist = d;
        after = val;
      }
    }
  }
  return before != null ? before : after;
}

function matchFieldNear(win, keys, center) {
  const matches = [];
  for (const k of keys) {
    const re = new RegExp('"' + k + '"\\s*:\\s*"([^"]{1,120})"', 'ig');
    let mm;
    while ((mm = re.exec(win)) !== null) matches.push({ idx: mm.index, val: mm[1] });
  }
  const v = nearestValue(matches, center);
  return v == null ? '' : v;
}

// 가격 필드: 문자열("price":"0")·숫자("price":0)·명시적 무료 플래그를 인식하고 url 앞 최근접을 고른다.
// 나눔 매물은 당근이 "price":0 으로 내려주므로 자기 가격(0)이 최근접으로 잡힌다.
// ⚠️ "나눔" 같은 제목 텍스트는 가격 신호로 쓰지 않는다(이웃 매물 제목이 창에 섞여 오탐).
function matchPriceNear(win, center) {
  const matches = [];
  const re = /"(?:price|salePrice|sellPrice|priceValue)"\s*:\s*(?:"([^"]{1,20})"|(\d{1,12}))/gi;
  let mm;
  while ((mm = re.exec(win)) !== null) {
    matches.push({ idx: mm.index, val: mm[1] != null ? mm[1] : mm[2] });
  }
  // isFree/free/sharing:true 도 0원 신호로 취급하되, 위치를 기록해 "최근접"으로만 채택(이웃 오탐 방지).
  const fre = /"(?:isFree|free|sharing)"\s*:\s*true/gi;
  while ((mm = fre.exec(win)) !== null) matches.push({ idx: mm.index, val: '0' });
  const v = nearestValue(matches, center);
  return v == null ? '' : v;
}

function matchPublishedAtNear(win, center) {
  const matches = [];
  const re = /"(?:createdAt|publishedAt|published_at|created_at|datePosted)"\s*:\s*(?:"([^"]{4,40})"|(\d{10,13}))/gi;
  let mm;
  while ((mm = re.exec(win)) !== null) {
    matches.push({ idx: mm.index, val: normalizePublishedAt(mm[1] || mm[2]) });
  }
  return nearestValue(matches.filter((m) => m.val), center) || '';
}

// 카드 본문 텍스트에서 동네(…동/읍/면/가) 토큰을 추출. 태그/JSON 경계를 넘지 않도록
// 링크 직후 구간에서 뒤에 한글이 붙지 않는 첫 지역 토큰을 찾는다.
function extractNeighborhood(s) {
  const m = String(s).match(/([가-힣]{2,}[0-9]{0,2}(?:동|읍|면|가))(?![가-힣])/);
  return m ? m[1] : '';
}

// 텍스트(HTML/JSON)에서 매물 URL 을 찾아 주변 창(window)에서 필드를 추출
function extractFromText(text, add) {
  // 슬러그 전체를 탐욕적으로 잡아 마지막 하이픈 세그먼트(진짜 id)까지 포함시킨다.
  const urlRe =
    /(?:https?:\/\/www\.daangn\.com)?\/(?:kr\/buy-sell\/[^"'\\\s)]*-[0-9a-zA-Z]{5,}|articles\/\d+)\/?/g;
  let m;
  while ((m = urlRe.exec(text)) !== null) {
    const href = m[0];
    const id = extractIdFromUrl(href);
    if (!id) continue;
    const start = Math.max(0, m.index - 500);
    const end = Math.min(text.length, m.index + 500);
    const win = text.slice(start, end);
    const center = m.index - start; // 창 안에서의 URL 위치
    let price = matchPriceNear(win, center);
    if (!price) {
      // 폴백: 링크 직후 좁은 구간에서만 "N원" 을 찾는다(이웃 매물 가격 오염 방지).
      const near = text.slice(m.index, m.index + 200);
      price = (near.match(/([0-9][0-9,]{2,})\s*원/) || [])[1] || '';
    }
    // 지역: JSON 필드(URL 최근접) 우선, 없으면 링크 뒤쪽(카드 본문)에서 동네(…동/읍/면/가) 추출
    let region = matchFieldNear(win, ['regionName', 'region', 'address', 'areaName', 'location'], center);
    if (!region) region = extractNeighborhood(text.slice(m.index, m.index + 900));
    add({
      id,
      title: matchFieldNear(win, ['title', 'name', 'subject'], center),
      price,
      region,
      url: absolutize(href),
      image: '',
      publishedAt: matchPublishedAtNear(win, center),
      // 링크 직후 카드 본문에서만 상대 시간을 찾는다(이웃 카드 오염 방지).
      postedText: pickPostedText(text.slice(m.index, m.index + 400)),
    });
  }
}

/* ------------------------- 필터링 ------------------------- */

/**
 * 지역 미입력(또는 '전국'/'전체')이면 전국 검색으로 간주.
 */
function isNationwide(location) {
  const loc = normalize(location);
  return !loc || loc === '전국' || loc === '전체' || loc === 'all';
}

/**
 * 지역 문자열의 매칭 후보들을 만든다.
 * 당근은 매물 위치를 '수원시 영통구' 처럼 전체로 주기도, '영통동' 처럼 동만 주기도 한다.
 * 그래서 입력값과 행정구역 접미사를 뗀 어간(수원시 -> 수원)을 모두 후보로 사용한다.
 */
function locationVariants(location) {
  const loc = normalize(location);
  if (!loc) return [];
  const variants = new Set([loc]);

  const addStem = (s) => {
    const stem = s.replace(
      /(특별자치시|특별자치도|특별시|광역시|시|군|구|읍|면|동|리)$/,
      ''
    );
    if (stem && stem.length >= 2 && stem !== s) variants.add(stem);
  };
  addStem(loc);

  // 연결된 행정구역명 분해 (수원시영통구 -> 수원시, 영통구 / 각 어간도 추가)
  const chunks = loc.match(
    /[가-힣]+?(?:특별자치시|특별자치도|특별시|광역시|시|군|구|읍|면|동|리)/g
  );
  if (chunks && chunks.length > 1) {
    for (const c of chunks) {
      if (c.length >= 2) variants.add(c);
      addStem(c);
    }
  }
  return [...variants];
}

// 시/도·시/군/구 입력을 그 안의 읍/면/동 이름 집합으로 확장 (당근은 동 이름으로 표기)
const _dongCache = new Map();
function dongsForLocation(location) {
  const n = normalize(location);
  if (!n) return _EMPTY_SET;
  if (_dongCache.has(n)) return _dongCache.get(n);
  const set = new Set();
  for (const sido of Object.keys(REGIONS)) {
    const nsido = normalize(sido);
    for (const sgg of Object.keys(REGIONS[sido])) {
      const nsgg = normalize(sgg);
      const hit = n === nsido || n === nsgg || nsgg.startsWith(n) || n.startsWith(nsgg);
      if (hit) for (const d of REGIONS[sido][sgg]) set.add(normalize(d));
    }
  }
  _dongCache.set(n, set);
  return set;
}
const _EMPTY_SET = new Set();

/**
 * 매물이 (제목에 키워드 포함) AND (지역 일치) 조건을 만족하는지.
 * - 지역 미입력 = 전국(지역 조건 없음)
 * - 지역 입력 시: 매물 지역/제목에 지역명(또는 어간)이 포함되면 통과
 * - 매물에 지역 정보가 아예 없을 땐 기본 제외(STRICT_REGION=false 면 통과)
 */
function keywordMatches(title, keyword) {
  const t = normalize(title);
  // 다중 단어 키워드는 순서와 무관하게 모든 토큰이 제목에 있으면 매칭
  const tokens = String(keyword || '')
    .trim()
    .split(/\s+/)
    .map(normalize)
    .filter(Boolean);
  if (tokens.length === 0) return true;
  return tokens.every((tok) => t.includes(tok));
}

// 제외 키워드(오탐 필터). watch.excludeKeywords 에 문자열 배열(또는 쉼표구분 문자열)로
// 지정한 단어가 제목에 포함되면 매칭하지 않는다. 예: ["케이스", "필름", "부품용"]
// → "S24+ 케이스" 같은 액세서리·부품 매물을 알림에서 걸러낸다.
// keywordMatches 와 같은 규칙(normalize)으로 공백·대소문자를 무시하고 비교한다.
function excludeKeywordMatches(title, watch) {
  const raw = watch && watch.excludeKeywords;
  if (!raw) return false;
  const list = Array.isArray(raw) ? raw : String(raw).split(',');
  const t = normalize(title);
  return list.map(normalize).filter(Boolean).some((tok) => t.includes(tok));
}

// 희망 금액(이하) 필터.
// - maxPrice 미설정: 금액 제한 없음
// - maxPrice 0: 무료 매물(priceValue === 0)만 통과
// - maxPrice 양수: 해당 금액 이하. 가격 불명 매물도 놓치지 않도록 통과
function priceWithinMax(item, watch) {
  const hasMaxPrice = Object.prototype.hasOwnProperty.call(watch, 'maxPrice');
  if (!hasMaxPrice || watch.maxPrice === '' || watch.maxPrice == null) return true;
  const maxP = Number(watch.maxPrice);
  if (!Number.isFinite(maxP) || maxP < 0) return true; // 잘못된 설정은 제한 없음으로 처리
  if (maxP === 0) return item.priceValue === 0;
  if (!Number.isFinite(item.priceValue)) return true; // 가격 불명 → 통과
  return item.priceValue <= maxP;
}

// 등록일 필터의 "가장 이른 허용 시각"을 구한다.
// - maxAgeHours: 지금(now)으로부터 정확히 N시간 전까지의 롤링 윈도우 (예: 3시간전)
// - maxAgeDays : 오늘 0시를 기준으로 N일 전까지의 달력 윈도우 (예: 0=오늘, 3=최근 3일)
// 시간 단위가 지정되면 시간을, 아니면 일을 사용한다. 둘 다 없으면 null(제한 없음).
function earliestAllowedAt(watch, now = Date.now()) {
  const hasHours = watch.maxAgeHours !== '' && watch.maxAgeHours != null;
  if (hasHours) {
    const hours = Number(watch.maxAgeHours);
    if (Number.isInteger(hours) && hours >= 0) return now - hours * 3600000;
  }
  const hasDays = watch.maxAgeDays !== '' && watch.maxAgeDays != null;
  if (hasDays) {
    const days = Number(watch.maxAgeDays);
    if (Number.isInteger(days) && days >= 0) {
      const startOfToday = new Date(now);
      startOfToday.setHours(0, 0, 0, 0);
      return startOfToday.getTime() - days * 86400000;
    }
  }
  return null; // 미설정/잘못된 설정 → 제한 없음
}

function ageWithinMax(item, watch, now = Date.now()) {
  const earliest = earliestAllowedAt(watch, now);
  if (earliest == null) return true;
  let published = Date.parse(item.publishedAt || '');
  // publishedAt 이 없으면 카드의 상대 시간("방금 전", "3분 전" 등)으로 등록 시각을 추정한다.
  if (!Number.isFinite(published) && item.postedText) {
    const mins = parseRelativeMinutes(item.postedText);
    if (mins != null) published = now - mins * 60000;
  }
  // 당근 검색 카드가 등록일을 내려주지 않는 경우가 많다. 날짜 불명 매물을 전부 버리면
  // 정상적인 신규 나눔까지 0건이 되므로, 날짜를 확인할 수 있을 때만 범위를 적용한다.
  if (!Number.isFinite(published)) return true;
  return published >= earliest && published <= now;
}

// 알림 메일/이슈에 표시할 등록일 조건 문구. (예: "최근 3시간 이내", "최근 3일 이내")
function describeMaxAge(watch) {
  if (!watch) return '';
  const hasHours = watch.maxAgeHours !== '' && watch.maxAgeHours != null;
  if (hasHours) {
    const hours = Number(watch.maxAgeHours);
    if (Number.isInteger(hours) && hours >= 0) return `최근 ${hours}시간 이내`;
  }
  const hasDays = watch.maxAgeDays !== '' && watch.maxAgeDays != null;
  if (hasDays) {
    const days = Number(watch.maxAgeDays);
    if (Number.isInteger(days) && days >= 0) return `최근 ${days}일 이내`;
  }
  return '';
}

function isGenericFreeKeyword(watch) {
  if (Number(watch && watch.maxPrice) !== 0) return false;
  return /^(?:나눔|무료나눔|무료)$/.test(normalize(watch && watch.keyword));
}

function isAllItemsKeyword(watch) {
  return /^(?:모두|전체|all)$/.test(normalize(watch && watch.keyword));
}

// "모두"는 필터 의미이지 당근 검색어가 아니다. 무료 전체 감시에서는 당근이 실제로
// 무료 매물 후보를 반환할 수 있도록 검색어를 "나눔"으로 변환한다.
function searchKeywordForWatch(watch) {
  if ((watch.allItems || isAllItemsKeyword(watch)) && Number(watch.maxPrice) === 0) return '나눔';
  return watch.keyword;
}

// 당근 판매자가 무료 매물을 '나눔' 또는 '무료'로 등록/표현할 수 있다. 모든 물건 무료
// 감시에서는 두 검색 결과를 합쳐 한 검색어의 랭킹 상한 때문에 신규 매물을 놓치지 않는다.
function searchKeywordsForWatch(watch) {
  if ((watch.allItems || isAllItemsKeyword(watch)) && Number(watch.maxPrice) === 0) {
    return ['나눔', '무료'];
  }
  return [searchKeywordForWatch(watch)];
}

function itemMatchesLocation(item, location) {
  if (isNationwide(location)) return true;

  const raw = `${item.region || ''} ${item.title || ''}`;
  const hay = normalize(raw);
  // 당근 등은 행정동(매탄3동)으로 표기하지만 지역 데이터는 법정동(매탄동)이라
  // 동/가/읍/면 앞 숫자를 제거한 버전도 함께 비교한다. (매탄3동 → 매탄동)
  const hayDong = hay.replace(/([가-힣])\d+(동|가|읍|면)/g, '$1$2');
  const variants = locationVariants(location);
  if (variants.some((v) => hay.includes(v) || hayDong.includes(v))) return true;

  // 시/구 단위 입력 → 그 안의 동 이름이 매물 지역/제목에 있으면 매칭.
  // 단, 동네명이 더 긴 동네명의 '일부'로 들어간 오탐은 배제한다.
  //   예: 수원 권선구의 '평동'이 인천 '부평동'에 부분 일치해 수원으로 오매칭되던 문제.
  //   동네명 앞에 다른 한글이 붙지 않을 때만(온전한 동네 토큰) 인정한다. 공백을 지우면
  //   토큰 경계가 사라지므로(예: '영통구 매탄동'→'영통구매탄동') 공백을 보존한 문자열로 본다.
  const loose = raw.toLowerCase();
  const looseDong = loose.replace(/([가-힣])\d+(동|가|읍|면)/g, '$1$2');
  const hasDongToken = (d) => {
    const re = new RegExp('(?:^|[^가-힣])' + d.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
    return re.test(loose) || re.test(looseDong);
  };
  for (const d of dongsForLocation(location)) {
    if (d.length >= 2 && hasDongToken(d)) return true;
  }
  return false;
}

// 지역 코드에서 조회 대상 지역명을 뽑는다.
//   매탄동-4535    → 매탄동
//   수원시-영통구-1293 → 수원시 영통구 (내부 하이픈은 공백으로: itemMatchesLocation이 파싱)
//   수원시-4179    → 수원시
function regionNameFromSlug(region) {
  return String(region || '')
    .trim()
    .replace(/-\d+$/, '') // 끝의 숫자 ID 제거
    .replace(/-/g, ' ') // 시-구 형태의 내부 하이픈 → 공백
    .trim();
}

// 판매중(구매 가능) 매물인지 판단한다. 당근 상태(status): Ongoing(판매중)만 통과,
// Reserved(예약중)·Closed(거래완료)는 제외. 상태를 파싱하지 못한 경우(빈 값)는
// 정상 매물을 놓치지 않도록 통과시킨다(fail-open). 중고나라·번개장터 등 status 가
// 없는 소스도 영향받지 않는다.
function isAvailable(item) {
  const s = normalize(item && item.status);
  if (!s) return true;
  return s === 'ongoing';
}

function matchesWatch(item, watch) {
  // 거래완료/예약중 매물은 알리지 않는다(판매중만).
  if (!isAvailable(item)) return false;
  // allItems는 검색어를 후보 조회에만 사용하고 제품명 필터는 적용하지 않는다.
  // 이전 설정과의 호환성을 위해 무료 모드의 범용 키워드도 같은 방식으로 처리한다.
  if (
    !watch.allItems &&
    !isAllItemsKeyword(watch) &&
    !isGenericFreeKeyword(watch) &&
    !keywordMatches(item.title, watch.keyword)
  ) {
    return false;
  }
  // 제외 키워드(케이스·필름·부품용 등)가 제목에 있으면 알리지 않는다.
  if (excludeKeywordMatches(item.title, watch)) return false;
  if (!priceWithinMax(item, watch)) return false;
  if (!ageWithinMax(item, watch)) return false;

  if (!itemMatchesLocation(item, watch.location)) return false;

  // in= 값이 잘못되거나 당근이 기본 지역으로 폴백해도 다른 동네를 알리지 않도록,
  // URL의 지역 slug(매탄동-4535 → 매탄동)도 실제 카드 지역과 반드시 대조한다.
  // 사용자가 직접 입력한 지역 코드는 그 지역으로 엄격히 제한한다(여러 개면 하나라도 일치하면 통과).
  // 시/군/구 감시에 자동 적용한 코드는 검색 범위일 뿐이므로 위의 넓은 location 조건을 유지한다.
  const scoped = explicitRegions(watch).map(regionNameFromSlug).filter(Boolean);
  if (scoped.length && !scoped.some((name) => itemMatchesLocation(item, name))) return false;

  // 지역을 지정했는데 카드 지역을 파싱하지 못한 경우는 오알림 방지를 위해 fail-closed.
  if (!item.region && !isNationwide(watch.location)) return false;
  return true;
}

/**
 * 검색 + 파싱 + 필터를 한 번에 수행.
 * @param {{keyword:string,location:string}} watch
 * @returns {Promise<Array>} 조건을 만족하는 매물 목록
 */
async function searchDaangn(watch) {
  const regions = resolveDaangnRegions(watch);
  const keywords = searchKeywordsForWatch(watch);
  const debug = process.env.DEBUG === 'true';

  // 시/구 전역 조회는 코드 하나면 충분하지만, 여러 코드가 지정되면 각각 조회해 병합한다.
  // resolveDaangnRegions 가 빈 배열을 돌려주지 않지만, 방어적으로 in= 없는 경로도 남겨 둔다.
  const fetchTargets = regions.length ? regions : [''];
  const byId = new Map();
  let totalParsed = 0;
  let htmlSample = '';
  let okFetches = 0;
  let reducedPages = 0;
  const fetchErrors = [];

  for (const keyword of keywords) {
    for (const region of fetchTargets) {
      // 지역 코드를 여러 개 조회하므로, 한 코드가 실패(403/404 등)해도 나머지 코드의
      // 결과는 살린다. 예전엔 첫 코드가 실패하면 예외가 전파돼 그 감시의 당근 결과가
      // 통째로 사라졌다(시 전역 코드 하나가 막히면 구 코드 결과까지 유실).
      let html;
      try {
        html = await fetchSearchHtml(keyword, region);
      } catch (err) {
        fetchErrors.push(`${region || '기본지역'}: ${err.message}`);
        if (debug) console.log(`    [DEBUG] 검색어=${keyword}, in=${region || '(기본)'} 조회 실패: ${err.message}`);
        continue;
      }
      okFetches += 1;
      if (!looksLikeSsrResults(html)) reducedPages += 1;
      const items = parseItems(html);
      totalParsed += items.length;
      if (!htmlSample) htmlSample = html;
      // 검색어/지역별 결과는 id로 합친다(같은 매물이 여러 결과에 중복 노출될 수 있음).
      for (const it of items) if (it && it.id != null) byId.set(String(it.id), it);

      if (debug) {
        const rawLinks = (html.match(/\/kr\/buy-sell\//g) || []).length;
        const hasNextData = html.includes('__NEXT_DATA__') || html.includes('__next_f');
        console.log(
          `    [DEBUG] 검색어=${keyword}, HTML ${html.length}자, 파싱 ${items.length}건` +
            (region ? ` (in=${region} 지역검색)` : ' (지역코드 없음: 당근 기본지역 응답)') +
            (process.env.DAANGN_COOKIE ? ' (로그인 쿠키)' : '') +
            `, buy-sell 링크 ${rawLinks}회, RSC/NEXT ${hasNextData ? '있음' : '없음'}`
        );
      }
    }
  }

  // 조회를 한 번도 성공하지 못했을 때만 오류로 처리한다(실제로 사이트가 막힌 경우).
  // 일부만 실패했다면 성공한 코드의 결과로 계속 진행한다.
  if (okFetches === 0) {
    throw new Error(`당근마켓 검색 요청 실패: ${fetchErrors.join(' / ') || '조회 대상 없음'}`);
  }

  const items = Array.from(byId.values());
  // 쿠키나 in= 응답을 신뢰해 지역 검사를 생략하지 않는다. 당근이 잘못된/기본 지역으로
  // 폴백할 수 있으므로 모든 카드를 watch.location 및 daangnRegion과 다시 대조한다.
  const matched = items.filter((it) => matchesWatch(it, watch));

  // 모든 조회가 축약(비-SSR) 페이지였고 매물도 0건이면, 결과 없음이 아니라 당근의
  // 스로틀(봇 차단)일 가능성이 높다. 프로덕션 로그(DEBUG 아님)에서도 구분되도록 경고한다.
  if (reducedPages === okFetches && items.length === 0) {
    console.warn(
      `  ⚠ 당근 축약 응답만 수신(${reducedPages}/${okFetches}) — 스로틀(봇 차단) 의심. ` +
        `DAANGN_COOKIE 설정/재발급 또는 재시도(DAANGN_RETRY/DAANGN_RETRY_BACKOFF_MS) 조정을 검토하세요.`
    );
  }

  if (debug) {
    console.log(
      `    [DEBUG] 검색어 ${keywords.join(', ')} / 조회 지역 ${fetchTargets.map((r) => r || '(기본)').join(', ')} → 병합 ${items.length}건(누적 파싱 ${totalParsed}), 매칭 ${matched.length}건` +
        (isNationwide(watch.location) ? ' (전국 검색)' : '')
    );
    if (items.length === 0) {
      // 파싱 0건이면 페이지 앞부분을 덤프해 차단/리다이렉트/JS쉘 여부 확인
      const snippet = String(htmlSample).replace(/\s+/g, ' ').slice(0, 400);
      console.log(`    [DEBUG] HTML 앞부분: ${snippet}`);
    }
    items.slice(0, 5).forEach((it) =>
      console.log(`    [DEBUG] · ${it.title || '(제목없음)'} | ${it.region || '-'} | ${it.url}`)
    );
  }
  return matched;
}

/* ------------------------- 헬퍼 ------------------------- */

function extractJsonLd(html) {
  const out = [];
  const re =
    /<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  let m;
  while ((m = re.exec(html)) !== null) {
    try {
      out.push(JSON.parse(m[1].trim()));
    } catch (_) {
      /* 무시 */
    }
  }
  return out;
}

function flattenJsonLd(node, acc = []) {
  if (Array.isArray(node)) {
    node.forEach((n) => flattenJsonLd(n, acc));
  } else if (node && typeof node === 'object') {
    acc.push(node);
    if (Array.isArray(node.itemListElement)) {
      flattenJsonLd(node.itemListElement, acc);
    }
    if (Array.isArray(node['@graph'])) {
      flattenJsonLd(node['@graph'], acc);
    }
  }
  return acc;
}

function extractIdFromUrl(url) {
  if (!url) return '';
  // 예: /kr/buy-sell/멋진-가마솥-abcdef123456/  또는 /articles/123456789
  const mBuySell = String(url).match(/\/kr\/buy-sell\/[^/?#]*?-([0-9a-zA-Z]+)\/?(?:[?#]|$)/);
  if (mBuySell) return mBuySell[1];
  const mArticle = String(url).match(/\/articles\/(\d+)/);
  if (mArticle) return mArticle[1];
  const mGeneric = String(url).match(/\/([0-9a-zA-Z]{6,})\/?(?:[?#]|$)/);
  if (mGeneric) return mGeneric[1];
  return '';
}

function extractPrice(node) {
  if (node.offers) {
    const offer = Array.isArray(node.offers) ? node.offers[0] : node.offers;
    if (offer && (offer.price || offer.price === 0)) {
      return `${offer.price}${offer.priceCurrency ? ' ' + offer.priceCurrency : ''}`;
    }
  }
  return node.price || '';
}

function firstImage(image) {
  if (!image) return '';
  if (typeof image === 'string') return image;
  if (Array.isArray(image)) return firstImage(image[0]);
  if (typeof image === 'object') return image.url || image.contentUrl || '';
  return '';
}

function slugId(name) {
  return normalize(name).slice(0, 40);
}

function absolutize(url) {
  if (!url) return '';
  if (/^https?:\/\//i.test(url)) return url;
  return BASE_URL + (url.startsWith('/') ? url : '/' + url);
}

function stripTags(s) {
  return String(s || '')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

// 폴백 파서에서 매물 카드 내부 텍스트로부터 제목/가격/지역/이미지 추정
function pickTitle(inner) {
  const m =
    inner.match(/class="[^"]*(?:title|name)[^"]*"[^>]*>([\s\S]*?)</i) ||
    inner.match(/<(?:h\d|strong|span)[^>]*>([\s\S]*?)<\//i);
  return m ? stripTags(m[1]) : '';
}
function pickPrice(inner) {
  const m =
    inner.match(/class="[^"]*price[^"]*"[^>]*>([\s\S]*?)</i) ||
    inner.match(/([0-9][0-9,]*)\s*원/) ||
    inner.match(/(무료나눔|나눔|무료)/);
  return m ? stripTags(m[1]) : '';
}
function pickRegion(inner) {
  const m = inner.match(/class="[^"]*(?:region|location|area)[^"]*"[^>]*>([\s\S]*?)</i);
  return m ? stripTags(m[1]) : '';
}
function pickImage(inner) {
  const m = inner.match(/<img[^>]+src="([^"]+)"/i);
  return m ? m[1] : '';
}

function normalizePublishedAt(value) {
  if (value == null || value === '') return '';
  const raw = String(value).trim();
  if (/^\d{10,13}$/.test(raw)) {
    const milliseconds = raw.length === 10 ? Number(raw) * 1000 : Number(raw);
    const date = new Date(milliseconds);
    return Number.isNaN(date.getTime()) ? '' : date.toISOString();
  }
  const timestamp = Date.parse(raw);
  return Number.isFinite(timestamp) ? new Date(timestamp).toISOString() : '';
}

function pickPublishedAt(inner) {
  const datetime = String(inner).match(/datetime=["']([^"']+)["']/i);
  if (datetime) return normalizePublishedAt(datetime[1]);
  return '';
}

// 카드 텍스트(또는 매물 객체 조각)에서 "방금 전", "3분 전", "2시간 전" 같은 상대 시간을 뽑는다.
function pickPostedText(inner) {
  const text = stripTags(String(inner || ''));
  const m = text.match(/(방금\s*전|\d+\s*(?:초|분|시간|일)\s*전|어제)/);
  return m ? m[1].replace(/\s+/g, ' ').trim() : '';
}

module.exports = {
  buildSearchUrl,
  resolveDaangnRegion,
  resolveDaangnRegions,
  fetchSearchHtml,
  parseItems,
  matchesWatch,
  excludeKeywordMatches,
  searchDaangn,
  normalize,
  describeMaxAge,
  isAvailable,
};
