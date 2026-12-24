// Kayıt türü: kasadaki her kayıt ya gelir ya giderdir (eski "kasa kaydı"
// türü 0050 göçüyle kaldırıldı; kasa kendi başına açılır).
export type Kind = "income" | "expense";
// Kasa Kontrol Merkezi / Gelir / Gider kayıt sayfalarının kimliği ("cash" =
// Kasa Kontrol Merkezi sayfası, bir kayıt türü değil).
export type RecordsView = "cash" | Kind;
// Arşivdeki anlık görüntülerin türü: 0050 öncesinden kalan eski "kasa kaydı"
// görüntüleri (kind "cash") geçmiş olarak okunmaya devam eder.
export type ArchivedKind = Kind | "cash";
export type Page =
  | "dashboard"
  | RecordsView
  | "reportBuilder"
  | "notes"
  | "debts"
  | "analysis"
  | "areaDetails"
  | "movements"
  | "comments"
  | "archive"
  | "activity"
  | "users"
  | "settings"
  | "guide";
// Liste yanıtlarında (bootstrap, /api/records, arşiv) ekin içeriği gönderilmez: `data` boş gelir, `size` bayt
// boyutunu, `ref` kayıttaki sırasını verir; içerik açılınca GET /api/records/:id/attachments/:ref ile indirilir.
// Düzenlemede değişmeyen ek `{ name, ref }` olarak geri gönderilir, sunucu içeriği kayıttaki ekten alır.
// role "detail": eskiden ayrı "Gider Detayları" alanından eklenmiş dosya; artık öteki belgelerle aynı gösterilir.
export type RecordAttachment = { name: string; data: string; size?: number; ref?: number; role?: "detail" };
export type RecordItem = {
  id: number;
  kind: Kind;
  date: string;
  source: string;
  detail: string;
  note: string;
  person: string;
  amount: number;
  currency: string;
  project: string;
  // Rumuz: kişinin kısa takma adı (Dağıtım tablosu rumuza göre de kurulur); eski kayıtlarda boş.
  alias?: string;
  tags: string[];
  // Kayda iliştirilen dış bağlantı (http/https); yoksa boş.
  link?: string;
  cashAccount: string;
  // Excel aktarımıyla gelen kayıtların aktarım numarası (kasa kutusunda toplanır, başlık kutusu oluşturmaz).
  importBatch?: string | null;
  // Kayda eklenen Excel/Office/PDF dosyaları (birden fazla olabilir) —
  // avatar/logo ile aynı desen, her biri base64 data URL. Boş dizi = dosya
  // eklenmemiş.
  attachments?: RecordAttachment[];
  // Gider detay tablosu — Excel/Sheets'ten yapıştırılan satırlar (ilk satır
  // başlık). Boş dizi = detay eklenmemiş.
  detailTable?: string[][];
  // Detay tablosunun sütun genişlikleri / satır yükseklikleri (px).
  detailTableLayout?: { cols: number[]; rows: number[]; colAlign?: ("left" | "center" | "right")[];
    cellAlign?: Record<string, { h?: "left" | "center" | "right"; v?: "top" | "middle" | "bottom" }>;
  };
  // The kasa this record is actually linked to (FK) — null for legacy/orphan
  // rows. Used client-side to scope a record to a "workspace" (own vs a
  // shared user's) by matching against CashAccountSummary.id; cashAccount
  // above is only the display-text name.
  cashAccountId?: number | null;
  // Borç (kasalar arası; bkz. app/lib/debts.ts): lent (borç verenin gideri) | borrowed (borç alanın geliri) |
  // repay (borçlunun geri ödeme gideri) | collected (alacaklının tahsilat geliri); boş = borç değil. Dördü de kasa
  // bakiyesine ve gelir/gider istatistiklerine girer. debtCashAccountId = karşı kasa,
  // debtLinkId = aynı işlemin karşı kasadaki kaydı.
  debtRole?: string;
  debtCashAccountId?: number | null;
  debtLinkId?: number | null;
  // Sistem dışı kasaya / projeye borç (debtCashAccountId boş): borç alan kasanın / projenin adı.
  debtParty?: string;
  // Döviz (bkz. app/api/_lib/fx.ts): fxRole "out" / "in" = kasa içi döviz bozdurmanın kaydı (fxLinkId öteki kayıt);
  // originalAmount / originalCurrency / fxRate = kayıt başka birimden çevrildiyse ilk tutar, birimi ve kur (bilgi).
  fxRole?: string;
  fxLinkId?: number | null;
  originalAmount?: number | null;
  originalCurrency?: string;
  fxRate?: number | null;
  // Sent back with edits so the server can detect a concurrent change
  // (see saveRecord's 409 handling) — meaningless on a not-yet-saved record.
  updatedAt?: string;
};
export type ArchiveItem = {
  id: number;
  action: "Düzenlendi" | "Silindi";
  at: string;
  user: string;
  old: Omit<RecordItem, "kind"> & { kind: ArchivedKind };
  reason?: string;
};
// Not sütununun anahtarı (note_columns.key) — Ayarlar > Not Görevleri'nde düzenlenebilir; varsayılanlar: important / urgent / pending / completed.
export type NoteStatus = string;
export type NoteColumn = { id: number; key: string; label: string; color: string };
export type NoteComment = { id: number; noteId: number; userId: number | null; userName: string; text: string; createdAt: string };
export type NoteRelation = "none" | "cash" | "income" | "expense" | "reports" | "archive" | "other";
// Excel tarzı tablo notunun hücreleri (bkz. components/NoteSheet). data: ham girişler, "=" ile başlayanlar formül.
export type NoteSheet = { rows: number; cols: number; data: string[][]; colWidths?: number[] };

