"use client";

// Kayıt tablosu sütunlarının içeriğe göre otomatik genişliği. Her sütun, içindeki en geniş hücre kadar (ve başlığı
// okunacak kadar) geniş olur; kısa içerikli sütun daralır, uzun içerikli sütun aşağıdaki üst sınırda kalır ve hücre
// "..." ile kesilir. Yazı genişliği tarayıcının ölçüsüyle (canvas measureText) hesaplanır: yazı tipi ve boyut, tablonun
// CSS'indekiyle aynı tutulur (bkz. globals.css td, .kasaResultGroup .recordsTable td, .personChip, .docChip, .tagRow).
import { date, moneyParts } from "../../lib/finance";
import { localizeData, tx } from "../../lib/i18n";
import type { CashTransfer, Language, RecordItem } from "../../lib/types";
import type { ColumnId } from "./useColumnLayout";
import { detailRowCount } from "./detailTable";
import { shortDocName } from "./documents";

// [en dar, en geniş] (px, hücre dolgusu dahil).
const LIMITS: Record<ColumnId, [number, number]> = {
  date: [70, 130],
  title: [100, 280],
  workspace: [80, 200],
  documents: [56, 200],
  detail: [80, 260],
  messages: [90, 240],
  person: [56, 170],
  alias: [56, 170],
  amount: [90, 200],
  location: [80, 220],
  tags: [56, 220],
  debt: [44, 60],
  action: [40, 200],
};

let canvas: CanvasRenderingContext2D | null | undefined;
let family = "Inter, \"Segoe UI\", Arial, sans-serif";
const cache = new Map<string, number>();

// font: "600 11px" gibi kalınlık + boyut; yazı ailesi sayfanınkiyle aynı.
function textWidth(text: string, font: string): number {
  if (!text) return 0;
  const key = `${font}|${text}`;
  const hit = cache.get(key);
  if (hit !== undefined) return hit;
  if (canvas === undefined) {
    canvas = typeof document === "undefined" ? null : document.createElement("canvas").getContext("2d");
    if (typeof document !== "undefined") family = getComputedStyle(document.body).fontFamily || family;
  }
  let w: number;
  if (canvas) {
    canvas.font = `${font} ${family}`;
    w = canvas.measureText(text).width;
  } else {
    w = text.length * (parseFloat(font.split(" ")[1]) || 12) * 0.6;
  }
  if (cache.size > 20000) cache.clear();
  cache.set(key, w);
  return w;
}

export type AutoWidthContext = {
  language: Language;
  readOnly: boolean;
  // Kasa sayfasındaki Gelir/Gider tabloları daha büyük yazı ve dar dolgu kullanır (bkz. .kasaResultGroup).
  roomy: boolean;
  cashTransfers: CashTransfer[];
  canCopy: boolean;
  canDebtMark: boolean;
  headerLabel: (id: ColumnId) => string;
  workspaceLabel: (x: RecordItem) => string | undefined;
  commentText: (x: RecordItem) => string;
};

