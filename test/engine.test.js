'use strict';

const test = require('node:test');
const assert = require('node:assert');
const E = require('../public/js/engine.js');

const TOMATO = { crop: 'tomato', variety: 'country', grade: 'medium', qty: 10, unit: 'crate' };

test('call starts with a Tamil greeting that asks for crop and quantity', () => {
  const call = E.createCall();
  const r = call.start();
  assert.match(r.reply.ta, /வணக்கம்/);
  assert.match(r.reply.ta, /எந்த காய்/);
  assert.strictEqual(r.event, 'greeting');
});

test('understands "10 crate nattu thakkali, medium quality"', () => {
  const u = E.parseUtterance('10 crate nattu thakkali, medium quality');
  assert.strictEqual(u.crop, 'tomato');
  assert.strictEqual(u.variety, 'country');
  assert.strictEqual(u.grade, 'medium');
  assert.strictEqual(u.qty, 10);
  assert.strictEqual(u.unit, 'crate');
});

test('understands Tanglish compound numbers: "irupathu anju petti vengayam"', () => {
  const u = E.parseUtterance('irupathu anju petti vengayam');
  assert.strictEqual(u.crop, 'onion');
  assert.strictEqual(u.qty, 25);
  assert.strictEqual(u.unit, 'crate');
});

test('understands Tamil-script numbers: "பத்து பெட்டி தக்காளி"', () => {
  const u = E.parseUtterance('பத்து பெட்டி தக்காளி');
  assert.strictEqual(u.crop, 'tomato');
  assert.strictEqual(u.qty, 10);
  assert.strictEqual(u.unit, 'crate');
});

test('asks for confirmation, then reads two market prices and asks about a tempo', () => {
  const call = E.createCall();
  call.start();
  const confirm = call.handle('10 crate nattu thakkali medium');
  assert.match(confirm.reply.ta, /சரியா/);
  assert.strictEqual(confirm.step, 'confirm');

  const prices = call.handle('aama');
  assert.match(prices.reply.ta, /வேலூர்/);
  assert.match(prices.reply.ta, /கோயம்பேடு/);
  assert.match(prices.reply.ta, /டெம்போ/);
});

test('with a tempo, recommends the market that keeps the most money', () => {
  const call = E.createCall();
  call.start();
  call.handle('10 crate nattu thakkali');
  call.handle('aama');
  const r = call.handle('tempo irukku');
  assert.strictEqual(r.step, 'negotiate');
  assert.match(r.reply.ta, /வேலூர்/);
  assert.match(r.reply.ta, /அதிகம்/);
});

test('without a tempo, recommends the nearest market', () => {
  const call = E.createCall();
  call.start();
  call.handle('10 crate nattu thakkali');
  call.handle('aama');
  const r = call.handle('tempo illa');
  assert.match(r.reply.ta, /அருகில்/);
  assert.match(r.reply.ta, /வேலூர்/);
});

test('judges a low trader offer and says how much to ask for', () => {
  const deal = E.evaluateDeal(TOMATO, 10);
  assert.strictEqual(deal.verdict, 'low');
  assert.strictEqual(deal.marketPrice, 15);
  assert.strictEqual(deal.askFor, 13);
  assert.match(deal.message.en, /ask for at least ₹13/i);
});

test('judges fair and good trader offers', () => {
  assert.strictEqual(E.evaluateDeal(TOMATO, 14).verdict, 'fair');
  assert.strictEqual(E.evaluateDeal(TOMATO, 17).verdict, 'good');
});

test('a deal check through the dialogue mentions the amount to ask', () => {
  const call = E.createCall();
  call.start();
  call.handle('10 crate nattu thakkali');
  call.handle('aama');
  call.handle('tempo irukku');
  const r = call.handle('trader pathu rupai kekkuraan');
  assert.strictEqual(r.event, 'deal');
  assert.match(r.reply.en, /₹13/);
});

test('never guesses: confidence below 0.6 asks again without filling slots', () => {
  const call = E.createCall();
  call.start();
  const r = call.handle('10 crate thakkali', { confidence: 0.4 });
  assert.strictEqual(r.event, 'not-heard');
  assert.match(r.reply.ta, /மன்னிக்கவும்/);
  assert.strictEqual(r.slots.crop, null);
});

test('two failures in a row switch to the keypad', () => {
  const call = E.createCall();
  call.start();
  call.handle('thakkali', { confidence: 0.3 });
  const r = call.handle('thakkali', { confidence: 0.3 });
  assert.strictEqual(r.event, 'keypad-fallback');
  assert.strictEqual(r.keypad, true);
  assert.match(r.reply.ta, /1 தக்காளி/);
});

