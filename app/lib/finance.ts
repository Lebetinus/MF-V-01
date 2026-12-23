import type { Language, RecordItem } from "./types";

export function total(rows: RecordItem[]) {
  return rows.reduce((a, b) => a + b.amount, 0);
}
// Sums by currency instead of blending unlike units into one number.
// Used for the top-level totals (Dashboard cards, list "Tümü" pills) where
// silently adding e.g. USD and TRY amounts together would show a wrong
// figure; per-record/per-group displays elsewhere still use total()/money()
// since a single named cash account or category is virtually always one
// currency in practice.
export function combineByCurrency(parts: { rows: RecordItem[]; sign?: number }[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const part of parts) {
    const sign = part.sign ?? 1;
    for (const r of part.rows) out[r.currency] = (out[r.currency] ?? 0) + sign * r.amount;
  }
  return out;
}
// Para biçimi Google Sheets'teki gibidir: simge solda, binlik virgül, ondalık nokta ("$ 20,000.00").
// Ekranda components/Money.tsx çizer (kopyalama simgesiyle); money() yalnız düz metin gereken yerler içindir
// (açıklama balonu, bildirim, seçim listesi, Excel metni).
const SYMBOLS: Record<string, string> = { USD: "$", EUR: "€", TRY: "₺", GBP: "£" };
// Kuruşu kullanılmayan birimler: tutar tam sayıysa ".00" yazılmaz.
const WHOLE_UNITS = new Set(["SYP", "IQD"]);
const round2 = (v: number) => Math.round(v * 100) / 100 || 0;
export function moneyParts(v: number, currency: string = "USD"): { sign: string; symbol: string; text: string } {
  const n = round2(v);
  const digits = WHOLE_UNITS.has(currency) && Number.isInteger(n) ? 0 : 2;
  return {
    sign: n < 0 ? "-" : "",
    symbol: SYMBOLS[currency] ?? currency,
    text: Math.abs(n).toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits }),
  };
}
export function money(v: number, currency: string = "USD") {
  const p = moneyParts(v, currency);
  return `${p.sign}${p.symbol}\u00A0${p.text}`;
}
// Panoya giden sayı: ayırıcısız, ondalığı noktalı.
export const copyableAmount = (v: number) => String(round2(v));
// Excel hücre biçimi (muhasebe): simge hücrenin solunda, tutar sağında.
export const excelMoneyFormat = (currency: string) => {
  const symbol = `"${SYMBOLS[currency] ?? currency}"* `;
  return `${symbol}#,##0.00;[Red]-${symbol}#,##0.00`;
};
// Yazılan / yapıştırılan tutar metni: "20,000.00", "$ 20,000", "20.000,00", "44835.5", "(500)" … Sayı değilse null.
// Tek tür ayırıcı varsa ve arkasında tam üç hane duruyorsa binliktir ("20,000" ve "20.000" = 20000).
export function parseAmountText(text: string): number | null {
  let s = text.replace(/[$€£₺]|USD|EUR|TRY|TL|IQD|SYP|GBP/gi, "").replace(/\s/g, "").replace(/−/g, "-");
  let negative = false;
  if (/^\(.*\)$/.test(s)) { negative = true; s = s.slice(1, -1); }
  if (/^[-+]/.test(s)) { negative = negative || s[0] === "-"; s = s.slice(1); }
  if (!/^\d[\d.,]*$|^[.,]\d+$/.test(s)) return null;
  const dot = s.lastIndexOf(".");
  const comma = s.lastIndexOf(",");
  if (dot >= 0 && comma >= 0) s = comma > dot ? s.replace(/\./g, "").replace(",", ".") : s.replace(/,/g, "");
  else if (dot >= 0 || comma >= 0) s = /^[1-9]\d{0,2}([.,]\d{3})+$/.test(s) ? s.replace(/[.,]/g, "") : s.replace(",", ".");
  const n = Number(s);
  return Number.isFinite(n) ? (negative ? -n : n) : null;
}
// Tutar kutusunun metni: "20000.5" → "20,000.5". maxDecimals fazlasını atar, minDecimals sıfırla tamamlar.
export const ungroupAmount = (text: string) => text.replace(/,/g, "").replace(/\.$/, "");
export function groupAmount(raw: string, maxDecimals = 10, minDecimals = 0): string {
  const s = raw.replace(/[^\d.]/g, "");
  if (!s) return "";
  const dot = s.indexOf(".");
  const whole = (dot < 0 ? s : s.slice(0, dot)).replace(/^0+(?=\d)/, "").slice(0, 13) || "0";
  const decimals = dot < 0 ? "" : s.slice(dot + 1).replace(/\./g, "").slice(0, maxDecimals);
  const tail = decimals.padEnd(minDecimals, "0");
  return whole.replace(/\B(?=(\d{3})+$)/g, ",") + (tail ? `.${tail}` : dot >= 0 ? "." : "");
}
// Döviz kurları "1 USD = X birim" biçimindedir. USD ise kendisi, kur tanımsızsa null döner.
export type ExchangeRates = Record<string, number>;
export function toUsd(amount: number, currency: string, rates: ExchangeRates): number | null {
  if (currency === "USD") return amount;
  const rate = rates[currency];
  return rate && rate > 0 ? amount / rate : null;
}
// Gösterge sırası: önce $ (USD), sonra Euro, sonra diğer para birimleri (tutarı büyükten küçüğe).
const CURRENCY_RANK: Record<string, number> = { USD: 0, EUR: 1 };
export function orderedMoney(byCurrency: Record<string, number>): [string, number][] {
  return Object.entries(byCurrency)
    .filter(([, v]) => v !== 0)
    .sort((a, b) => (CURRENCY_RANK[a[0]] ?? 2) - (CURRENCY_RANK[b[0]] ?? 2) || Math.abs(b[1]) - Math.abs(a[1]));
}
export function moneyBreakdown(byCurrency: Record<string, number>): string {
  const entries = orderedMoney(byCurrency);
  if (!entries.length) return money(0);
  return entries.map(([currency, v]) => money(v, currency)).join(" + ");
}
export function date(v: string, _language: Language = "tr") {
  const stored = parseStoredDate(v);
  const [year, month, day] = stored.split("-");
  return `${day}.${month}.${year}`;
}
// Stricter sibling of parseStoredDate for Excel import: returns null on an
// unrecognized date instead of silently defaulting to today, so a bad row
// gets rejected and reported rather than misfiled under the wrong day.
export function parseImportDate(value: unknown): string | null {
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  const raw = String(value ?? "").trim();
  if (!raw) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) return raw;
  const match = raw.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/);
  if (match) {
    const [, day, month, year] = match;
    return `${year}-${month.padStart(2, "0")}-${day.padStart(2, "0")}`;
  }
  return null;
}
// Takvim günü "YYYY-AA-GG". toISOString() UTC gününü verir: Türkiye'de 00:00-03:00 arası bir önceki gün çıkar.
// Tarayıcıda kullanıcının kendi saati, sunucuda (saati UTC) BUSINESS_TIME_ZONE verilerek işletmenin saati kullanılır.
export const BUSINESS_TIME_ZONE = "Europe/Istanbul";
export function todayKey(now: Date = new Date(), timeZone?: string): string {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone, calendar: "gregory", numberingSystem: "latn", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(now);
  const part = (type: string) => parts.find((p) => p.type === type)!.value;
  return `${part("year")}-${part("month")}-${part("day")}`;
}
export function parseStoredDate(value: unknown) {
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  const raw = String(value ?? "").trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) return raw;
  const match = raw.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/);
  if (match) {
    const [, day, month, year] = match;
    return `${year}-${month.padStart(2, "0")}-${day.padStart(2, "0")}`;
  }
  return todayKey();
}
// Arşiv görüntüleri (eski "kasa kaydı" türü dahil) için de kullanılır; tür olduğu gibi korunur.
export function normalizeRecord<T extends Omit<RecordItem, "kind"> & { kind: string }>(x: T): T {
  return {
    ...x,
    detail: x.detail || "",
    tags: Array.isArray(x.tags) ? x.tags : [],
    link: x.link || "",
    cashAccount: x.cashAccount || "",
    attachments: Array.isArray(x.attachments) ? x.attachments : [],
    detailTable: Array.isArray(x.detailTable) ? x.detailTable : [],
    detailTableLayout: {
      cols: Array.isArray(x.detailTableLayout?.cols) ? x.detailTableLayout!.cols : [],
      rows: Array.isArray(x.detailTableLayout?.rows) ? x.detailTableLayout!.rows : [],
      colAlign: Array.isArray(x.detailTableLayout?.colAlign) ? x.detailTableLayout!.colAlign : [],
      cellAlign:
        x.detailTableLayout?.cellAlign && typeof x.detailTableLayout.cellAlign === "object" ? x.detailTableLayout.cellAlign : {},
    },
  };
}