export type FinanceNote = {
  id: number;
  title: string;
  content: string;
  // "text" düz not, "sheet" tablo notu (eski notlarda alan yoksa düz not sayılır).
  format?: "text" | "sheet";
  sheet?: NoteSheet | null;
  status: NoteStatus;
  relation: NoteRelation;
  relationDetail: string;
  // Bu notla ilgilenmesi gereken kullanıcılar (birden fazla olabilir) —
  // atanmamışsa boş dizi.
  assignedUserIds: number[];
  assignedUserNames?: string[];
  // Sistem kullanıcısı olmayan, serbest girilen ilgili kişiler (Notlar kişi süzgeci).
  people?: string[];
  // Nota iliştirilen dış bağlantı (http/https); yoksa boş.
  link?: string;
  // Ekli belgelerin adları (içerik tıklanınca /api/notes/:id/attachments/:index ile gelir) ve mesaj sayısı.
  attachmentNames?: string[];
  commentCount?: number;
  isArchived: boolean;
  archivedAt: string | null;
  // Oturum açan kullanıcı için bu not okunmamış mı — sunucu hesaplar,
  // bootstrap/notes listesiyle birlikte gelir (bkz. "Mali Özel Notlar"
  // rozeti).
  isUnread?: boolean;
  createdAt: string;
  updatedAt: string;
};
// Yorumlar > "Arşivle" ile bir kaydın tüm yorum dizisi tek seferde
// arşivlenir — Arşiv > Yorumlar Arşivi bölümünde özet olarak listelenir.
export type ArchivedCommentThread = {
  recordId: number;
  recordSource: string;
  recordKind: Kind;
  commentCount: number;
  lastText: string;
  lastUserName: string;
  lastCreatedAt: string;
  archivedByName: string;
  archivedAt: string;
};
export type Language = "tr" | "en" | "ku";
export type Profile = {
  name: string;
  username: string;
  role: string;
  avatar: string;
  isAdmin: boolean;
  isSuperAdmin: boolean;
  permissions: Page[];
  // Ayarlar > Görüntüle (super admin only) — other users' ids whose kasas
  // are merged into this super admin's own Ana Sayfa totals.
  dashboardIncludedUserIds: number[];
};
export type UserAccount = {
  id: number;
  name: string;
  username: string;
  roleLabel: string;
  isAdmin: boolean;
  isSuperAdmin: boolean;
  permissions: Page[];
  locked: boolean;
  lockedAt: string | null;
  lockReason: string;
};
export type BlockedIp = { ip: string; reason: string; createdAt: string };
// Kasa Erişimi (Ayarlar) taslağının veri modeli — bkz. app/api/cash-accounts.
export type CashAccountSummary = {
  id: number;
  name: string;
  ownerUserId: number | null;
  ownerName?: string | null;
  createdAt?: string;
  isOwner: boolean;
  // Oturumdaki kullanıcının hakları: canManage = sahibi / süper admin; canRecord = gelir/gider kaydı yapabilir
  // (paylaşımda "Kayıt da yapabilir" açılanlar dahil).
  canManage: boolean;
  canRecord: boolean;
  sharedWithUserIds: number[];
  // Paylaşılanlardan kayıt da yapabilenler.
  writerUserIds: number[];
  // Kasanın çalışma alanı ya da bölümü (kasa_sections, scope=cash).
  sectionId?: number | null;
  // Kasa Kontrol Merkezi: elle sıralama (küçük olan önce; 0 = sıralanmamış).
  sortOrder?: number;
  // Owner-controlled opt-in (Kasalar > Paylaş or Ayarlar > Paylaşım): lets a
  // super admin fold this kasa into their own Ana Sayfa via Görüntüle.
  dashboardShareEnabled: boolean;
};
// Kasa Aktarımı: bkz. app/api/cash-transfers. Oluşturulduğu anda kaynak
// kasadan tutar hemen düşer ve hedef kasada "gelir" kaydı hemen görünür
// (fromRecordId/toRecordId) — status yalnızca hedef kasadaki kaydın "Onay
// Bekliyor" (soluk renk) mü yoksa onaylanmış mı göründüğünü belirler. Hedef
// kasaya erişimi olan taraf onaylayınca (POST .../:id/confirm) status
// "confirmed" olur; ödeme o an değil, oluşturulduğu anda gerçekleşmiştir.
export type CashTransferStatus = "pending" | "confirmed" | "cancelled";
export type CashTransfer = {
  id: number;
  fromCashAccountId: number;
  fromCashAccountName: string;
  toCashAccountId: number;
  toCashAccountName: string;
  amount: number;
  currency: string;
  date: string;
  detail: string;
  note: string;
  recipientPerson: string;
  recipientUserId: number | null;
  recipientUserName: string | null;
  createdByUserId: number;
  createdByUserName: string;
  status: CashTransferStatus;
  confirmedByUserId: number | null;
  confirmedByUserName: string | null;
  confirmedAt: string | null;
  fromRecordId: number | null;
  toRecordId: number | null;
  createdAt: string;
};
export const restrictablePages: Page[] = ["cash", "income", "expense", "reportBuilder", "notes", "comments", "activity", "archive"];
// A comment thread on one records row — added from the "💬" action on its
// Kasalar/Gelir/Gider row, or replied to from Mali Özel Notlar > Yorumlar
// (see Comments.tsx), which lists every record that has at least one.
export type CommentReaction = { emoji: string; count: number; mine: boolean };
export type RecordComment = {
  id: number;
  recordId: number;
  userId: number | null;
  userName: string;
  text: string;
  isAttention: boolean;
  createdAt: string;
  reactions: CommentReaction[];
};
// "users" is intentionally not here — every signed-in user may open
// Kullanıcılar to view/edit their own account; Users.tsx itself restricts
// non-admins to just their own card and a name/password-only edit form.
export const adminOnlyPages: Page[] = ["settings"];
export type ReportLine = { date: string; title: string; detail: string; note: string; amount: number; currency?: string };
export type PreparedReport = {
  id: string;
  createdAt: string;
  date: string;
  title: string;
  detail: string;
  presentedTo: string;
  cashAccount: string;
  signature: string;
  income: ReportLine[];
  expense: ReportLine[];
};
export type TypographyKey = "pageTitle" | "sectionTitle" | "cardTitle" | "body" | "tableHeader" | "formText";
export type TypographyRule = { size: number; font: string; color: string };
export type TypographySettings = Record<TypographyKey, TypographyRule>;

// Ayarlar > Bölümler: yönetici tanımlı kasa / gelir / gider bölümleri (her biri sayfalarda yeni bir kutu ekler).
export type SectionScope = "cash";
export type KasaSection = { id: number; scope: SectionScope; name: string; color: string; parentKey?: string | null; sortOrder?: number };
