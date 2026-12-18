"use client";

import { useEffect } from "react";
import { tx, localizeData } from "../../lib/i18n";
import { date } from "../../lib/finance";
import { fxRateLabel } from "../../lib/fx";
import { openRecordAttachment } from "../../lib/attachments";
import { notify } from "../../lib/notify";
import type { Language, RecordAttachment, RecordItem } from "../../lib/types";
import { Money } from "../Money";

// Gelir/Gider görünüm kartı: kaydın içeriği düzenleme açılmadan sağ üstte küçük bir kartta okunur.
export function RecordViewPanel({ language, record: x, canEdit, inline, onClose, onEdit, onMessages, onOpenTable }: { inline?: boolean; language: Language; record: RecordItem; canEdit: boolean; onClose: () => void; onEdit: () => void; onMessages: () => void; onOpenTable: () => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  // Liste ekin içeriğini taşımaz: tıklanınca indirilir, sonra dosya olarak kaydedilir.
  async function downloadDoc(doc: RecordAttachment, index: number) {
    try {
      await openRecordAttachment(x.id, doc, index, { forceDownload: true });
    } catch {
      notify(tx(language, "Belge açılamadı. Lütfen tekrar deneyin.", "The document could not be opened. Please try again.", "Belge nehat vekirin. Ji kerema xwe dîsa biceribîne."));
    }
  }
  const kindLabel = x.kind === "income" ? tx(language, "Gelir", "Income", "Dahat") : tx(language, "Gider", "Expense", "Mesref");
  const tableRows = (x.detailTable?.length ?? 0) > 1 ? x.detailTable!.length - 1 : 0;
  const rows: [string, string][] = [
    [tx(language, "Kasa", "Cash account", "Qase"), x.cashAccount],
    [tx(language, "Kişi", "Person", "Kes"), x.person],
    [tx(language, "Rumuz", "Alias", "Leqeb"), x.alias ?? ""],
    [tx(language, "Birim", "Unit", "Yekîne"), x.project],
    [tx(language, "Etiketler", "Tags", "Etîket"), (x.tags ?? []).join(", ")],
  ].filter(([, v]) => v && v.trim()) as [string, string][];
  return (
    <aside className={inline ? "noteDrawer recordView recordViewInline" : "noteDrawer recordView"} role="dialog" aria-label={x.source}>
      <header>
        <div>
          <span className={`noteDrawerStatus recordViewKind ${x.kind}`}>{kindLabel}{x.debtRole ? ` · ${tx(language, "Borç", "Debt", "Deyn")}` : ""}</span>
          <h2>{localizeData(x.source, language)}</h2>
          <small>{date(x.date, language)}</small>
        </div>
        <button type="button" onClick={onClose} aria-label={tx(language, "Kapat", "Close", "Bigire")}>×</button>
      </header>
      <div className="noteDrawerBody">
        <div className={`recordViewAmount ${x.kind === "expense" ? "negative" : "positive"}`}><Money v={x.amount} c={x.currency} sign={x.kind === "expense" ? "−" : ""} /></div>
        {rows.map(([label, value]) => (
          <p key={label} className="noteDrawerRow"><b>{label}</b><span>{localizeData(value, language)}</span></p>
        ))}
        {x.originalCurrency && x.originalAmount != null && (
          <p className="noteDrawerRow"><b>{tx(language, "Çevrilen tutar", "Converted from", "Ji meblağê hat guhertin")}</b><span><Money v={x.originalAmount} c={x.originalCurrency} />{x.fxRate != null ? ` · ${fxRateLabel(x.originalCurrency, x.currency, x.fxRate)}` : ""}</span></p>
        )}
        {x.link && /^https?:\/\//i.test(x.link) && (
          <p className="noteDrawerRow"><b>{tx(language, "Link", "Link", "Lînk")}</b><span><a className="recordLink" href={x.link} target="_blank" rel="noopener noreferrer">🔗 {x.link.replace(/^https?:\/\//i, "").replace(/\/$/, "")}</a></span></p>
        )}
        {x.detail && <div className="noteDrawerSection"><b>{tx(language, "Detay", "Detail", "Hûragahî")}</b><div className="noteDrawerContent">{x.detail}</div></div>}
        {x.note && <div className="noteDrawerSection"><b>{tx(language, "Not", "Note", "Nîşe")}</b><div className="noteDrawerContent">{x.note}</div></div>}
        {((x.attachments?.length ?? 0) > 0 || tableRows > 0) && (
          <div className="noteDrawerSection">
            <b>{tx(language, "Belgeler", "Documents", "Belge")}</b>
            <div className="noteAttachments">
              {(x.attachments ?? []).map((doc, i) => (
                <button type="button" key={`${doc.name}-${i}`} className="noteAttachmentChip" onClick={() => void downloadDoc(doc, i)} title={doc.name}>{doc.role === "detail" ? "▦" : "📎"} <span>{doc.role === "detail" ? `${tx(language, "Gider detayı", "Expense details", "Hûrguliyên mesrefê")}: ` : ""}{doc.name}</span></button>
              ))}
              {tableRows > 0 && (
                <button type="button" className="noteAttachmentChip" onClick={onOpenTable}>▦ <span>{tx(language, "Gider detayı", "Expense details", "Hûrguliyên mesrefê")} ({tableRows})</span></button>
              )}
            </div>
          </div>
        )}
      </div>
      <footer>
        <button type="button" className="light" onClick={onMessages}>💬 {tx(language, "Mesajlar", "Messages", "Peyam")}</button>
        {canEdit && <button type="button" className="primary" onClick={onEdit}>✎ {tx(language, "Düzenle", "Edit", "Biguherîne")}</button>}
      </footer>
    </aside>
  );
}
