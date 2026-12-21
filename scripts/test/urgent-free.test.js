'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  isFreeItem,
  parseRelativeMinutes,
  elapsedMinutes,
  isUrgentFreeItem,
  splitUrgentFreeItems,
  formatElapsed,
} = require('../free');
const { buildSubject, buildHtml, buildText, formatKstDateTime } = require('../mailer');
const { parseItems: parseDaangn, matchesWatch } = require('../daangn');

const NOW = Date.parse('2026-12-20T09:00:00Z');

test('무료 나눔 매물(0원/나눔/무료)을 판별한다', () => {
  assert.equal(isFreeItem({ priceValue: 0, price: '나눔' }), true);
  assert.equal(isFreeItem({ price: '나눔' }), true);
  assert.equal(isFreeItem({ price: '무료' }), true);
  assert.equal(isFreeItem({ price: '무료나눔' }), true);
  assert.equal(isFreeItem({ price: '0원' }), true);
  assert.equal(isFreeItem({ price: 0, priceValue: 0 }), true);
  assert.equal(isFreeItem({ price: '20,000원', priceValue: 20000 }), false);
  assert.equal(isFreeItem({ price: '가격제안', priceValue: null }), false);
  assert.equal(isFreeItem(null), false);
});

test('상대 시간 문구(방금 전, N분 전, N시간 전, N일 전)를 분으로 해석한다', () => {
  assert.equal(parseRelativeMinutes('방금 전'), 0);
  assert.equal(parseRelativeMinutes('방금'), 0);
  assert.equal(parseRelativeMinutes('3분 전'), 3);
  assert.equal(parseRelativeMinutes('29분 전'), 29);
  assert.equal(parseRelativeMinutes('30초 전'), 0);
  assert.equal(parseRelativeMinutes('1시간 전'), 60);
  assert.equal(parseRelativeMinutes('2일 전'), 2880);
  assert.equal(parseRelativeMinutes('어제'), 1440);
  assert.equal(parseRelativeMinutes('가격제안'), null);
  assert.equal(parseRelativeMinutes(''), null);
});

test('등록 경과 시간은 publishedAt → postedText 순으로 계산한다', () => {
  assert.equal(
    elapsedMinutes({ publishedAt: new Date(NOW - 20 * 60000).toISOString() }, NOW),
    20
  );
  assert.equal(elapsedMinutes({ postedText: '7분 전' }, NOW), 7);
  assert.equal(elapsedMinutes({ postedText: '방금 전' }, NOW), 0);
  assert.equal(elapsedMinutes({ postedMinutes: 5 }, NOW), 5);
  // publishedAt 이 있으면 상대 문구보다 정확한 시각을 우선한다.
  assert.equal(
    elapsedMinutes(
      { publishedAt: new Date(NOW - 40 * 60000).toISOString(), postedText: '1분 전' },
      NOW
    ),
    40
  );
  assert.equal(elapsedMinutes({ title: '시각 없음' }, NOW), null);
});

test('30분 이내 신규 등록 무료 나눔만 긴급으로 판별한다', () => {
  const ago = (min) => new Date(NOW - min * 60000).toISOString();
  assert.equal(isUrgentFreeItem({ title: '의자', price: '나눔', priceValue: 0, postedText: '방금 전' }, NOW), true);
  assert.equal(isUrgentFreeItem({ title: '의자', priceValue: 0, publishedAt: ago(30) }, NOW), true);
  assert.equal(isUrgentFreeItem({ title: '의자', priceValue: 0, publishedAt: ago(31) }, NOW), false);
  assert.equal(isUrgentFreeItem({ title: '의자', priceValue: 0, postedText: '12분 전' }, NOW), true);
  // 유료 매물은 30분 이내라도 긴급 나눔이 아니다.
  assert.equal(isUrgentFreeItem({ title: '의자', price: '5,000원', priceValue: 5000, publishedAt: ago(2) }, NOW), false);
  // 등록 시각을 알 수 없는 나눔은 오탐을 막기 위해 긴급으로 보지 않는다.
  assert.equal(isUrgentFreeItem({ title: '의자', priceValue: 0 }, NOW), false);
});

test('긴급 나눔과 일반 매물을 원래 순서대로 분리한다', () => {
  const ago = (min) => new Date(NOW - min * 60000).toISOString();
  const items = [
    { id: 'old-free', title: '오래된 나눔', priceValue: 0, publishedAt: ago(120) },
    { id: 'paid', title: '유료', priceValue: 30000, publishedAt: ago(3) },
    { id: 'urgent-a', title: '긴급 A', priceValue: 0, publishedAt: ago(5) },
    { id: 'urgent-b', title: '긴급 B', priceValue: 0, postedText: '방금 전' },
    { id: 'regular', title: '일반', priceValue: 10000 },
  ];
  const { urgent, regular } = splitUrgentFreeItems(items, NOW);
  assert.deepEqual(urgent.map((it) => it.id), ['urgent-a', 'urgent-b']);
  assert.deepEqual(regular.map((it) => it.id), ['old-free', 'paid', 'regular']);
});

