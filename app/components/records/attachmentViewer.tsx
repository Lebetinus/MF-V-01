"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { attachmentBlob, attachmentBlobUrl, previewKind, saveAttachment, type PreviewKind } from "../../lib/attachments";
import type { ViewSheet } from "../../lib/excelView";
import { tx } from "../../lib/i18n";
import { notify } from "../../lib/notify";
import type { Language } from "../../lib/types";
import { renderWord, WORD_FRAME_HTML, WORD_FRAME_SANDBOX } from "../../lib/wordView";

// Belgeler (kayıt ve not ekleri) uygulamadan çıkmadan bir pencerede açılır: resim, PDF, Excel ve Word. Gösterilemeyen
// türler (PowerPoint, eski .doc / .xls…) doğrudan indirilir. Güvenlik kuralı için bkz. lib/attachments.
type FileData = { name: string; data: string };
type View = { name: string; file: null } | { name: string; file: FileData; kind: PreviewKind; url: string };

// Pencere bir kartın ya da formun üstünde açılabilir: Esc yalnız en üsttekini kapatsın diye tuş önce burada yakalanır.
function useTopEscape(onClose: () => void) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopImmediatePropagation();
      onClose();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [onClose]);
}

// `openViewer(ad, yükle)` belgeyi indirir ve açar; `viewer` bileşenin çıktısına eklenir.
export function useAttachmentViewer(language: Language): { openViewer: (name: string, load: () => Promise<FileData>) => Promise<void>; viewer: ReactNode } {
  const [view, setView] = useState<View | null>(null);
  // Kapatılan ya da yerine başkası açılan belgenin geç gelen içeriği pencereyi yeniden açmasın.
  const latest = useRef(0);
  const urlRef = useRef("");
  const release = useCallback(() => {
    const url = urlRef.current;
    urlRef.current = "";
    // Yeni sekmede de açılmış olabilir: sekme yüklenene kadar adres yaşar.
    if (url) setTimeout(() => URL.revokeObjectURL(url), 60_000);
  }, []);
  const close = useCallback(() => {
    latest.current++;
    release();
    setView(null);
  }, [release]);
  useEffect(() => release, [release]);

  async function openViewer(name: string, load: () => Promise<FileData>) {
    const turn = ++latest.current;
    release();
    setView({ name, file: null });
    try {
      const file = await load();
      if (turn !== latest.current) return;
      const kind = previewKind(file);
      if (!kind) {
        setView(null);
        saveAttachment(file);
        return;
      }
      const url = kind === "image" || kind === "pdf" ? attachmentBlobUrl(file) : "";
      urlRef.current = url;
      setView({ name: file.name, file, kind, url });
    } catch {
      if (turn !== latest.current) return;
      setView(null);
      notify(tx(language, "Belge açılamadı. Lütfen tekrar deneyin.", "The document could not be opened. Please try again.", "Belge nehat vekirin. Ji kerema xwe dîsa biceribîne."));
    }
  }

  const viewer = !view ? null : createPortal(
    view.file && view.kind === "excel"
      ? <ExcelAttachmentModal language={language} attachment={view.file} onClose={close} />
      : <FileViewModal language={language} view={view} onClose={close} />,
    document.body,
  );
  return { openViewer, viewer };
}

// Telefon tarayıcıları PDF'yi sayfa içinde gösteremez (Android hiç göstermez, iPhone / iPad yalnız ilk sayfayı gösterir).
function canFramePdf(): boolean {
  const ios = /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
  return !ios && navigator.pdfViewerEnabled !== false;
}

// Word belgesi: ayrı, kod çalıştırmayan bir çerçevede çizilir (bkz. lib/wordView).
function WordView({ language, file, onClose }: { language: Language; file: FileData; onClose: () => void }) {
  const frame = useRef<HTMLIFrameElement>(null);
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");
  const fitRef = useRef<(() => void) | null>(null);
  useEffect(() => {
    const observer = new ResizeObserver(() => fitRef.current?.());
    if (frame.current) observer.observe(frame.current);
    return () => observer.disconnect();
  }, []);
  async function draw() {
    const doc = frame.current?.contentDocument;
    if (!doc?.getElementById("page")) return;
    // Odak belgenin içindeyken de Esc pencereyi kapatsın.
    doc.addEventListener("keydown", (e) => { if (e.key === "Escape") onClose(); });
    try {
      fitRef.current = (await renderWord(attachmentBlob(file), doc)).fit;
      setState("ready");
    } catch {
      setState("error");
    }
  }
  return (
    <>
      {state === "loading" && <p className="fileViewMessage" role="status">{tx(language, "Yükleniyor…", "Loading…", "Tê barkirin…")}</p>}
      {state === "error" && <p className="fileViewMessage">{tx(language, "Word belgesi okunamadı; dosya bozuk ya da şifreli olabilir. “İndir” ile bilgisayarınızda açmayı deneyin.", "The Word document could not be read; it may be damaged or password-protected. Try “Download” and open it on your computer.", "Belgeya Wordê nehat xwendin; dibe ku xerabe an bi şîfre be. Bi “Daxe” biceribîne.")}</p>}
      <iframe ref={frame} className="fileViewFrame fileViewWord" style={state === "error" ? { display: "none" } : undefined} title={file.name} sandbox={WORD_FRAME_SANDBOX} srcDoc={WORD_FRAME_HTML} onLoad={() => void draw()} />
    </>
  );
}