export function autoColumnWidths(cols: ColumnId[], rows: RecordItem[], ctx: AutoWidthContext): Record<ColumnId, number> {
  const { language, roomy } = ctx;
  const fs = roomy ? 13 : 11;
  const pad = (roomy ? 12 : 22) + 6; // hücre dolgusu + küçük bir pay
  const chip = (text: string) => textWidth(text, "600 11px") + 20; // .personChip: 9px dolgu + kenarlık
  const transferIds = new Set<number>();
  const pendingIds = new Set<number>();
  for (const t of ctx.cashTransfers) {
    if (t.toRecordId != null) transferIds.add(t.toRecordId);
    if (t.fromRecordId != null) transferIds.add(t.fromRecordId);
    if (t.toRecordId != null && t.status === "pending") pendingIds.add(t.toRecordId);
  }

  // Bir hücrenin içeriğinin dolgusuz genişliği.
  function cell(id: ColumnId, x: RecordItem): number {
    switch (id) {
      case "date":
        return textWidth(date(x.date, language), `800 ${fs}px`);
      case "title": {
        let w = textWidth(localizeData(x.source, language), `${roomy ? 600 : 700} ${fs}px`);
        if (x.debtRole) w += textWidth(tx(language, "Borç", "Debt", "Deyn"), "800 12px") + 20;
        if (x.link && /^https?:\/\//i.test(x.link)) w += 22;
        return w;
      }
      case "detail":
        return textWidth(localizeData(x.detail ?? "", language), `400 ${fs}px`);
      case "workspace":
        return textWidth(localizeData(ctx.workspaceLabel(x) ?? "—", language), `400 ${fs}px`);
      case "location":
        return Math.max(
          textWidth(localizeData(x.project ?? "", language), `400 ${fs}px`),
          x.cashAccount ? textWidth(`▣ ${localizeData(x.cashAccount, language)}`, "400 11px") : 0,
        );
      case "documents": {
        const docs = x.attachments ?? [];
        const tableRows = detailRowCount(x.detailTable);
        if (!docs.length && !tableRows) return textWidth("—", `400 ${fs}px`);
        const parts: number[] = [];
        if (docs.length) parts.push(textWidth(`📎 ${shortDocName(docs[0].name)}${docs.length > 1 ? ` +${docs.length - 1}` : ""}`, "600 11px") + 22);
        if (tableRows) parts.push(textWidth(`▦ ${tx(language, "Detay", "Details", "Hûrguliyan")} · ${tableRows}`, "400 11px") + 22);
        return parts.reduce((a, b) => a + b, 0) + (parts.length - 1) * 4;
      }
      case "messages":
        return textWidth(ctx.commentText(x), `400 ${fs}px`) + 24;
      case "person":
        return x.person ? chip(localizeData(x.person, language)) : 0;
      case "alias":
        return x.alias ? chip(localizeData(x.alias, language)) : 0;
      case "amount": {
        const p = moneyParts(x.amount, x.currency);
        const font = `${roomy ? 650 : 800} ${fs}px`;
        // Simge + boşluk + tutar + kopyalama simgesi (bkz. Money, .mny, .copyAmt).
        let w = textWidth(p.symbol, font) + textWidth(`${p.sign}${p.text}`, font) + fs * 0.6 + 18;
        if (x.originalCurrency && x.originalAmount != null) {
          const o = moneyParts(x.originalAmount, x.originalCurrency);
          w = Math.max(w, textWidth(`⇆ ${o.sign}${o.symbol} ${o.text}`, "500 10.5px") + 18);
        }
        return w;
      }
      case "tags": {
        const tags = x.tags ?? [];
        if (!tags.length) return 0;
        return tags.reduce((t, tag) => t + textWidth(localizeData(tag, language), "400 11px") + (roomy ? 16 : 14), 0) + (tags.length - 1) * 4;
      }
      case "debt":
        return 20;
      case "action": {
        // Düzenle, Benzerini kaydet, Borç, Sil düğmeleri (26px + 2px ara) ve sürükleme tutamacı.
        let buttons = 0;
        if (!ctx.readOnly) {
          const isTransfer = transferIds.has(x.id);
          buttons = 2;
          if (ctx.canCopy && !isTransfer && !x.fxRole) buttons++;
          if (ctx.canDebtMark && x.cashAccountId != null && !isTransfer && !x.fxRole) buttons++;
          if (pendingIds.has(x.id)) buttons++; // onay bekleyen aktarımda ✓
        }
        return buttons * 29 + 26;
      }
    }
  }

  const out = {} as Record<ColumnId, number>;
  for (const id of cols) {
    const [min, max] = LIMITS[id];
    // Başlık sığmalı (büyük harf + harf aralığı olan küçük başlık, ya da kasa sayfasındaki 12px başlık).
    const label = ctx.headerLabel(id);
    const header = roomy
      ? textWidth(label, "600 12px") + 12 + 8
      : textWidth(label.toLocaleUpperCase(language === "en" ? "en-US" : "tr-TR"), "400 11px") * 1.06 + 22 + 8;
    let widest = 0;
    for (const x of rows) widest = Math.max(widest, cell(id, x));
    out[id] = Math.ceil(Math.max(header, Math.min(max, Math.max(min, widest + pad))));
  }
  return out;
}
