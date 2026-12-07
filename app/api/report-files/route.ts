import { desc } from "drizzle-orm";
import { getDb } from "../../../db";
import { reportFiles } from "../../../db/schema";
import { logActivity } from "../_lib/activity";
import { requirePermission } from "../_lib/auth";
import { json, withErrorHandling } from "../_lib/http";
import { reportKasaFilter } from "../_lib/reports";
import { parseBody, reportFileInputSchema } from "../_lib/validate";

// Rapor > Rapor Yükle: Excel raporları içeriği okunmadan dosya olarak saklanır. Liste dosyanın kendisini
// (data) taşımaz; açmak / indirmek için GET /api/report-files/:id. Kasaya bağlı dosyayı yalnız o kasayı
// görebilen görür (hazır raporlarla aynı kural, bkz. reportKasaFilter).
const listColumns = {
  id: reportFiles.id,
  createdAt: reportFiles.createdAt,
  title: reportFiles.title,
  fileName: reportFiles.fileName,
  size: reportFiles.size,
  note: reportFiles.note,
  cashAccount: reportFiles.cashAccount,
  uploadedBy: reportFiles.uploadedBy,
};

export const GET = withErrorHandling(async (request: Request) => {
  const session = await requirePermission(request, "reportBuilder");
  if ("response" in session) return session.response;
  const db = getDb();
  const [rows, visible] = await Promise.all([
    db.select(listColumns).from(reportFiles).orderBy(desc(reportFiles.createdAt), desc(reportFiles.id)),
    reportKasaFilter(session.user, db),
  ]);
  return json({ reportFiles: rows.filter((row) => visible(row.cashAccount)) });
});

function base64Bytes(dataUrl: string): number {
  const body = dataUrl.slice(dataUrl.indexOf(",") + 1);
  const padding = body.endsWith("==") ? 2 : body.endsWith("=") ? 1 : 0;
  return Math.max(0, Math.floor((body.length * 3) / 4) - padding);
}

export const POST = withErrorHandling(async (request: Request) => {
  const session = await requirePermission(request, "reportBuilder");
  if ("response" in session) return session.response;
  const parsed = await parseBody(request, reportFileInputSchema);
  if ("response" in parsed) return parsed.response;
  const payload = parsed.data;
  const db = getDb();
  if (!(await reportKasaFilter(session.user, db))(payload.cashAccount)) {
    return json({ error: "Bu kasaya rapor yükleme yetkiniz yok" }, { status: 403 });
  }
  const [row] = await db
    .insert(reportFiles)
    .values({
      title: payload.title,
      fileName: payload.fileName,
      size: base64Bytes(payload.data),
      data: payload.data,
      note: payload.note,
      cashAccount: payload.cashAccount,
      uploadedById: session.user.id,
      uploadedBy: session.user.name,
    })
    .returning(listColumns);
  await logActivity(session.user, { category: "report", action: "upload", summary: `Rapor dosyası yüklendi: ${row.title} (${row.fileName})`, kasa: row.cashAccount });
  return json({ reportFile: row }, { status: 201 });
});
