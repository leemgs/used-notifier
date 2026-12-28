'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { parsePriceValue, formatPrice } = require('../price');
const { isUrgentFreeItem } = require('../free');
const { matchesWatch } = require('../daangn');

test('가격 필드의 정확한 무료 표기와 정규 가격을 인식한다', () => {
  for (const price of ['나눔', '무료', '무료 나눔', '무료나눔', '0원', 0, '0.0 KRW']) {
    assert.equal(parsePriceValue(price), 0);
  }
  for (const price of ['16,000원', '16000.0 KRW', 16000]) {
    assert.equal(parsePriceValue(price), 16000);
  }
});

test('무료배송이 붙은 판매 가격을 무료 나눔으로 오인하지 않는다', () => {
  const price = '10,000원 (무료배송)';
  const item = { title: '의자', price, priceValue: parsePriceValue(price), postedMinutes: 5 };
  assert.equal(item.priceValue, 10000);
  assert.equal(matchesWatch(item, { keyword: '의자', location: '', maxPrice: 0 }), false);
  assert.equal(isUrgentFreeItem(item), false);
});

test('가격을 알 수 없는 배송·문의 문구나 음수를 무료로 분류하지 않는다', () => {
  for (const price of ['무료배송', '배송비 0원', '무료배송 0원', '가격제안', '-1원', '0원부터', '0.1원', '1,2원']) {
    assert.equal(parsePriceValue(price), null, price);
    assert.equal(isUrgentFreeItem({ price: formatPrice(price), priceValue: parsePriceValue(price), postedMinutes: 5 }), false, price);
  }
});
