import assert from "node:assert/strict";
import test from "node:test";
import { attachmentBlobUrl, canPreviewName, previewKind } from "../app/lib/attachments.ts";

const file = (name, mime, body = "x") => ({ name, data: `data:${mime};base64,${Buffer.from(body).toString("base64")}` });
const blobType = async (attachment) => (await (await fetch(attachmentBlobUrl(attachment))).blob()).type;

test("attachments: images, PDF and Excel open in the in-app window, the rest downloads", () => {
  assert.equal(previewKind(file("fatura.pdf", "application/pdf")), "pdf");
  assert.equal(previewKind(file("fis.JPG", "image/jpeg")), "image");
  assert.equal(previewKind(file("rapor.xlsx", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")), "excel");
  for (const name of ["sozlesme.docx", "eski.doc", "sunum.pptx", "eski.xls", "liste.csv", "uzantisiz"]) {
    assert.equal(previewKind(file(name, "application/octet-stream")), null, name);
    assert.equal(canPreviewName(name), false, name);
  }
  assert.equal(canPreviewName("Fatura.PDF"), true);
});

test("attachments: a file whose type was not reported is recognised by its extension", async () => {
  assert.equal(previewKind(file("fatura.pdf", "application/octet-stream")), "pdf");
  assert.equal(await blobType(file("fis.png", "application/octet-stream")), "image/png");
});

test("attachments: active content never becomes a page, whatever it is called", async () => {
  for (const mime of ["text/html", "image/svg+xml", "application/xhtml+xml"]) {
    assert.equal(previewKind(file("sayfa.html", mime, "<script>1</script>")), null, mime);
    assert.equal(await blobType(file("sayfa.html", mime, "<script>1</script>")), "application/octet-stream", mime);
    assert.equal(await blobType(file("resim.png", mime, "<script>1</script>")), "image/png", mime);
  }
});
