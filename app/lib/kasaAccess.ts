import type { CashAccountSummary, RecordItem } from "./types";

// Oturumdaki kullanıcı bu kaydı değiştirebilir mi: kaydın kasasında tam yetkisi varsa evet (sunucudaki kuralın ekrandaki
// karşılığı; asıl denetim sunucuda, bkz. app/api/_lib/cash-access.ts canWriteCashAccount).
export type CanEditRecord = (x: RecordItem) => boolean;

export function recordEditCheck(cashAccounts: CashAccountSummary[]): CanEditRecord {
  const byId = new Map(cashAccounts.map((a) => [a.id, a]));
  return (x) => x.cashAccountId == null || Boolean(byId.get(x.cashAccountId)?.canManage);
}
