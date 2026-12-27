import assert from "node:assert/strict";
import test from "node:test";
import { attachmentBlobUrl, canPreviewName, previewKind } from "../app/lib/attachments.ts";
import { decodeCsv, parseCsv, readWorkbookView } from "../app/lib/excelView.ts";
import { isSafeWordLink, WORD_FRAME_SANDBOX } from "../app/lib/wordView.ts";

const file = (name, mime, body = "x") => ({ name, data: `data:${mime};base64,${Buffer.from(body).toString("base64")}` });
const blobType = async (attachment) => (await (await fetch(attachmentBlobUrl(attachment))).blob()).type;

test("attachments: images, PDF, Excel and Word open in the in-app window, the rest downloads", () => {
  assert.equal(previewKind(file("fatura.pdf", "application/pdf")), "pdf");
  assert.equal(previewKind(file("fis.JPG", "image/jpeg")), "image");
  assert.equal(previewKind(file("rapor.xlsx", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")), "excel");
  assert.equal(previewKind(file("liste.csv", "text/csv")), "excel");
  assert.equal(previewKind(file("Sozlesme.DOCX", "application/octet-stream")), "word");
  for (const name of ["eski.doc", "sunum.pptx", "eski.xls", "uzantisiz"]) {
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

test("csv: separator, quotes and Turkish encoding are read as Excel does", async () => {
  assert.deepEqual(parseCsv('Ad;Tutar\r\n"Kira; Aralık";"1.250,50"\r\n'), [["Ad", "Tutar"], ["Kira; Aralık", "1.250,50"]]);
  assert.deepEqual(parseCsv('a,b\n"iki\nsatır","""x"""'), [["a", "b"], ["iki\nsatır", '"x"']]);
  assert.deepEqual(parseCsv("sep=,\na;1,b"), [["a;1", "b"]]);
  assert.deepEqual(parseCsv("tek sütun\nx"), [["tek sütun"], ["x"]]);
  assert.equal(decodeCsv(new Uint8Array([0xdd, 0xfe, 0xf0]).buffer), "İşğ", "Windows-1254");
  assert.equal(decodeCsv(new TextEncoder().encode("\ufeffİş").buffer), "İş", "UTF-8, BOM dropped");
  const [sheet] = await readWorkbookView(new File(["Ad;Tutar\nKira;500\nSu;20"], "liste.csv"), 2);
  assert.deepEqual(sheet.rows.map((r) => r.cells.map((c) => [c.text, c.num])), [[["Ad", false], ["Tutar", false]], [["Kira", false], ["500", true]]]);
  assert.equal(sheet.moreRows, 1);
});

test("word: the document cannot run code in the app", () => {
  assert.doesNotMatch(WORD_FRAME_SANDBOX, /allow-scripts/);
  for (const href of ["https://ornek.com", "mailto:a@b.c", "#bolum"]) assert.equal(isSafeWordLink(href), true, href);
  for (const href of ["javascript:alert(1)", " JavaScript:alert(1)", "data:text/html,x", "file:///c:/x", "/api/users", ""]) assert.equal(isSafeWordLink(href), false, href);
});
