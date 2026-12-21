'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  kstDay,
  daysBetweenDays,
  normalizeSeen,
  pruneSeen,
  isSeen,
  collectOtherSeenIds,
  selectNewItems,
  touchSeen,
  markNotified,
} = require('../check_daangn');

test('kstDay 는 UTC 시각을 한국(UTC+9) 날짜로 변환한다', () => {
  // 2026-09-26 20:00Z = 한국 2026-09-27 05:00 → 날짜는 09-27
  assert.equal(kstDay(Date.parse('2026-09-26T20:00:00Z')), '2026-09-27');
  // 2026-09-27 14:00Z = 한국 2026-09-27 23:00 → 09-27
  assert.equal(kstDay(Date.parse('2026-09-27T14:00:00Z')), '2026-09-27');
  // 2026-09-27 15:00Z = 한국 2026-09-28 00:00 → 09-28
  assert.equal(kstDay(Date.parse('2026-09-27T15:00:00Z')), '2026-09-28');
});

test('daysBetweenDays 는 두 날짜의 일수 차를 구한다', () => {
  assert.equal(daysBetweenDays('2026-09-01', '2026-09-01'), 0);
  assert.equal(daysBetweenDays('2026-09-01', '2026-09-04'), 3);
  assert.equal(daysBetweenDays('2026-09-04', '2026-09-01'), -3);
  assert.equal(daysBetweenDays('bad', '2026-09-01'), Infinity);
});

test('normalizeSeen 은 구버전 배열을 오늘 날짜 맵으로 승격한다', () => {
  const m = normalizeSeen(['a', 'b', 'c'], '2026-09-27');
  assert.deepEqual(m, { a: '2026-09-27', b: '2026-09-27', c: '2026-09-27' });
  // 객체는 문자열 날짜 값만 복사
  assert.deepEqual(normalizeSeen({ a: '2026-09-01', bad: 123 }, '2026-09-27'), { a: '2026-09-01' });
  // 그 외 입력은 빈 맵
  assert.deepEqual(normalizeSeen(undefined, '2026-09-27'), {});
  assert.deepEqual(normalizeSeen(null, '2026-09-27'), {});
});

test('pruneSeen 은 기본값(0)이면 아무것도 지우지 않고, 지정 시에만 기간·상한을 적용한다', () => {
  // 기본값(영구 보관): 오래된 기록도 남긴다.
  const keep = { old: '2026-01-01', fresh: '2026-12-21' };
  assert.equal(pruneSeen(keep, '2026-12-21'), false);
  assert.deepEqual(Object.keys(keep).sort(), ['fresh', 'old']);

  // 보존기간을 명시하면 그 기간이 지난 기록만 지운다.
  const today = '2026-09-27';
  const map = { old: '2026-08-01', midd: '2026-09-20', fresh: '2026-09-27' };
  const changed = pruneSeen(map, today, 30, 0); // 8/1 은 57일 전 → 삭제
  assert.equal(changed, true);
  assert.deepEqual(Object.keys(map).sort(), ['fresh', 'midd']);

  // 상한 명시 시 오래된 날짜부터 제거
  const big = {};
  for (let i = 1; i <= 5; i++) big[`d${i}`] = `2026-09-2${i}`; // 21~25일
  const changed2 = pruneSeen(big, today, 0, 3); // 3개만 남김
  assert.equal(changed2, true);
  assert.deepEqual(Object.keys(big).sort(), ['d3', 'd4', 'd5']);

  // 아무것도 지우지 않으면 false
  assert.equal(pruneSeen({ a: today }, today, 30, 100), false);
});

test('selectNewItems 는 상태에 이미 있는(알린) 매물을 날짜와 무관하게 제외하고 중복 id 도 한 번만 고른다', () => {
  const seenMap = { a: '2026-12-20', b: '2026-09-01' };
  assert.equal(isSeen(seenMap, 'a'), true);
  assert.equal(isSeen(seenMap, 'zzz'), false);
  assert.equal(isSeen(seenMap, null), false);

  const found = [
    { id: 'a', title: '이미 알림(어제)' },
    { id: 'new1', title: '새 매물 1' },
    { id: 'b', title: '이미 알림(오래됨)' },
    { id: 'new1', title: '새 매물 1 중복 카드' },
    { id: 'new2', title: '새 매물 2' },
    { title: 'id 없음' },
  ];
  const picked = selectNewItems(found, seenMap);
  assert.deepEqual(picked.map((it) => it.id), ['new1', 'new2']);
});

// 메인 루프의 중복 판정 흐름을 헬퍼로 재현해 "알림 후 영구 스킵" 동작을 검증한다.
// 규칙: 상태 맵에 없는 매물만 알리고, 알림 성공 시 오늘 날짜로 기록한다.
//       이미 알린 매물은 계속 노출 중이면 마지막으로 본 날짜만 갱신한다.
function simulateRun(prevRaw, foundIds, today, { notifyOk = true } = {}) {
  const seenMap = normalizeSeen(prevRaw != null ? prevRaw : undefined, today);
  const found = foundIds.map((id) => ({ id }));
  touchSeen(seenMap, found, today);
  const newItems = selectNewItems(found, seenMap);
  if (notifyOk) markNotified(seenMap, newItems, today); // 알림 성공 시에만 기록
  pruneSeen(seenMap, today);
  return { newIds: newItems.map((it) => it.id), seenMap };
}