function FileViewModal({ language, view, onClose }: { language: Language; view: View; onClose: () => void }) {
  // Resim pencereye sığdırılır; tıklayınca gerçek boyutuna geçer.
  const [fullSize, setFullSize] = useState(false);
  const [broken, setBroken] = useState(false);
  useTopEscape(onClose);
  return (
    <div className="overlay fileViewOverlay" onClick={(e) => { e.stopPropagation(); if (e.target === e.currentTarget) onClose(); }}>
      <div className="modal fileViewModal" role="dialog" aria-modal="true" aria-label={view.name}>
        <div className="modalHead">
          <div>
            <h2 title={view.name}>{view.name}</h2>
            {view.file && view.kind === "word" && <p>{tx(language, "Word belgesinin önizlemesi; sayfa düzeni Word'dekinden biraz farklı olabilir. Asıl dosya için “İndir”.", "Preview of the Word document; the layout may differ slightly from Word. Use “Download” for the file itself.", "Pêşdîtina belgeya Wordê; dibe ku rûpel hinekî cuda xuya bike.")}</p>}
          </div>
          <button type="button" onClick={onClose} aria-label={tx(language, "Kapat", "Close", "Bigire")}>×</button>
        </div>
        {!view.file ? (
          <p className="fileViewMessage" role="status">{tx(language, "Yükleniyor…", "Loading…", "Tê barkirin…")}</p>
        ) : view.kind === "word" ? (
          <WordView language={language} file={view.file} onClose={onClose} />
        ) : view.kind === "pdf" ? (
          canFramePdf() ? (
            // Küçük sayfa listesi kapalı, sayfa genişliğe sığdırılmış açılır (Chrome / Edge).
            <iframe className="fileViewFrame" src={`${view.url}#navpanes=0&view=FitH`} title={view.name} />
          ) : (
            <p className="fileViewMessage">{tx(language, "Bu cihazın tarayıcısı PDF'yi pencere içinde gösteremiyor. “Yeni sekmede aç” ya da “İndir” ile açabilirsiniz.", "This device's browser cannot show PDFs inside a window. Use “Open in new tab” or “Download”.", "Geroka vê cîhazê nikare PDF di pencereyê de nîşan bide. “Di tabeke nû de veke” an “Daxe” bikar bîne.")}</p>
          )
        ) : broken ? (
          <p className="fileViewMessage">{tx(language, "Resim gösterilemedi; dosya bozuk olabilir.", "The image could not be shown; the file may be damaged.", "Wêne nehat nîşandan; dibe ku pel xerabe be.")}</p>
        ) : (
          <div className="fileViewImage">
            <button type="button" className={fullSize ? "full" : ""} onClick={() => setFullSize((v) => !v)} title={fullSize ? tx(language, "Pencereye sığdır", "Fit to the window", "Li pencereyê bi cih bike") : tx(language, "Gerçek boyutta göster", "Show at actual size", "Bi mezinahiya rastîn nîşan bide")}>
              <img src={view.url} alt={view.name} onError={() => setBroken(true)} />
            </button>
          </div>
        )}
        <div className="modalActions">
          {view.file && (
            <>
              {view.url && <a className="light fileViewLink" href={view.url} target="_blank" rel="noopener">↗ {tx(language, "Yeni sekmede aç", "Open in new tab", "Di tabeke nû de veke")}</a>}
              <button type="button" className="light" onClick={() => saveAttachment(view.file)}>⇩ {tx(language, "İndir", "Download", "Daxe")}</button>
            </>
          )}
          <button type="button" className="light" onClick={onClose}>{tx(language, "Kapat", "Close", "Bigire")}</button>
        </div>
      </div>
    </div>
  );
}

