'use strict';

/**
 * 가격 문자열 정규화 유틸 (당근/중고나라 등 모든 소스 공용).
 */

// 가격 필드의 통화 숫자(정상적인 콤마 그룹·선택적 소수점)만 받아들인다.
const PRICE_NUMBER = String.raw`(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?`;
const SIMPLE_PRICE = new RegExp(`^(${PRICE_NUMBER})\\s*원?$`);
const SHIPPING_PRICE = new RegExp(`^(${PRICE_NUMBER})\\s*원\\s*(?:무료\\s*배송|\\(무료\\s*배송\\))$`);

function numericPrice(match) {
  if (!match) return null;
  const n = Number(match[1].replace(/,/g, ''));
  const rounded = Math.round(n);
  // 음수/비정상 숫자와 0으로 반올림되는 양수는 명시적인 무료 가격이 아니다.
  return Number.isSafeInteger(rounded) && (rounded !== 0 || n === 0) ? rounded : null;
}

// 가격 값을 "16,000원" 형태로 정규화한다.
//  - "16000.0", "16000.0 KRW", "16,000원" → "16,000원"
//  - 0 → 기본 "나눔" (사이트에 따라 "0원" 표시 가능)
//  - "나눔", "가격 제안" 등 숫자가 아닌 표기는 소수 꼬리만 정리해 그대로 둔다.
function formatPrice(raw, zeroLabel = '나눔') {
  if (raw == null) return '';
  let s = String(raw).trim();
  if (!s) return '';
  s = s.replace(/\bKRW\b/gi, '').replace(/\s+/g, ' ').trim();
  // 숫자(콤마/소수점 허용) + 선택적 "원" 만으로 이루어진 경우
  const simple = s.match(SIMPLE_PRICE);
  if (simple) {
    const n = numericPrice(simple);
    if (n == null) return s;
    if (n === 0) return zeroLabel;
    return n.toLocaleString('ko-KR') + '원';
  }
  // 텍스트가 섞인 경우: "16000.0" 같은 소수 꼬리만 정리
  return s.replace(/(\d)\.0+(?!\d)/g, '$1');
}

// 가격 문자열에서 숫자(원)만 추출한다. 나눔/무료 → 0, 가격 불명 → null.
function parsePriceValue(raw) {
  if (raw == null) return null;
  const s = String(raw).replace(/\bKRW\b/gi, '').trim();
  if (!s) return null;
  if (/^(?:나눔|무료|무료\s*나눔)$/.test(s)) return 0;
  // "무료배송"은 물건 자체가 무료라는 뜻이 아니다. 확인된 판매가만 사용한다.
  return numericPrice(s.match(SIMPLE_PRICE) || s.match(SHIPPING_PRICE));
}

module.exports = { formatPrice, parsePriceValue };
