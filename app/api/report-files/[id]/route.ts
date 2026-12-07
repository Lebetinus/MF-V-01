import { eq } from "drizzle-orm";
import { getDb } from "../../../../db";
import { reportFiles } from "../../../../db/schema";
import { logActivity } from "../../_lib/activity";
import { requirePermission } from "../../_lib/auth";
import { json, withErrorHandling } from "../../_lib/http";
import { reportKasaFilter } from "../../_lib/reports";

type Ctx = { params: Promise<{ id: string }> };

// Görünmeyen (başka kasaya bağlı) dosya için de 404: varlığı sızdırılmaz.
async function findVisible(request: Request, params: Ctx["params"]) {
  const session = await requirePermission(request, "reportBuilder");
  if ("response" in session) return { response: session.response };
  const id = Number((await params).id);
  if (!Number.isInteger(id) || id <= 0) return { response: json({ error: "Dosya bulunamadı" }, { status: 404 }) };
  const db = getDb();
  const [row] = await db.select().from(reportFiles).where(eq(reportFiles.id, id)).limit(1);
  if (!row || !(await reportKasaFilter(session.user, db))(row.cashAccount)) return { response: json({ error: "Dosya bulunamadı" }, { status: 404 }) };
  return { session, row, db };
}

// Dosyanın kendisi (data URL): önizleme ya da indirme için.
export const GET = withErrorHandling<Ctx>(async (request, { params }) => {
  const found = await findVisible(request, params);
  if ("response" in found) return found.response as Response;
  const { row } = found;
  return json({ reportFile: { id: row.id, title: row.title, fileName: row.fileName, data: row.data } });
});

export const DELETE = withErrorHandling<Ctx>(async (request, { params }) => {
  const found = await findVisible(request, params);
  if ("response" in found) return found.response as Response;
  const { row, session, db } = found;
  const reason = new URL(request.url).searchParams.get("reason")?.trim().slice(0, 500) ?? "";
  await db.delete(reportFiles).where(eq(reportFiles.id, row.id));
  await logActivity(session.user, {
    category: "report",
    action: "delete",
    summary: `Rapor dosyası silindi: ${row.title} (${row.fileName})${reason ? ` — ${reason}` : ""}`,
    kasa: row.cashAccount,
  });
  return json({ ok: true });
});