test('경과 시간 문구를 분/시간/일 단위로 표시한다', () => {
  assert.equal(formatElapsed(0), '방금 전');
  assert.equal(formatElapsed(8), '8분 전');
  assert.equal(formatElapsed(90), '1시간 전');
  assert.equal(formatElapsed(2880), '2일 전');
  assert.equal(formatElapsed(null), '');
});

test('당근 카드와 매물 객체에서 상대 시간(방금 전/3분 전)을 파싱한다', () => {
  const cardHtml = `
    <a href="/kr/buy-sell/의자-나눔-abcd1234/">
      <span class="title">의자 나눔</span>
      <span class="price">나눔</span>
      <span class="time">3분 전</span>
      <span class="region">매탄동</span>
    </a>`;
  const card = parseDaangn(cardHtml).find((it) => it.id === 'abcd1234');
  assert.ok(card);
  assert.equal(card.postedText, '3분 전');
  assert.equal(card.priceValue, 0);
  assert.equal(isUrgentFreeItem(card, NOW), true);

  const stream =
    '{"href":"/kr/buy-sell/화분-나눔-zzz111222333/","title":"화분 나눔","price":"0",' +
    '"status":"Ongoing","createdAt":"2026-12-20T08:59:00.000Z","region":{"name":"매탄동"},"time":"방금 전"}';
  const item = parseDaangn(stream).find((it) => it.id === 'zzz111222333');
  assert.ok(item);
  assert.equal(item.postedText, '방금 전');
  assert.equal(item.priceValue, 0);
  assert.equal(elapsedMinutes(item, NOW), 1); // createdAt 우선, 09:00 - 08:59 = 1분
});

test('등록일 범위(maxAgeHours)는 상대 시간 문구도 반영한다', () => {
  const watch = { keyword: '의자', location: '', maxPrice: 0, maxAgeHours: 1 };
  assert.equal(matchesWatch({ title: '의자 나눔', priceValue: 0, postedText: '3분 전' }, watch), true);
  assert.equal(matchesWatch({ title: '의자 나눔', priceValue: 0, postedText: '5시간 전' }, watch), false);
});

test('30분 이내 긴급 나눔이 있으면 이메일 제목 앞에 표시한다', () => {
  const watch = { keyword: '나눔', location: '수원시' };
  const oldFree = {
    id: '1', title: '오래된 나눔', price: '나눔', priceValue: 0,
    publishedAt: new Date(NOW - 120 * 60000).toISOString(), url: 'https://example.com/1',
  };
  const urgentFree = {
    id: '2', title: '방금 나눔', price: '나눔', priceValue: 0,
    postedText: '방금 전', url: 'https://example.com/2',
  };
  const paid = {
    id: '3', title: 'S24+ 256GB', price: '300,000원', priceValue: 300000,
    publishedAt: new Date(NOW - 5 * 60000).toISOString(), url: 'https://example.com/3',
  };

  assert.equal(
    buildSubject(watch, [oldFree, paid], '당근마켓', NOW),
    "[당근마켓 알림] '나눔' (수원시) 신규 매물 2건"
  );
  const subject = buildSubject(watch, [oldFree, paid, urgentFree], '당근마켓', NOW);
  assert.match(subject, /^\[⚡ 30분 이내 긴급 나눔 1건\]/);
  assert.match(subject, /\[당근마켓 알림\] '나눔' \(수원시\) 신규 매물 3건/);
});

test('긴급 나눔은 이메일 최상단 전용 섹션에 일반 매물보다 먼저 표시한다', () => {
  const watch = { keyword: '나눔', location: '수원시' };
  const items = [
    {
      id: '1', title: '오래된 나눔', price: '나눔', priceValue: 0,
      publishedAt: new Date(NOW - 120 * 60000).toISOString(),
      region: '영통동', url: 'https://example.com/1',
    },
    {
      id: '2', title: '유료 매물', price: '10,000원', priceValue: 10000,
      publishedAt: new Date(NOW - 5 * 60000).toISOString(),
      region: '매탄동', url: 'https://example.com/2',
    },
    {
      id: '3', title: '방금 나눔', price: '나눔', priceValue: 0,
      postedText: '방금 전', region: '매탄동', url: 'https://example.com/3',
    },
  ];
  const message = '구매 가능할까요?';

  const html = buildHtml(watch, items, message, '당근마켓', undefined, NOW);
  assert.ok(html.includes('[⚡ 30분 이내 긴급 나눔]'));
  const urgentPos = html.indexOf('방금 나눔');
  const oldPos = html.indexOf('오래된 나눔');
  const paidPos = html.indexOf('유료 매물');
  assert.ok(urgentPos > 0 && oldPos > urgentPos && paidPos > urgentPos);
  assert.match(html, /긴급 나눔 · 방금 전 등록/);

  const text = buildText(watch, items, message, '당근마켓', { key: 'daangn' }, NOW);
  assert.ok(text.includes('[⚡ 30분 이내 긴급 나눔]'));
  assert.ok(text.indexOf('방금 나눔') < text.indexOf('오래된 나눔'));
  assert.ok(text.indexOf('방금 나눔') < text.indexOf('유료 매물'));
  assert.match(text, /\[긴급 나눔 · 방금 전 등록\]/);
});