test('an unknown crop is told which crops are covered', () => {
  const call = E.createCall();
  call.start();
  const r = call.handle('carrot rate enna');
  assert.match(r.reply.ta, /தக்காளி, வெங்காயம், கத்தரிக்காய்/);
});

test('a very large quantity is read back before it is used', () => {
  const call = E.createCall();
  call.start();
  const r = call.handle('250 crate thakkali');
  assert.strictEqual(r.event, 'readback');
  assert.match(r.reply.ta, /250/);
  assert.match(r.reply.ta, /சரியா/);
});

test('silence asks again once, then ends politely', () => {
  const call = E.createCall();
  call.start();
  const first = call.silence();
  assert.strictEqual(first.done, false);
  assert.match(first.reply.ta, /மீண்டும்/);
  const second = call.silence();
  assert.strictEqual(second.done, true);
  assert.match(second.reply.ta, /நன்றி/);
});

test('ranking subtracts transport cost, and the crate is 20 kg', () => {
  const ranked = E.rankMarkets(TOMATO, true);
  const koyambedu = ranked.find((m) => m.id === 'koyambedu');
  assert.strictEqual(E.UNIT_KG.crate, 20);
  assert.strictEqual(koyambedu.revenue, 3600);
  assert.strictEqual(koyambedu.transport, 1680);
  assert.strictEqual(koyambedu.net, 1920);
  assert.ok(koyambedu.net < koyambedu.revenue);
});

test('the price table has three markets with prices for every crop', () => {
  assert.strictEqual(E.MARKETS.length, 3);
  E.MARKETS.forEach((m) => {
    ['tomato', 'onion', 'brinjal'].forEach((crop) => {
      assert.ok(m.prices[crop] > 0, m.id + ' has no price for ' + crop);
    });
  });
  assert.ok(E.COST_PER_KM > 0);
});

test('a correction in the confirmation step updates the quantity', () => {
  const call = E.createCall();
  call.start();
  call.handle('10 crate nattu thakkali');
  const r = call.handle('illa, 40 petti');
  assert.strictEqual(r.step, 'confirm');
  assert.match(r.reply.ta, /40/);
  assert.strictEqual(r.slots.qty, 40);
});

// ---- regression tests: conversation must not get stuck after advice ----
test('after advice, a corrected quantity starts a fresh check', () => {
  const call = E.createCall();
  call.start();
  call.handle('10 crate nattu thakkali, medium quality');
  call.handle('aama');
  call.handle('tempo irukku');
  call.handle('trader pathu rupai kekkuraan');
  const r = call.handle('illa, 40 petti');
  assert.equal(r.step, 'confirm');
  assert.equal(r.slots.qty, 40);
  assert.equal(call.handle('aama').step, 'tempo');
});

test('after advice, a new crop resets the details', () => {
  const call = E.createCall();
  call.start();
  call.handle('10 crate nattu thakkali');
  call.handle('aama');
  call.handle('tempo illa');
  const r = call.handle('5 petti kathirikai');
  assert.equal(r.step, 'confirm');
  assert.equal(r.slots.crop, 'brinjal');
});

test('unknown crop is explained, not ignored', () => {
  const call = E.createCall();
  call.start();
  const r = call.handle('carrot rate enna');
  assert.match(r.reply.en, /only cover tomato, onion and brinjal/);
});

test('gibberish twice switches to the keypad', () => {
  const call = E.createCall();
  call.start();
  assert.equal(call.handle('blah blah').event, 'not-understood');
  assert.equal(call.handle('blah blah').event, 'keypad-fallback');
});

test('offer before crop is kept until the crop is known', () => {
  const call = E.createCall();
  call.start();
  assert.equal(call.handle('vyabari 10 rupai kekkuraan').step, 'details');
  const r = call.handle('kathirikai');
  assert.equal(r.event, 'deal');
});

test('out-of-range offer read back, then confirmed', () => {
  const call = E.createCall();
  call.start();
  call.handle('10 crate nattu thakkali');
  call.handle('aama');
  call.handle('tempo irukku');
  assert.equal(call.handle('trader 500 rupai').event, 'readback');
  assert.equal(call.handle('aama').event, 'deal');
});

test('clear speech during keypad mode returns to voice', () => {
  const call = E.createCall();
  call.start();
  call.handle('x', { confidence: 0.2 });
  assert.equal(call.handle('x', { confidence: 0.2 }).event, 'keypad-fallback');
  const r = call.handle('10 petti vengayam', { confidence: 0.95 });
  assert.equal(r.step, 'confirm');
  assert.equal(r.keypad, false);
});
