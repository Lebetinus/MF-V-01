import assert from "node:assert/strict";
import test from "node:test";
import { register } from "node:module";

// Uygulama dosyaları birbirini uzantısız içe aktarır ("./debts"); Node'un tür ayıklayıcısı için ".ts" eklenir.
register(
  "data:text/javascript," +
    encodeURIComponent(
      "export async function resolve(s, c, next) { try { return await next(s, c); } catch (e) { if (s.startsWith('.') && !/\\.[cm]?[jt]s$/.test(s)) return next(s + '.ts', c); throw e; } }",
    ),
);
const { computeDistribution, fieldIssue, personIssue, similarPersons } = await import("../app/lib/distribution.ts");

let id = 0;
const rec = (kind, cashAccount, amount, currency = "USD", person = "", extra = {}) => ({
  id: ++id, kind, cashAccount, amount, currency, person, date: "2026-11-30", source: "", detail: "", note: "", project: "", tags: [], ...extra,
});

test("distribution: income, expenses per person, total and remaining per kasa", () => {
  const records = [
    rec("income", "GENEL-KASA", 1185925),
    rec("expense", "GENEL-KASA", 200000, "USD", "ALAN"),
    rec("expense", "GENEL-KASA", 620200, "USD", "KM"),
    rec("expense", "GENEL-KASA", 76000, "USD", "SUL"),
    rec("expense", "GENEL-KASA", 150000, "USD", "HSN"),
    rec("income", "Proje Garis", 500000),
    rec("expense", "Proje Garis", 170864, "USD", "UB"),
  ];
  const { rows, persons } = computeDistribution(records, ["GENEL-KASA", "Proje Garis"]);
  assert.deepEqual(rows.map((r) => r.kasa), ["GENEL-KASA", "Proje Garis"]);
  assert.deepEqual(rows[0].expense, { USD: 1046200 });
  assert.deepEqual(rows[0].remaining, { USD: 139725 });
  assert.deepEqual(rows[0].byPerson.KM, { USD: 620200 });
  assert.deepEqual(rows[1].remaining, { USD: 329136 });
  assert.equal(persons.length, 5);
});

test("distribution: currencies are never mixed, each is totalled on its own", () => {
  const records = [
    rec("income", "EL EMAAR", 94791000, "SYP"),
    rec("income", "EL EMAAR", 60),
    rec("expense", "EL EMAAR", 15000000, "SYP", "ALAN"),
    rec("expense", "EL EMAAR", 1498.48, "USD", "ALAN"),
  ];
  const [row] = computeDistribution(records, ["EL EMAAR"]).rows;
  assert.deepEqual(row.byPerson.ALAN, { SYP: 15000000, USD: 1498.48 });
  assert.deepEqual(row.remaining, { SYP: 79791000, USD: -1438.48 });
});

test("distribution: the same person written differently is one column; empty person is its own column", () => {
  const records = [
    rec("expense", "K", 10, "USD", "alan"),
    rec("expense", "K", 5, "USD", " ALAN "),
    rec("expense", "K", 3, "USD", "ALAN"),
    rec("expense", "K", 7, "USD", ""),
  ];
  const { rows, persons } = computeDistribution(records, ["K"]);
  assert.deepEqual(persons.map((p) => [p.key, p.name]), [["ALAN", "ALAN"], ["", ""]]);
  assert.deepEqual(rows[0].byPerson.ALAN, { USD: 18 });
  assert.deepEqual(rows[0].byPerson[""], { USD: 7 });
});

test("distribution: exchange records, other kasas and other periods are left out", () => {
  const records = [
    rec("expense", "K", 100, "USD", "KM", { fxRole: "out" }),
    rec("expense", "X", 100, "USD", "KM"),
    rec("expense", "K", 40, "USD", "KM", { date: "2025-01-10" }),
    rec("expense", "K", 60, "USD", "KM"),
  ];
  const { rows } = computeDistribution(records, ["K"], (x) => x.date.startsWith("2026"));
  assert.deepEqual(rows[0].byPerson.KM, { USD: 60 });
});

test("distribution: suspicious Person values are flagged", () => {
  assert.equal(personIssue(""), "empty");
  assert.equal(personIssue("BU PARA 2025 YILINDA 682 KASASINDAN ALINMIŞ"), "long");
  assert.equal(personIssue("HSN+ALAN"), "combined");
  assert.equal(personIssue("HSN ve ALAN"), "combined");
  assert.equal(personIssue("M.Maliye"), null);
  assert.equal(personIssue("Ş. DILGEŞ"), null);
});

test("distribution: spellings that differ only in punctuation are flagged as similar", () => {
  const similar = similarPersons(["SDR", "SD-R", "sd-r", "KM", "Ş.DILGEŞ", "Ş DILGEŞ", ""]);
  assert.deepEqual(similar.get("SDR"), ["SD-R"]);
  assert.deepEqual(similar.get("SD-R"), ["SDR"]);
  assert.deepEqual(similar.get("Ş.DILGEŞ"), ["Ş DILGEŞ"]);
  assert.equal(similar.has("KM"), false);
});

test("distribution: columns can come from the Unit Name (project) field instead of Person", () => {
  const records = [
    rec("income", "GENEL-KASA", 1000),
    rec("expense", "GENEL-KASA", 300, "USD", "ALAN", { project: "Proje Garis" }),
    rec("expense", "GENEL-KASA", 200, "USD", "KM", { project: " proje  garis " }),
    rec("expense", "GENEL-KASA", 100, "EUR", "KM", { project: "Saha" }),
    rec("expense", "GENEL-KASA", 50, "USD", "ALAN"),
  ];
  const byUnit = computeDistribution(records, ["GENEL-KASA"], () => true, "project");
  assert.deepEqual(byUnit.persons.map((p) => p.name), ["Proje Garis", "Saha", ""], "same unit in any letter case is one column; no unit is last");
  const [row] = byUnit.rows;
  assert.deepEqual(row.byPerson[byUnit.persons[0].key], { USD: 500 });
  assert.deepEqual(row.byPerson[""], { USD: 50 });
  assert.deepEqual(row.remaining, { USD: 450, EUR: -100 }, "totals do not depend on the choice");
  const byPerson = computeDistribution(records, ["GENEL-KASA"]);
  assert.deepEqual(byPerson.persons.map((p) => p.name).sort(), ["ALAN", "KM"]);
  assert.deepEqual(byPerson.rows[0].remaining, row.remaining);
});

test("distribution: only an empty Unit Name is flagged; long or combined unit names are fine", () => {
  assert.equal(fieldIssue("", "project"), "empty");
  assert.equal(fieldIssue("Proje Garis / Saha Futbol Sahası Yapımı", "project"), null);
  assert.equal(fieldIssue("HSN+ALAN", "person"), "combined");
});
