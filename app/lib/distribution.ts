import { isStatExcluded, normalizeParty, partyKey } from "./debts";
import type { RecordItem } from "./types";

// Dağıtım tablosu (Kasa-Gelir-Gider Detayları → "Dağıtım" sekmesi): her kasanın aldığı para, giderlerinin kişilere
// dağılımı, toplam gider ve kalan. Sütunlar kayıtlardaki Kişi alanından oluşur; aynı kişi büyük/küçük harf ve boşluk
// farkıyla yazılmışsa tek sütunda toplanır. Para birimleri hiçbir yerde birbirine çevrilmez: her tutar para birimine
// göre ayrı tutulur ve hücrede alt alta gösterilir. Döviz bozdurma kayıtları, diğer gelir/gider toplamları gibi
// dışarıda kalır (bkz. lib/debts.ts isStatExcluded); kalan = alınan − gider.

export type ByCurrency = Record<string, number>;
export const NO_PERSON = "";

export type DistributionPerson = { key: string; name: string; count: number };
export type DistributionRow = {
  kasa: string;
  income: ByCurrency;
  byPerson: Record<string, ByCurrency>;
  expense: ByCurrency;
  remaining: ByCurrency;
};
export type Distribution = { persons: DistributionPerson[]; rows: DistributionRow[] };

const add = (by: ByCurrency, currency: string, v: number) => {
  by[currency] = Math.round(((by[currency] ?? 0) + v) * 100) / 100;
};
export const mergeBy = (list: ByCurrency[]): ByCurrency => {
  const out: ByCurrency = {};
  for (const by of list) for (const [c, v] of Object.entries(by)) add(out, c, v);
  return out;
};
export const minusBy = (a: ByCurrency, b: ByCurrency): ByCurrency =>
  mergeBy([a, Object.fromEntries(Object.entries(b).map(([c, v]) => [c, -v]))]);

export const personKeyOf = (person: string) => (normalizeParty(person) ? partyKey(person) : NO_PERSON);

// Tablo iki türlü kurulabilir: sütunlar kayıtların Kişi alanından ("person") ya da Birim Adı alanından ("project") oluşur.
// Her iki alanda da aynı ad büyük/küçük harf ve boşluk farkıyla yazılmışsa tek sütunda toplanır.
export type DistributionField = "person" | "project";
export const fieldValue = (x: RecordItem, field: DistributionField): string => (field === "project" ? x.project : x.person) ?? "";

// kasas: tabloda görünecek kasalar, görünecekleri sırayla. Hiç hareketi olmayan kasalar tabloya girmez.
export function computeDistribution(
  records: RecordItem[],
  kasas: string[],
  inPeriod: (x: RecordItem) => boolean = () => true,
  field: DistributionField = "person",
): Distribution {
  const wanted = new Set(kasas);
  const rows = new Map<string, DistributionRow>();
  // Kişinin adı en çok hangi yazılışla geçiyorsa sütun başlığında o görünür.
  const spellings = new Map<string, Map<string, number>>();
  const counts = new Map<string, number>();

  for (const x of records) {
    if (!wanted.has(x.cashAccount) || !inPeriod(x) || isStatExcluded(x) || !x.amount) continue;
    let row = rows.get(x.cashAccount);
    if (!row) {
      row = { kasa: x.cashAccount, income: {}, byPerson: {}, expense: {}, remaining: {} };
      rows.set(x.cashAccount, row);
    }
    const currency = x.currency || "USD";
    if (x.kind === "income") {
      add(row.income, currency, x.amount);
      continue;
    }
    add(row.expense, currency, x.amount);
    const value = fieldValue(x, field);
    const key = personKeyOf(value);
    add((row.byPerson[key] ??= {}), currency, x.amount);
    counts.set(key, (counts.get(key) ?? 0) + 1);
    if (key !== NO_PERSON) {
      const names = spellings.get(key) ?? new Map<string, number>();
      const name = normalizeParty(value);
      names.set(name, (names.get(name) ?? 0) + 1);
      spellings.set(key, names);
    }
  }

  for (const row of rows.values()) row.remaining = minusBy(row.income, row.expense);

  // Sütun sırası: en çok gider kaydı olan kişi solda; kişisi boş kayıtlar en sağda.
  const persons: DistributionPerson[] = [...counts.entries()]
    .filter(([key]) => key !== NO_PERSON)
    .map(([key, count]) => ({ key, count, name: [...spellings.get(key)!.entries()].sort((a, b) => b[1] - a[1])[0][0] }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, "tr"));
  if (counts.has(NO_PERSON)) persons.push({ key: NO_PERSON, name: "", count: counts.get(NO_PERSON)! });

  return { persons, rows: kasas.map((k) => rows.get(k)).filter((r): r is DistributionRow => Boolean(r)) };
}

// Kişi alanı muhtemelen hatalı olan gider kayıtları: boş, açıklama gibi uzun ya da birden çok kişiyi birleştiren yazılar.
export type PersonIssue = "empty" | "long" | "combined" | "similar";
export function personIssue(person: string): PersonIssue | null {
  const p = normalizeParty(person);
  if (!p) return "empty";
  if (p.length > 24 || p.split(" ").length > 3) return "long";
  if (/[+&/,;]|\s(ve|and|û)\s/i.test(p)) return "combined";
  return null;
}
// Birim adları uzun ya da birleşik olabilir (ör. "Proje Garis / Saha"): yalnız boş olanlar sorunludur.
export function fieldIssue(value: string, field: DistributionField): PersonIssue | null {
  if (field === "person") return personIssue(value);
  return normalizeParty(value) ? null : "empty";
}

// Noktalama ve boşluk farkıyla ayrı sütunlara düşen kişiler ("SDR" / "SD-R", "Ş.DILGEŞ" / "Ş DILGEŞ"): her kişi anahtarı
// için, aynı harflerden oluşan öteki yazılışlar.
const lettersOf = (key: string) => key.replace(/[^\p{L}\p{N}]/gu, "");
export function similarPersons(persons: string[]): Map<string, string[]> {
  const byLetters = new Map<string, Set<string>>();
  for (const person of persons) {
    const key = personKeyOf(person);
    if (key === NO_PERSON || !lettersOf(key)) continue;
    const set = byLetters.get(lettersOf(key)) ?? new Set<string>();
    set.add(normalizeParty(person));
    byLetters.set(lettersOf(key), set);
  }
  const out = new Map<string, string[]>();
  for (const set of byLetters.values()) {
    const keys = new Map<string, string>();
    for (const name of set) if (!keys.has(personKeyOf(name))) keys.set(personKeyOf(name), name);
    if (keys.size < 2) continue;
    for (const key of keys.keys()) out.set(key, [...keys].filter(([k]) => k !== key).map(([, name]) => name));
  }
  return out;
}
