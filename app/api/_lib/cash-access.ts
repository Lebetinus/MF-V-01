import { and, eq, inArray, notInArray, or } from "drizzle-orm";
import { getDb, type DbClient } from "../../../db";
import { cashAccountAccess, cashAccounts } from "../../../db/schema";
import type { SessionUser } from "./auth";

// Kasa-level access control (Ayarlar > Kasa Erişimi). Independent of the
// page-level `permissions` gate in auth.ts: a user can have the "cash" page
// permission and still see zero kasas until one is actually shared with
// them, or they create their own (admin/super admin only — see
// canCreateCashAccounts).
//
// Super admins bypass all of this — every function here returns "everything"
// for them without touching cash_account_access at all.

// Admins/super admins can always create a kasa; a plain user can too, but
// only if they actually have the "cash" (Kasalar) page permission — someone
// with no reason to be on that page at all still can't spin up a kasa.
export function canCreateCashAccounts(user: Pick<SessionUser, "isAdmin" | "isSuperAdmin" | "permissions">): boolean {
  return user.isAdmin || user.isSuperAdmin || user.permissions.includes("cash");
}

// The set of cash_accounts.id values this user may see records/reports for.
// Returns null to mean "no filter needed" (super admin — sees everything).
export async function accessibleCashAccountIds(
  user: Pick<SessionUser, "id" | "isSuperAdmin">,
  db: DbClient = getDb(),
): Promise<number[] | null> {
  if (user.isSuperAdmin) return null;
  // Kullanıcı kendi oluşturduğu (sahibi olduğu) kasayı HER ZAMAN görür: paylaşım satırı
  // silinmiş/eksik olsa bile sahiplik tek başına yeterlidir.
  const [granted, owned] = await Promise.all([
    db.select({ id: cashAccountAccess.cashAccountId }).from(cashAccountAccess).where(eq(cashAccountAccess.userId, user.id)),
    db.select({ id: cashAccounts.id }).from(cashAccounts).where(eq(cashAccounts.ownerUserId, user.id)),
  ]);
  return [...new Set([...granted.map((r) => r.id), ...owned.map((r) => r.id)])];
}

export async function canAccessCashAccount(
  user: Pick<SessionUser, "id" | "isSuperAdmin">,
  cashAccountId: number,
  db: DbClient = getDb(),
): Promise<boolean> {
  if (user.isSuperAdmin) return true;
  const owner = await db
    .select({ id: cashAccounts.id })
    .from(cashAccounts)
    .where(and(eq(cashAccounts.id, cashAccountId), eq(cashAccounts.ownerUserId, user.id)))
    .limit(1);
  if (owner.length > 0) return true;
  const rows = await db
    .select({ id: cashAccountAccess.cashAccountId })
    .from(cashAccountAccess)
    .where(and(eq(cashAccountAccess.userId, user.id), eq(cashAccountAccess.cashAccountId, cashAccountId)))
    .limit(1);
  return rows.length > 0;
}

// Whether `user` has full control of a given kasa (rename/delete it, transfer
// money out, lend, exchange currency, share it): only the owner, or a super
// admin. A user the kasa was shared with never passes this, even with
// "kayıt da yapabilir" — see canRecordInCashAccount for plain records.
export async function canWriteCashAccount(
  user: Pick<SessionUser, "id" | "isSuperAdmin">,
  cashAccountId: number,
  db: DbClient = getDb(),
): Promise<boolean> {
  if (user.isSuperAdmin) return true;
  const rows = await db
    .select({ ownerUserId: cashAccounts.ownerUserId })
    .from(cashAccounts)
    .where(eq(cashAccounts.id, cashAccountId))
    .limit(1);
  return rows[0]?.ownerUserId === user.id;
}

// Paylaşımda "Kayıt da yapabilir" açılmış mı (sahiplik ve süper admin bu soruya dahil değildir).
export async function hasRecordGrant(userId: number, cashAccountId: number, db: DbClient = getDb()): Promise<boolean> {
  const rows = await db
    .select({ canWrite: cashAccountAccess.canWrite })
    .from(cashAccountAccess)
    .where(and(eq(cashAccountAccess.userId, userId), eq(cashAccountAccess.cashAccountId, cashAccountId)))
    .limit(1);
  return rows[0]?.canWrite === true;
}

