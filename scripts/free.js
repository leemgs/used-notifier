'use strict';

/**
 * 무료 나눔(0원/나눔/무료) 매물 판별 및 "신규 등록 30분 이내" 긴급 나눔 분리 유틸.
 *
 * 나눔 매물은 올라오자마자 빠르게 나가므로, 이메일에서 일반/오래된 매물 뒤에
 * 묻히지 않도록 최상단 ⚡ 긴급 나눔 섹션으로 따로 모은다.
 */

// "신규 등록 30분 이내" 기준 (분)
const URGENT_FREE_WINDOW_MINUTES = 30;

// 매물이 무료 나눔인지 판별한다.
//  - priceValue === 0 (parsePriceValue 가 "나눔"/"무료"/"0원" 을 0 으로 정규화)
//  - price 문자열이 "나눔"/"무료"/"무료나눔"/"0원"/"0" 인 경우
function isFreeItem(item) {
  if (!item) return false;
  if (item.priceValue === 0) return true;
  if (String(item.priceValue).trim() === '0') return true;
  const price = String(item.price || '')
    .replace(/\bKRW\b/gi, '')
    .replace(/\s+/g, '')
    .trim();
  if (!price) return false;
  if (/^(?:나눔|무료|무료나눔)$/.test(price)) return true;
  if (/^0(?:\.0+)?(?:원)?$/.test(price)) return true;
  return false;
}

// "방금 전", "3분 전", "2시간 전", "1일 전", "어제" 같은 상대 시간 문구를 분으로 변환한다.
// 알 수 없으면 null.
function parseRelativeMinutes(text) {
  if (text == null) return null;
  const s = String(text).replace(/\s+/g, ' ').trim();
  if (!s) return null;

  // "방금 전" / "방금" / "just now" → 0분
  if (/방금(?:\s*전)?|just\s*now/i.test(s)) return 0;

  const m = s.match(/(\d+)\s*(초|분|시간|일)\s*전/);
  if (m) {
    const n = Number(m[1]);
    if (!Number.isFinite(n)) return null;
    if (m[2] === '초') return Math.floor(n / 60);
    if (m[2] === '분') return n;
    if (m[2] === '시간') return n * 60;
    if (m[2] === '일') return n * 1440;
  }
  // "어제" 는 날짜 경계상 정확한 시각을 알 수 없어 24시간 전으로 보수적으로 다룬다.
  if (/어제/.test(s)) return 1440;
  return null;
}

// 매물의 등록 경과 시간(분). 알 수 없으면 null.
// 우선순위: postedMinutes(직접 계산값) → publishedAt(ISO) → postedText("3분 전" 등)
function elapsedMinutes(item, now = Date.now()) {
  if (!item) return null;

  const direct = Number(item.postedMinutes);
  if (item.postedMinutes != null && item.postedMinutes !== '' && Number.isFinite(direct)) {
    return Math.max(0, direct);
  }

  const published = Date.parse(item.publishedAt || '');
  if (Number.isFinite(published)) {
    return Math.max(0, Math.floor((now - published) / 60000));
  }

  if (item.postedText) return parseRelativeMinutes(item.postedText);
  return null;
}

// 무료 나눔이면서 신규 등록 30분(기본) 이내인 매물인지 판별한다.
// 등록 시각을 알 수 없는 경우는 오탐을 막기 위해 긴급으로 보지 않는다.
function isUrgentFreeItem(item, now = Date.now(), windowMinutes = URGENT_FREE_WINDOW_MINUTES) {
  if (!isFreeItem(item)) return false;
  const age = elapsedMinutes(item, now);
  return age != null && age >= 0 && age <= windowMinutes;
}

// 매물 배열을 긴급 나눔(urgent)과 나머지(regular)로 나눈다. 각각 원래 순서를 유지한다.
function splitUrgentFreeItems(items, now = Date.now(), windowMinutes = URGENT_FREE_WINDOW_MINUTES) {
  const urgent = [];
  const regular = [];
  for (const it of items || []) {
    if (isUrgentFreeItem(it, now, windowMinutes)) urgent.push(it);
    else regular.push(it);
  }
  return { urgent, regular };
}

// 경과 시간을 사람이 읽기 쉬운 문구로 바꾼다. 예: 0 → "방금 전", 7 → "7분 전".
function formatElapsed(minutes) {
  if (minutes == null || !Number.isFinite(Number(minutes))) return '';
  const m = Math.max(0, Math.floor(Number(minutes)));
  if (m < 1) return '방금 전';
  if (m < 60) return `${m}분 전`;
  if (m < 1440) return `${Math.floor(m / 60)}시간 전`;
  return `${Math.floor(m / 1440)}일 전`;
}

module.exports = {
  URGENT_FREE_WINDOW_MINUTES,
  isFreeItem,
  parseRelativeMinutes,
  elapsedMinutes,
  isUrgentFreeItem,
  splitUrgentFreeItems,
  formatElapsed,
};
