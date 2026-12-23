import assert from "node:assert/strict";
import test from "node:test";
import { copyableAmount, groupAmount, money, parseAmountText, todayKey, ungroupAmount } from "../app/lib/finance.ts";
import { withOldSyrianPound } from "../app/lib/fx.ts";
import { parseSheetNumber } from "../app/lib/sheet.ts";

const plain = (v, c) => money(v, c).replace(/ /g, " ");

test("money: Google Sheets format — symbol, comma thousands, dot decimals", () => {
  assert.equal(plain(20000), "$ 20,000.00");
  assert.equal(plain(44835.5, "EUR"), "€ 44,835.50");
  assert.equal(plain(-1250.4), "-$ 1,250.40");
  assert.equal(plain(0), "$ 0.00");
  assert.equal(plain(114700000, "SYP"), "SYP 114,700,000");
  assert.equal(plain(1.5, "SYP"), "SYP 1.50");
});

test("money: the copied amount is a plain number", () => {
  assert.equal(copyableAmount(20000), "20000");
  assert.equal(copyableAmount(0.1 + 0.2), "0.3");
  assert.equal(copyableAmount(-44835.5), "-44835.5");
});

test("money: pasted amounts are read in both number styles", () => {
  for (const text of ["20,000.00", "$ 20,000", "20.000,00", "20.000", "20000", "USD 20,000"]) assert.equal(parseAmountText(text), 20000, text);
  assert.equal(parseAmountText("1,5"), 1.5);
  assert.equal(parseAmountText("0.125"), 0.125);
  assert.equal(parseAmountText("(500.00)"), -500);
  assert.equal(parseAmountText("abc"), null);
});

test("money: the amount box groups digits while typing", () => {
  assert.equal(groupAmount("20000"), "20,000");
  assert.equal(groupAmount("20000.", 2), "20,000.");
  assert.equal(groupAmount("1234567.899", 2), "1,234,567.89");
  assert.equal(groupAmount("20000", 10, 2), "20,000.00");
  assert.equal(groupAmount(""), "");
  assert.equal(ungroupAmount("20,000.50"), "20000.50");
});

test("rates: the automatic SYP rate is converted to the old pound the records use", () => {
  assert.deepEqual(withOldSyrianPound({ SYP: 121.834619, EUR: 0.93 }), { SYP: 12183.46, EUR: 0.93 });
  assert.deepEqual(withOldSyrianPound({ SYP: 13000 }), { SYP: 13000 });
  assert.deepEqual(withOldSyrianPound({ EUR: 0.93 }), { EUR: 0.93 });
});

test("note sheets: a single comma before three digits separates thousands", () => {
  assert.equal(parseSheetNumber("20,000"), 20000);
  assert.equal(parseSheetNumber("1,5"), 1.5);
  assert.equal(parseSheetNumber("0,125"), 0.125);
  assert.equal(parseSheetNumber("1.250,50"), 1250.5);
});

test("todayKey: the calendar day follows the time zone, not UTC", () => {
  const tz = "Europe/Istanbul";
  assert.equal(todayKey(new Date("2026-12-18T21:36:00Z"), tz), "2026-12-19", "00:36 in Istanbul is already the next day");
  assert.equal(todayKey(new Date("2026-12-18T20:59:59Z"), tz), "2026-12-18");
  assert.equal(todayKey(new Date("2026-12-31T21:00:00Z"), tz), "2027-01-01", "year and month roll over too");
  assert.equal(todayKey(new Date("2026-03-04T12:00:00Z"), "UTC"), "2026-03-04", "two-digit month and day");
  // Saat dilimi verilmezse bilgisayarın kendi günü.
  const now = new Date(2026, 0, 5, 0, 30);
  assert.equal(todayKey(now), "2026-01-05");
});