test('긴급 나눔이 없으면 전용 섹션/제목 표시 없이 기존 형식을 유지한다', () => {
  const watch = { keyword: '나눔', location: '수원시' };
  const oldFree = {
    id: '1', title: '오래된 나눔', price: '나눔', priceValue: 0,
    publishedAt: new Date(NOW - 120 * 60000).toISOString(), url: 'https://example.com/1',
  };
  const paid = {
    id: '3', title: '유료 매물', price: '10,000원', priceValue: 10000,
    publishedAt: new Date(NOW - 5 * 60000).toISOString(), url: 'https://example.com/3',
  };
  const htmlNoUrgent = buildHtml(watch, [oldFree, paid], '구매 가능할까요?', '당근마켓', undefined, NOW);
  assert.ok(!htmlNoUrgent.includes('[⚡ 30분 이내 긴급 나눔]'));
  const textNoUrgent = buildText(watch, [oldFree, paid], '구매 가능할까요?', '당근마켓', { key: 'daangn' }, NOW);
  assert.ok(!textNoUrgent.includes('[⚡ 30분 이내 긴급 나눔]'));
});

test('이메일 안에서 긴급 나눔과 일반 매물은 겹치지 않고 전체 건수와 일치한다(섹션 간 중복 없음)', () => {
  const watch = { keyword: '나눔', location: '수원시' };
  const items = [
    { id: 'u1', title: '긴급 A', priceValue: 0, postedText: '방금 전', url: 'https://example.com/u1' },
    { id: 'r1', title: '일반 A', priceValue: 0, postedText: '2시간 전', url: 'https://example.com/r1' },
    { id: 'u2', title: '긴급 B', priceValue: 0, publishedAt: new Date(NOW - 5 * 60000).toISOString(), url: 'https://example.com/u2' },
    { id: 'r2', title: '일반 B', priceValue: 5000, postedText: '방금 전', url: 'https://example.com/r2' },
  ];
  const { urgent, regular } = splitUrgentFreeItems(items, NOW);
  assert.equal(urgent.length + regular.length, items.length);
  const urgentIds = new Set(urgent.map((it) => it.id));
  assert.equal(regular.some((it) => urgentIds.has(it.id)), false);

  const html = buildHtml(watch, items, '구매 가능할까요?', '당근마켓', undefined, NOW);
  // 각 매물 제목은 메일 전체에서 정확히 한 번씩만 등장한다(긴급/일반 섹션 중복 없음).
  for (const it of items) {
    const hits = html.split(it.title).length - 1;
    assert.equal(hits, 1, `${it.title} 이메일 내 등장 횟수`);
  }
  assert.match(html, /무료 나눔 <b>2<\/b>건/);
  assert.match(html, /일반 매물 \(2건\)/);
});

test('등록일은 러너 시간대(UTC)와 무관하게 항상 한국 시간(KST)으로 표시한다', () => {
  // 2026-12-21 01:49:22 UTC = 2026-12-21 10:49:22 KST
  assert.equal(formatKstDateTime('2026-12-21T01:49:22.000Z'), '2026. 12. 21. 오전 10:49:22');
  const watch = { keyword: '나눔', location: '수원시' };
  const item = {
    id: 'rice', title: '쌀 15kg 나눔', price: '나눔', priceValue: 0,
    publishedAt: '2026-12-21T01:49:22.000Z', region: '광교1동', url: 'https://example.com/rice',
  };
  const now = Date.parse('2026-12-21T01:55:00Z');
  const html = buildHtml(watch, [item], '구매 가능할까요?', '당근마켓', undefined, now);
  assert.match(html, /등록일 2026\. 12\. 21\. 오전 10:49:22/);
  const text = buildText(watch, [item], '구매 가능할까요?', '당근마켓', { key: 'daangn' }, now);
  assert.match(text, /등록일: 2026\. 12\. 21\. 오전 10:49:22/);
});
