"use client";

import { useRef, useState, type MouseEvent as ReactMouseEvent } from "react";
import { createPortal } from "react-dom";
import { tx } from "../../lib/i18n";
import { loadRecordAttachment } from "../../lib/attachments";
import type { Language, RecordAttachment } from "../../lib/types";
import { useAttachmentViewer } from "./attachmentViewer";

// Belgeler hücresi: üzerine gelince belge özeti tablo kutusunun dışında (portal) görünür; böylece kaydırma alanında kesilmez.
// Belge adını kısaltır, uzantıyı korur: "çok-uzun-belge-adı.pdf" → "çok-uzun-be….pdf"
export function shortDocName(name: string, max = 14): string {
  if (name.length <= max) return name;
  const dot = name.lastIndexOf(".");
  const ext = dot > 0 && name.length - dot <= 6 ? name.slice(dot) : "";
  return `${name.slice(0, Math.max(4, max - ext.length - 1))}…${ext}`;
}

export function DocCell({ language, recordId, docs, tableRows, onOpenDetail }: { language: Language; recordId: number; docs: RecordAttachment[]; tableRows: number; onOpenDetail: () => void }) {
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null);
  const { openViewer, viewer } = useAttachmentViewer(language);
  const hideTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const cancelHide = () => {
    if (hideTimer.current) clearTimeout(hideTimer.current);
    hideTimer.current = null;
  };
  // Fare balona geçebilsin diye kapanma kısa süre geciktirilir.
  const scheduleHide = () => {
    cancelHide();
    hideTimer.current = setTimeout(() => setPos(null), 180);
  };
  const show = (el: HTMLElement) => {
    cancelHide();
    const rect = el.getBoundingClientRect();
    setPos({ x: Math.min(rect.left, window.innerWidth - 340), y: rect.bottom + 2 });
  };
  function openDoc(doc: RecordAttachment, index: number) {
    setPos(null);
    void openViewer(doc.name, () => loadRecordAttachment(recordId, doc, index));
  }
  // Belge çipine tıklayınca belgenin kendisi açılır (tek belge); birden çok belgede açılacak belge listesi gösterilir.
  // Tıklama satıra geçmez (satır tıklaması düzenleme / görünüm açar).
  const clickChip = (e: ReactMouseEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    if (docs.length === 1) openDoc(docs[0], 0);
    else show(e.currentTarget);
  };
  return (
    <>
    <span className="docCell" onMouseEnter={(e) => show(e.currentTarget)} onMouseLeave={scheduleHide}>
      {docs.length > 0 && (
        <button type="button" className="docChip" title={docs.length === 1 ? tx(language, "Belgeyi aç", "Open the document", "Belgeyê veke") : undefined} onFocus={(e) => show(e.currentTarget)} onClick={clickChip}>
          📎 {shortDocName(docs[0].name)}
          {docs.length > 1 && <b className="docMore"> +{docs.length - 1}</b>}
        </button>
      )}
      {tableRows > 0 && (
        <button type="button" className="docChip docChipDetail" onFocus={(e) => show(e.currentTarget)} onClick={(e) => { e.stopPropagation(); onOpenDetail(); }}>
          ▦ {tx(language, "Detay", "Details", "Hûrguliyan")} · {tableRows}
        </button>
      )}
      {pos &&
        createPortal(
          <span className="docTooltip" style={{ position: "fixed", left: pos.x, top: pos.y, display: "block" }} onMouseEnter={cancelHide} onMouseLeave={scheduleHide}>
            <b>{tx(language, "Belgeler", "Documents", "Belge")}</b>
            <ul>
              {docs.map((d, i) => (
                <li key={`${d.name}-${i}`}>
                  <button type="button" className="docItem" title={tx(language, "Açmak için tıklayın", "Click to open", "Ji bo vekirinê bitikîne")} onClick={() => openDoc(d, i)}>
                    📄 {d.name}
                    <small> · {Math.max(1, Math.round((d.size ?? (d.data.length * 3) / 4) / 1024))} KB</small>
                  </button>
                </li>
              ))}
              {tableRows > 0 && (
                <li>
                  <button type="button" className="docItem" onClick={() => { setPos(null); onOpenDetail(); }}>
                    ▦ {tx(language, "Detay tablosu", "Detail table", "Tabloya hûrguliyan")} · {tableRows} {tx(language, "satır", "rows", "rêz")}
                  </button>
                </li>
              )}
            </ul>
          </span>,
          document.body,
        )}
    </span>
    {viewer}
    </>
  );
}
