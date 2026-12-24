import type { CashAccountSummary, CashTransfer, RecordItem } from "./types";

// Oturumdaki kullanıcının kayıtlar üzerindeki hakları (sunucudaki kuralın ekrandaki karşılığı; asıl denetim sunucuda,
// bkz. app/api/_lib/cash-access.ts). Kasanın sahibi ve süper admin her kaydı, "Kayıt da yapabilir" paylaşımı olan
// kullanıcı yalnız sıradan gelir/gider kayıtlarını değiştirebilir: aktarım, borç ve döviz bozdurma kayıtları başka
// kayıtlara bağlıdır.
export type RecordRights = { edit: (x: RecordItem) => boolean; record: (x: RecordItem) => boolean; manage: (x: RecordItem) => boolean };

export function recordRights(cashAccounts: CashAccountSummary[], cashTransfers: CashTransfer[]): RecordRights {
  const byId = new Map(cashAccounts.map((a) => [a.id, a]));
  const transferLegs = new Set(cashTransfers.flatMap((t) => [t.fromRecordId, t.toRecordId]));
  const manage = (x: RecordItem) => x.cashAccountId == null || Boolean(byId.get(x.cashAccountId)?.canManage);
  const record = (x: RecordItem) => x.cashAccountId == null || Boolean(byId.get(x.cashAccountId)?.canRecord);
  const linked = (x: RecordItem) => Boolean(x.debtRole || x.fxRole) || transferLegs.has(x.id);
  return { manage, record, edit: (x) => (linked(x) ? manage(x) : record(x)) };
}