test('한 번 알린 매물은 같은 날에도, 다음 날에도 다시 알리지 않는다(영구 중복 방지)', () => {
  // 1일차 첫 실행: 3건 모두 알림
  let r = simulateRun(undefined, ['x', 'y', 'z'], '2026-12-20');
  assert.deepEqual(r.newIds, ['x', 'y', 'z']);

  // 같은 날 30분 뒤 재실행: 0건
  r = simulateRun(r.seenMap, ['x', 'y', 'z'], '2026-12-20');
  assert.deepEqual(r.newIds, []);

  // 다음 날(날짜 변경)에도 여전히 노출 중이면 다시 알리지 않는다 ← 이전 '매일 리마인더' 중복의 원인
  r = simulateRun(r.seenMap, ['x', 'y', 'z'], '2026-12-21');
  assert.deepEqual(r.newIds, []);

  // 새 매물 w 만 알림. 이미 알린 x·y·z 는 스킵.
  r = simulateRun(r.seenMap, ['x', 'y', 'z', 'w'], '2026-12-21');
  assert.deepEqual(r.newIds, ['w']);
  assert.equal(r.seenMap.w, '2026-12-21');

  // 3일 뒤에도 모두 스킵
  r = simulateRun(r.seenMap, ['x', 'y', 'z', 'w'], '2026-12-23');
  assert.deepEqual(r.newIds, []);
});

test('계속 노출 중인 매물은 마지막으로 본 날짜가 갱신되어 기록이 만료되지 않는다', () => {
  // 보존기간을 명시한 환경에서도 계속 노출 중인 매물은 날짜가 갱신돼 만료되지 않는다.
  let seenMap = { x: '2026-10-01' };
  const found = [{ id: 'x' }];
  assert.equal(touchSeen(seenMap, found, '2026-12-21'), true);
  assert.equal(seenMap.x, '2026-12-21');
  assert.equal(pruneSeen(seenMap, '2026-12-21', 30, 0), false);
  assert.deepEqual(Object.keys(seenMap), ['x']);

  // 같은 날 다시 호출하면 변경 없음
  assert.equal(touchSeen(seenMap, found, '2026-12-21'), false);
});

test('발송 실패 시에는 기록하지 않아 다음 실행에서 재시도하고, 성공 후에는 다시 알리지 않는다', () => {
  // 1차 실행: 이메일 발송 실패 → x 는 상태에 기록되지 않음
  let r = simulateRun(undefined, ['x'], '2026-12-21', { notifyOk: false });
  assert.deepEqual(r.newIds, ['x']);
  assert.deepEqual(r.seenMap, {});

  // 2차 실행: 같은 날 재시도 → x 는 여전히 신규 → 발송 성공 → 기록
  r = simulateRun(r.seenMap, ['x'], '2026-12-21', { notifyOk: true });
  assert.deepEqual(r.newIds, ['x']);
  assert.equal(r.seenMap.x, '2026-12-21');

  // 3차 실행(다음 날): 이미 기록됨 → 다시 알리지 않음
  r = simulateRun(r.seenMap, ['x'], '2026-12-22', { notifyOk: true });
  assert.deepEqual(r.newIds, []);
});

test('구버전 배열에서 마이그레이션된 항목은 날짜가 바뀌어도 다시 알리지 않는다', () => {
  const legacyArray = ['x', 'y'];
  let r = simulateRun(legacyArray, ['x', 'y', 'z'], '2026-09-27');
  assert.deepEqual(r.newIds, ['z']);
  r = simulateRun(r.seenMap, ['x', 'y', 'z'], '2026-09-28');
  assert.deepEqual(r.newIds, []);
});

test('기록은 기본적으로 영구 보관되어 오래 지나도 같은 매물을 다시 알리지 않는다', () => {
  let r = simulateRun(undefined, ['gone'], '2026-07-01');
  assert.deepEqual(r.newIds, ['gone']);
  // 목록에서 사라진 채 60일이 지나도 기본값(영구 보관)에서는 기록이 유지된다.
  r = simulateRun(r.seenMap, [], '2026-08-30');
  assert.deepEqual(Object.keys(r.seenMap), ['gone']);
  // 같은 매물이 다시 나타나도 재알림하지 않는다.
  r = simulateRun(r.seenMap, ['gone'], '2026-08-30');
  assert.deepEqual(r.newIds, []);
});

test('다른 감시 항목(같은 사이트)에서 이미 알린 매물 ID 를 모아 중복 알림을 막는다', () => {
  const state = {
    's24-256::daangn': { shared: '2026-12-21', oldOnly: '2026-12-20' },
    's24-플러스-256::daangn': { p: '2026-12-21' },
    's24-256::joongna': { otherSite: '2026-12-21' },
    's24-수원시::daangn': { legacyMap: '2026-09-27' },
    's24-36만원이하::daangn': { mine: '2026-12-21' },
    '옛-당근-감시': ['legacyArray'],
  };
  const others = collectOtherSeenIds(state, 's24-36만원이하', 'daangn');
  for (const id of ['shared', 'oldOnly', 'p', 'legacyMap', 'legacyArray']) {
    assert.equal(others.has(id), true, `${id} 는 다른 항목이 이미 알린 매물`);
  }
  // 자기 자신의 기록과 다른 사이트(joongna)의 기록은 제외 대상이 아니다.
  assert.equal(others.has('mine'), false);
  assert.equal(others.has('otherSite'), false);

  // 겹치는 매물은 신규 목록에서 빠진다.
  const found = [{ id: 'shared' }, { id: 'mine' }, { id: 'fresh' }];
  const newItems = selectNewItems(found, {}).filter((it) => !others.has(String(it.id)));
  assert.deepEqual(
    newItems.map((it) => it.id),
    ['mine', 'fresh']
  );
});
