import { and, inArray, ne } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "../../../../db";
import { archive, records } from "../../../../db/schema";
import { requireSession } from "../../_lib/auth";
import { canWriteCashAccount } from "../../_lib/cash-access";
import { json, withErrorHandling } from "../../_lib/http";
import { parseBody } from "../../_lib/validate";
import { logActivity } from "../../_lib/activity";
import type { Kind } from "../../_lib/types";
import { normalizeParty, partyKey } from "../../../lib/debts";

// Kişi ya da Rumuz'u toplu değiştirir (Kasa-Gelir-Gider Detayları → Dağıtım → "Kişi adını / Rumuzu değiştir"): `field`
// alanı (person: Kişi, alias: Rumuz, project: Birim Adı) `from` olan (büyük/küçük harf ve boşluk farkı gözetilmez) tüm gelir ve gider
// kayıtlarında o alan `to` olur. Tek kayıt düzenlemesiyle
// aynı kurallar geçerlidir: kullanıcı yalnız izinli olduğu türdeki ve düzenleyebildiği kasalardaki kayıtları değiştirir,
// değişen her kaydın eski hali Arşiv'e "Düzenlendi" olarak düşer. dryRun: değiştirmeden kaç kaydın değişeceğini söyler.
const bodySchema = z.object({
  from: z.string().trim().min(1).max(200),
  to: z.string().trim().min(1).max(200),
  field: z.enum(["person", "alias", "project"]).optional().default("person"),
  dryRun: z.boolean().optional().default(true),
});

export const POST = withErrorHandling(async (request: Request) => {
  const session = await requireSession(request);
  if ("response" in session) return session.response;
  const parsed = await parseBody(request, bodySchema);
  if ("response" in parsed) return parsed.response;
  const from = normalizeParty(parsed.data.from);
  const to = normalizeParty(parsed.data.to);
  if (from === to) return json({ error: "Eski ve yeni ad aynı" }, { status: 400 });

  const field = parsed.data.field;
  const column = records[field];
  const user = session.user;
  const db = getDb();
  const candidates = (await db.select().from(records).where(ne(column, ""))).filter((r) => partyKey(r[field] ?? "") === partyKey(from) && r[field] !== to);

  const writable = new Map<number, boolean>();
  const allowed: typeof candidates = [];
  let skipped = 0;
  for (const r of candidates) {
    let ok = user.isAdmin || user.permissions.includes(r.kind as Kind);
    if (ok && r.cashAccountId !== null) {
      if (!writable.has(r.cashAccountId)) writable.set(r.cashAccountId, await canWriteCashAccount(user, r.cashAccountId, db));
      ok = writable.get(r.cashAccountId)!;
    }
    if (ok) allowed.push(r);
    else skipped++;
  }
  const kasas = [...new Set(allowed.map((r) => r.cashAccount))].sort((a, b) => a.localeCompare(b, "tr"));
  if (parsed.data.dryRun || allowed.length === 0) return json({ count: allowed.length, skipped, kasas, dryRun: true });

  const now = new Date();
  await db.transaction(async (tx) => {
    const ids = allowed.map((r) => r.id);
    await tx.update(records).set({ [field]: to, updatedAt: now }).where(and(inArray(records.id, ids), ne(column, to)));
    await tx.insert(archive).values(allowed.map((old) => ({ action: "Düzenlendi", userName: user.name, oldRecord: old })));
  });
  await logActivity(user, {
    category: "records",
    action: "rename-person",
    summary: `${field === "alias" ? "Rumuz" : field === "project" ? "Birim adı" : "Kişi adı"} toplu değiştirildi: "${from}" → "${to}" (${allowed.length} kayıt${kasas.length ? `; ${kasas.join(", ")}` : ""})`,
    meta: { field, from, to, ids: allowed.map((r) => r.id) },
  });
  return json({ count: allowed.length, skipped, kasas, dryRun: false });
});

