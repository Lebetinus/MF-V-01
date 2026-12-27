// Kayıt/not eklerini tarayıcıda güvenle açmak için ortak yardımcılar.
//
// Ekler kullanıcıdan gelen data: URL'lerdir ve içindeki MIME türü de
// kullanıcının beyanıdır. Uygulamanın kendi origin'inde açılan bir blob,
// SVG/HTML gibi "aktif" bir türse içindeki script uygulamanın oturumuyla
// çalışır (stored XSS). Bu yüzden yalnız pasif türler (PDF ve raster
// resimler) gösterilir; geri kalan her şey türü
// application/octet-stream'e zorlanarak indirilir.

const INLINE_SAFE_MIME = /^(application\/pdf|image\/(png|jpeg|gif|webp|bmp))$/i;

export function attachmentMime(data: string): string {
  const match = /^data:([^;,]*)/i.exec(data);
  return (match?.[1] || "application/octet-stream").trim().toLowerCase();
}

// Bazı bilgisayarlar dosyanın türünü bildirmez; o zaman tür uzantıdan bulunur. Yalnız pasif türler listededir.
const MIME_BY_EXTENSION: Record<string, string> = {
  pdf: "application/pdf",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  bmp: "image/bmp",
};
const extensionOf = (name: string) => /\.([^.]+)$/.exec(name)?.[1].toLowerCase() ?? "";

function passiveMime(attachment: { name: string; data: string }): string | null {
  const mime = attachmentMime(attachment.data);
  return INLINE_SAFE_MIME.test(mime) ? mime : MIME_BY_EXTENSION[extensionOf(attachment.name)] ?? null;
}

export type PreviewKind = "excel" | "word" | "image" | "pdf";
// Eski .xls ve .doc biçimleri tarayıcıda okunamaz; indirilir.
export const isExcelPreview = (name: string) => /\.(xlsx|xlsm|csv)$/i.test(name);
const isWordPreview = (name: string) => /\.docx$/i.test(name);
const kindOfMime = (mime: string | null | undefined): PreviewKind | null => (!mime ? null : mime === "application/pdf" ? "pdf" : "image");

// Uygulama içindeki pencerede nasıl gösterilir; null = gösterilemez, indirilir.
export function previewKind(attachment: { name: string; data: string }): PreviewKind | null {
  if (isExcelPreview(attachment.name)) return "excel";
  if (isWordPreview(attachment.name)) return "word";
  return kindOfMime(passiveMime(attachment));
}

// İçerik henüz indirilmemişken yalnız adına bakarak ("Aç" düğmesi için).
export function canPreviewName(name: string): boolean {
  return isExcelPreview(name) || isWordPreview(name) || extensionOf(name) in MIME_BY_EXTENSION;
}

function dataUrlBytes(data: string): Uint8Array {
  const comma = data.indexOf(",");
  const header = comma >= 0 ? data.slice(0, comma) : "";
  const body = comma >= 0 ? data.slice(comma + 1) : data;
  if (/;base64/i.test(header)) {
    const binary = atob(body);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return bytes;
  }
  return new TextEncoder().encode(decodeURIComponent(body));
}

// Ekin içeriği. Gösterilemeyen türlerde blob türü application/octet-stream olur, böylece tarayıcı onu asla sayfa
// olarak yorumlamaz. (data: adresi fetch ile okunmaz: canlıdaki güvenlik kuralı, connect-src 'self', bunu engeller.)
export function attachmentBlob(attachment: { name: string; data: string }): Blob {
  return new Blob([dataUrlBytes(attachment.data) as BlobPart], { type: passiveMime(attachment) ?? "application/octet-stream" });
}

export function attachmentBlobUrl(attachment: { name: string; data: string }): string {
  return URL.createObjectURL(attachmentBlob(attachment));
}

// Eki dosya olarak indirir.
export function saveAttachment(attachment: { name: string; data: string }): void {
  const url = attachmentBlobUrl(attachment);
  const link = document.createElement("a");
  link.href = url;
  link.download = attachment.name || "dosya";
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

// Kayıt listeleri ekin içeriğini taşımaz (`data` boş, `ref` = kayıttaki sırası): içerik gerektiğinde tek
// istekle indirilir. Formda yeni eklenmiş ya da zaten indirilmiş ek olduğu gibi döner.
export async function loadRecordAttachment(
  recordId: number | undefined,
  attachment: { name: string; data: string; ref?: number },
  index: number,
): Promise<{ name: string; data: string }> {
  if (attachment.data) return attachment;
  if (recordId === undefined) throw new Error("Belge içeriği bulunamadı");
  const response = await fetch(`/api/records/${recordId}/attachments/${attachment.ref ?? index}`);
  if (!response.ok) throw new Error(`Belge indirilemedi (${response.status})`);
  const body = (await response.json()) as { attachment?: { name: string; data: string } };
  if (!body.attachment?.data) throw new Error("Belge içeriği bulunamadı");
  return body.attachment;
}

// Not listesi yalnız belge adlarını taşır; içerik tıklanınca indirilir.
export async function loadNoteAttachment(noteId: number, index: number): Promise<{ name: string; data: string }> {
  const response = await fetch(`/api/notes/${noteId}/attachments/${index}`);
  if (!response.ok) throw new Error(`Belge indirilemedi (${response.status})`);
  const body = (await response.json()) as { attachment?: { name: string; data: string } };
  if (!body.attachment?.data) throw new Error("Belge içeriği bulunamadı");
  return body.attachment;
}
