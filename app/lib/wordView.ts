// Word (.docx) belgesini tarayıcıda, dosyayı hiçbir yere göndermeden çizer (docx-preview).
//
// Belgenin içeriği kullanıcıdan gelir: bağlantıları "javascript:" olabilir, içine HTML gömülebilir. Bu yüzden
// belge, kod çalıştıramayan (sandbox) ayrı bir çerçeveye çizilir; gömülü HTML hiç işlenmez, yalnız web ve e-posta
// bağlantıları bırakılır. Çerçeve aynı zamanda belgenin yazı biçimlerini uygulamanınkinden ayırır.
export const WORD_FRAME_SANDBOX = "allow-same-origin allow-popups allow-popups-to-escape-sandbox";
export const WORD_FRAME_HTML = `<!doctype html><html><head><meta charset="utf-8"><style>
  body { margin: 0; background: #e9edf3; }
  #page .docx-wrapper { background: none; padding: 16px; }
  #page .docx-wrapper > section.docx { margin-bottom: 16px; box-shadow: 0 1px 6px rgba(11, 27, 48, 0.25); }
</style></head><body><div id="styles"></div><div id="page"></div></body></html>`;

export const isSafeWordLink = (href: string) => /^(https?:|mailto:|#)/i.test(href.trim());

// Çizilen belge; `fit` sayfayı çerçevenin genişliğine sığdırır (telefon), büyütmez.
export async function renderWord(file: Blob, doc: Document): Promise<{ fit: () => void }> {
  const { renderAsync } = await import("docx-preview");
  const page = doc.getElementById("page")!;
  await renderAsync(file, page, doc.getElementById("styles")!, { useBase64URL: true, renderAltChunks: false });
  for (const link of page.querySelectorAll("a")) {
    const href = link.getAttribute("href") ?? "";
    if (!isSafeWordLink(href)) link.removeAttribute("href");
    else if (!href.trim().startsWith("#")) {
      link.target = "_blank";
      link.rel = "noopener noreferrer";
    }
  }
  const wrapper = page.querySelector<HTMLElement>(".docx-wrapper");
  const fit = () => {
    if (!wrapper) return;
    wrapper.style.zoom = "1";
    const widest = Math.max(0, ...[...wrapper.querySelectorAll<HTMLElement>("section.docx")].map((s) => s.offsetWidth)) + 32;
    wrapper.style.zoom = String(Math.min(1, doc.documentElement.clientWidth / widest));
  };
  fit();
  return { fit };
}