// Kasaya gelir/gider kaydı ekleme, düzenleme ve silme: kasanın sahibi, süper admin ya da paylaşımda "Kayıt da
// yapabilir" açılan kullanıcı. Aktarım, borç ve döviz bozdurma başka kayıtları / kasaları da değiştirdiği için
// yalnız canWriteCashAccount'a (sahip) açıktır. Sayfa yetkisi (Gelir / Gider) ayrıca aranır.
export async function canRecordInCashAccount(
  user: Pick<SessionUser, "id" | "isSuperAdmin">,
  cashAccountId: number,
  db: DbClient = getDb(),
): Promise<boolean> {
  return (await canWriteCashAccount(user, cashAccountId, db)) || (await hasRecordGrant(user.id, cashAccountId, db));
}

// Whether `user` may manage sharing (grant/revoke view access, or toggle
// dashboard-share) for a given kasa: only its owner, or a super admin. A user
// a kasa was shared with can see it but cannot share it on to anyone else.
export async function canManageCashAccountAccess(
  user: Pick<SessionUser, "id" | "isSuperAdmin">,
  cashAccountId: number,
  db: DbClient = getDb(),
): Promise<boolean> {
  return canWriteCashAccount(user, cashAccountId, db);
}

// Ensures the given user can see their own newly-created kasa immediately
// (owner is implicitly granted, matching "kendi kasasını oluşturabilir").
// `canWrite` verilmezse var olan paylaşımın kayıt yetkisi değişmez (yeni paylaşım yalnız görüntüleme olur).
export async function grantCashAccountAccess(cashAccountId: number, userId: number, db: DbClient = getDb(), canWrite?: boolean): Promise<void> {
  const insert = db.insert(cashAccountAccess).values({ cashAccountId, userId, canWrite: canWrite ?? false });
  if (canWrite === undefined) await insert.onConflictDoNothing();
  else await insert.onConflictDoUpdate({ target: [cashAccountAccess.cashAccountId, cashAccountAccess.userId], set: { canWrite } });
}

// Bir kullanıcının görebildiği kasaları topluca belirler (`scope` verilirse yalnız o kasalar içinde). Kalan
// paylaşımların kayıt yetkisi korunur; `writable` verilirse yetki ona göre yeniden yazılır.
export async function replaceCashAccountAccess(
  userId: number,
  visible: number[],
  db: DbClient,
  { scope, writable }: { scope?: number[]; writable?: number[] } = {},
): Promise<void> {
  await db.delete(cashAccountAccess).where(
    and(
      eq(cashAccountAccess.userId, userId),
      scope ? inArray(cashAccountAccess.cashAccountId, scope) : undefined,
      visible.length ? notInArray(cashAccountAccess.cashAccountId, visible) : undefined,
    ),
  );
  if (!visible.length) return;
  await db.insert(cashAccountAccess).values(visible.map((cashAccountId) => ({ cashAccountId, userId }))).onConflictDoNothing();
  if (!writable) return;
  const allowed = new Set(writable);
  for (const canWrite of [true, false]) {
    const ids = visible.filter((id) => allowed.has(id) === canWrite);
    if (ids.length) await db.update(cashAccountAccess).set({ canWrite }).where(and(eq(cashAccountAccess.userId, userId), inArray(cashAccountAccess.cashAccountId, ids)));
  }
}

export async function revokeCashAccountAccess(cashAccountId: number, userId: number, db: DbClient = getDb()): Promise<void> {
  await db
    .delete(cashAccountAccess)
    .where(and(eq(cashAccountAccess.cashAccountId, cashAccountId), eq(cashAccountAccess.userId, userId)));
}

// Owner-controlled opt-in for Ayarlar > Görüntüle (see cashAccounts.dashboardShareEnabled).
export async function setDashboardShareEnabled(cashAccountId: number, enabled: boolean, db: DbClient = getDb()): Promise<void> {
  await db.update(cashAccounts).set({ dashboardShareEnabled: enabled, updatedAt: new Date() }).where(eq(cashAccounts.id, cashAccountId));
}

// Same as accessibleCashAccountIds but resolved to kasa *names* — used to
// scope tables that only carry the old free-text kasa name (archive's
// jsonb oldRecord snapshot, prepared_reports.cashAccount) rather than a
// cashAccountId column. Returns null for "no filter" (super admin).
export async function accessibleCashAccountNames(
  user: Pick<SessionUser, "id" | "isSuperAdmin">,
  db: DbClient = getDb(),
): Promise<string[] | null> {
  if (user.isSuperAdmin) return null;
  const rows = await db
    .select({ name: cashAccounts.name })
    .from(cashAccounts)
    .leftJoin(cashAccountAccess, and(eq(cashAccountAccess.cashAccountId, cashAccounts.id), eq(cashAccountAccess.userId, user.id)))
    .where(or(eq(cashAccounts.ownerUserId, user.id), eq(cashAccountAccess.userId, user.id)));
  return [...new Set(rows.map((r) => r.name))];
}