// Eklenen Excel belgesinin içeriğini (sayfa sayfa) Excel'e benzer bir tabloda gösterir: birleştirilmiş hücreler tek hücre,
// sütun genişlikleri, kalın yazı, renkler ve hizalama korunur; satır numaraları ve sütun harfleri görünür (bkz.
// app/lib/excelView.ts). "İndir" belgenin kendisini indirir.
export function ExcelAttachmentModal({ language, attachment, onClose }: { language: Language; attachment: { name: string; data: string }; onClose: () => void }) {
  const [sheets, setSheets] = useState<ViewSheet[] | null>(null);
  const [active, setActive] = useState(0);
  const [error, setError] = useState("");
  useTopEscape(onClose);
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const { readWorkbookView } = await import("../../lib/excelView");
        const data = await readWorkbookView(new File([attachmentBlob(attachment)], attachment.name));
        if (!cancelled) setSheets(data);
      } catch {
        if (!cancelled) setError(tx(language, "Excel dosyası okunamadı.", "The Excel file could not be read.", "Pelê Excelê nehat xwendin."));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [attachment, language]);
  const sheet = sheets?.[active];
  return (
    <div className="overlay fileViewOverlay" onClick={(e) => e.stopPropagation()}>
      <div className="modal excelViewModal">
        <div className="modalHead">
          <div>
            <h2>▦ {attachment.name}</h2>
            <p>{tx(language, "Excel belgesinin önizlemesi. Asıl dosya için “İndir”.", "Preview of the Excel file. Use “Download” for the file itself.", "Pêşdîtina pelê Excelê.")}</p>
          </div>
          <button type="button" onClick={onClose} aria-label={tx(language, "Kapat", "Close", "Bigire")}>×</button>
        </div>
        {!sheets && !error && <small>{tx(language, "Yükleniyor…", "Loading…", "Tê barkirin…")}</small>}
        {error && <small className="formWarning">{error}</small>}
        {sheets && sheets.length > 1 && (
          <div className="excelSheetTabs">
            {sheets.map((s, i) => (
              <button key={`${s.name}-${i}`} type="button" className={i === active ? "active" : ""} onClick={() => setActive(i)}>{s.name}</button>
            ))}
          </div>
        )}
        {sheets && !sheet && <small>{tx(language, "Bu belgede görünür sayfa yok.", "This file has no visible sheet.", "Rûpelek xuya tune.")}</small>}
        {sheet && (
          <div className="excelViewScroll">
            {sheet.rows.length === 0 ? (
              <small className="excelEmpty">{tx(language, "Bu sayfa boş.", "This sheet is empty.", "Ev rûpel vala ye.")}</small>
            ) : (
              <table className="excelGrid">
                <colgroup>
                  <col style={{ width: 38 }} />
                  {sheet.cols.map((c) => <col key={c.letter} style={{ width: c.width }} />)}
                </colgroup>
                <thead>
                  <tr>
                    <th className="excelCorner" />
                    {sheet.cols.map((c) => <th key={c.letter}>{c.letter}</th>)}
                  </tr>
                </thead>
                <tbody>
                  {sheet.rows.map((row) => (
                    <tr key={row.n}>
                      <th className="excelRowNo">{row.n}</th>
                      {row.cells.map((cell, ci) => cell === null ? null : (
                        <td
                          key={ci}
                          colSpan={cell.colSpan}
                          rowSpan={cell.rowSpan}
                          title={cell.text.length > 30 ? cell.text : undefined}
                          className={cell.num ? "num" : undefined}
                          style={{
                            fontWeight: cell.bold ? 700 : undefined,
                            fontStyle: cell.italic ? "italic" : undefined,
                            color: cell.color,
                            background: cell.bg,
                            textAlign: cell.align ?? (cell.num ? "right" : undefined),
                          }}
                        >
                          {cell.text}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            {sheet.moreRows > 0 && <small className="excelMore">… {sheet.moreRows} {tx(language, "satır daha (tamamı için dosyayı indirin)", "more rows (download the file for all)", "rêzên din")}</small>}
          </div>
        )}
        <div className="modalActions">
          <button type="button" className="light" onClick={() => saveAttachment(attachment)}>⇩ {tx(language, "İndir", "Download", "Daxe")}</button>
          <button type="button" className="light" onClick={onClose}>{tx(language, "Kapat", "Close", "Bigire")}</button>
        </div>
      </div>
    </div>
  );
}
