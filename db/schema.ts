import { boolean, check, index, integer, jsonb, numeric, pgTable, primaryKey, serial, text, timestamp, uniqueIndex } from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";

export const users = pgTable("users", {
  id: serial("id").primaryKey(),
  username: text("username").notNull().unique(),
  passwordHash: text("password_hash").notNull(),
  name: text("name").notNull(),
  roleLabel: text("role_label").notNull(),
  isAdmin: boolean("is_admin").notNull().default(false),
  // Super admins are a small subset of admins (typically 1-2 people) who see
  // every kasa unconditionally and manage kasa-level access grants in
  // Ayarlar > Kasa Erişimi. A plain admin only sees kasas they own or were
  // granted — see cashAccounts/cashAccountAccess below.
  isSuperAdmin: boolean("is_super_admin").notNull().default(false),
  permissions: jsonb("permissions").notNull().default([]),
  avatar: text("avatar").notNull().default(""),
  // Per-user UI language — takes over from settings.language once signed
  // in (that column stays only as the pre-login default). Set via the
  // navbar language picker (PUT /api/profile) or LanguageSetup at first run.
  language: text("language").notNull().default("tr"),
  // Set automatically after repeated failed login attempts against this
  // account; only an admin can clear it (see app/api/_lib/security.ts).
  locked: boolean("locked").notNull().default(false),
  lockedAt: timestamp("locked_at", { withTimezone: true }),
  lockReason: text("lock_reason").notNull().default(""),
  // Super-admin-only "Görüntüle" preference (Ayarlar): other users' ids
  // whose kasas should be merged into *this* super admin's own Ana Sayfa
  // totals (Toplam Gelir/Gider/Net/Bakiye). Empty means Ana Sayfa stays
  // limited to their own data — see dashboardCashAccountIds in page.tsx.
  // Meaningless for a non-super-admin account.
  dashboardIncludedUserIds: jsonb("dashboard_included_user_ids").notNull().default([]),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

// IPs auto-blocked after repeated failed login attempts. A row blocks the IP
// for IP_BLOCK_MINUTES after created_at (app/api/_lib/security.ts); an admin
// can also lift it early by removing the row.
export const blockedIps = pgTable("blocked_ips", {
  ip: text("ip").primaryKey(),
  reason: text("reason").notNull().default(""),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const sessions = pgTable("sessions", {
  id: text("id").primaryKey(),
  userId: integer("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  // Bumped (throttled, at most every ~30s) on every authenticated request
  // that resolves this session — see getSessionUser in app/api/_lib/auth.ts.
  // Powers Kullanıcılar' online/offline dot: a user counts as online while
  // this is within the last couple of minutes.
  lastSeenAt: timestamp("last_seen_at", { withTimezone: true }).notNull().defaultNow(),
  // "Kullanıcı gözüyle gör" (Ayarlar > Kullanıcılar): doluysa bu, o süper adminin
  // açtığı SALT OKUNUR görünüm oturumudur — userId görüntülenen kullanıcıdır.
  // Böyle oturumlar hiçbir değişiklik yapamaz, çevrimiçi sayılmaz ve kullanıcının
  // oturum sınırına girmez (bkz. app/api/_lib/auth.ts).
  viewerUserId: integer("viewer_user_id").references(() => users.id, { onDelete: "cascade" }),
}, (table) => [
  index("sessions_user_id_idx").on(table.userId),
  index("sessions_expires_at_idx").on(table.expiresAt),
]);

// Çalışma alanları ve bölümler. scope=cash: kasaları gruplayan çalışma alanı (parentKey boş) ya da onun içindeki
// bölüm (parentKey = "sec-<üst id>"); hazır/sabit bir alan yoktur, hepsini yönetici oluşturur. Eski Gelir/Gider
// kayıt bölümleri (scope=income/expense) kaldırıldı; scope artık hep "cash".
export const kasaSections = pgTable("kasa_sections", {
  id: serial("id").primaryKey(),
  scope: text("scope").notNull().default("cash"),
  name: text("name").notNull(),
  color: text("color").notNull().default("#7b52bf"),
  // Üst çalışma alanı ("sec-<id>"): doluysa bu kayıt, o çalışma alanının içinde bir "bölüm"dür (tek seviye).
  parentKey: text("parent_key"),
  // Kasa Kontrol Merkezi: aynı seviyedeki alan/bölümlerin elle sıralaması (küçük olan önce).
  sortOrder: integer("sort_order").notNull().default(0),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  check("kasa_sections_scope_check", sql`${table.scope} = 'cash'`),
  uniqueIndex("kasa_sections_scope_name_idx").on(table.scope, table.name),
]);

// A kasa (cash account) as a first-class entity, decoupled from the
// `records.source` string match the app used to rely on exclusively. The
// `records` row with kind='cash' is still what carries the kasa's own
// opening/adjustment amount (unchanged), but access control now hangs off
// this table + cashAccountAccess below rather than off free-text names.
export const cashAccounts = pgTable("cash_accounts", {
  id: serial("id").primaryKey(),
  name: text("name").notNull().unique(),
  ownerUserId: integer("owner_user_id").references(() => users.id, { onDelete: "set null" }),
  // Owner-controlled opt-in (Kasalar > Paylaş, or Ayarlar > Paylaşım): when
  // true, a super admin may fold this kasa's totals into their own Ana
  // Sayfa via Ayarlar > Görüntüle (see users.dashboardIncludedUserIds).
  // Independent of cashAccountAccess — a kasa can be shared for viewing
  // without ever appearing in anyone's dashboard aggregate, and vice versa.
  dashboardShareEnabled: boolean("dashboard_share_enabled").notNull().default(false),
  // Kasanın çalışma alanı ya da bölümü (kasa_sections, scope=cash). Yeni kasa hep bir alanda açılır; boşsa
  // (eski içe aktarım vb.) Kasalar sayfasında "Çalışma alanı yok" altında görünür.
  sectionId: integer("section_id"),
  // Kasa Kontrol Merkezi: aynı alan/bölüm içindeki kasaların elle sıralaması (küçük olan önce; 0 = sıralanmamış).
  sortOrder: integer("sort_order").notNull().default(0),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

// Grants: presence of a row = that user can see this kasa (and its
// linked income/expense records); canWrite also lets them add, edit and delete
// its income/expense records. Super admins bypass this table entirely
// (see requireCashAccountAccess in app/api/_lib/cash-access.ts).
export const cashAccountAccess = pgTable("cash_account_access", {
  cashAccountId: integer("cash_account_id").notNull().references(() => cashAccounts.id, { onDelete: "cascade" }),
  userId: integer("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  // "Kayıt da yapabilir": kapalıysa paylaşım yalnız görüntülemedir.
  canWrite: boolean("can_write").notNull().default(false),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  primaryKey({ columns: [table.cashAccountId, table.userId] }),
  index("cash_account_access_cash_account_id_idx").on(table.cashAccountId),
  index("cash_account_access_user_id_idx").on(table.userId),
]);

export const records = pgTable("records", {
  id: serial("id").primaryKey(),
  kind: text("kind").notNull(),
  date: text("date").notNull(),
  source: text("source").notNull().default(""),
  detail: text("detail").notNull().default(""),
  note: text("note").notNull().default(""),
  person: text("person").notNull().default(""),
  // Rumuz: parayı alan/veren kişinin kısa takma adı; Dağıtım tablosu kişiye göre olduğu gibi rumuza göre de kurulur.
  alias: text("alias").notNull().default(""),
  amount: numeric("amount", { precision: 14, scale: 2, mode: "number" }).notNull().default(0),
  currency: text("currency").notNull().default("USD"),
  project: text("project").notNull().default(""),
  tags: jsonb("tags").notNull().default([]),
  // Kayda iliştirilen dış bağlantı (fatura, belge, sayfa…): yalnızca http/https; sunucu normalize eder.
  link: text("link").notNull().default(""),
  cashAccount: text("cash_account").notNull().default(""),
  // Nullable so legacy/orphan rows (a kasa name with no matching
  // cash_accounts row, which shouldn't happen after the 0007 migration's
  // backfill but is not worth a hard constraint over) don't block writes.
  cashAccountId: integer("cash_account_id").references(() => cashAccounts.id, { onDelete: "set null" }),
  // Excel aktarımı: aynı aktarımdaki kayıtlar tek tıkla geri alınabilsin (importBatch) ve aynı satırlar ikinci
  // yüklemede çift kayıt oluşturmasın (importKey).
  importBatch: text("import_batch"),
  importKey: text("import_key"),
  // Bir kayda eklenen Excel/Office/PDF dosyaları (birden fazla olabilir) —
  // avatar/logo ile aynı desen: her biri base64 data URL olarak doğrudan
  // saklanır (ayrı bir dosya depolama/S3 entegrasyonu yok). Dizi elemanı:
  // { name: string; data: string }.
  attachments: jsonb("attachments").notNull().default([]),
  // Gider formundaki "Gider Detaylarını Görüntüle" bölümü: Excel/Google
  // Sheets'ten kopyalanıp yapıştırılan tablo — satırlar × hücreler (metin).
  // İlk satır başlık olarak gösterilir.
  detailTable: jsonb("detail_table").notNull().default([]),
  // Detay tablosunun görünümü: kullanıcının sürükleyerek ayarladığı sütun
  // genişlikleri ve satır yükseklikleri (px). { cols: number[]; rows: number[] }
  detailTableLayout: jsonb("detail_table_layout").notNull().default({}),
  // Borç (kasalar arası; bkz. app/api/_lib/debts.ts): her işlem iki kayıt yazar. lent = borç veren kasadaki gider,
  // borrowed = borç alan kasadaki gelir, repay = borçlu kasanın geri ödeme gideri, collected = alacaklı kasadaki tahsilat
  // geliri. debtCashAccountId = karşı kasa; debtLinkId = aynı işlemin karşı kaydı (ikiz). debtMeta artık kullanılmıyor
  // (eskiden ödemenin azalttığı "lent" giderleri tutardı; geçmiş kayıtlar artık hiç değiştirilmez).
  debtRole: text("debt_role").notNull().default(""),
  debtCashAccountId: integer("debt_cash_account_id"),
  // Sistem dışı kasaya / projeye borç (debtCashAccountId boş): borç alan kasanın / projenin adı. Bu borçlar tek
  // kayıttır (karşı kasa sistemde yok): borç veren kasada "lent" gider, geri ödemede "collected" gelir.
  debtParty: text("debt_party").notNull().default(""),
  debtLinkId: integer("debt_link_id"),
  debtMeta: jsonb("debt_meta").notNull().default([]),
  // Döviz (bkz. app/api/_lib/fx.ts). fxRole: kasa içi döviz bozdurmanın kaydı — "out" (verilen para birimindeki gider)
  // ya da "in" (alınan para birimindeki gelir); fxLinkId = aynı bozdurmanın öteki kaydı. Bozdurma kayıtları bakiyeye
  // girer, gelir/gider istatistiğine girmez. originalAmount / originalCurrency / fxRate: kayıt başka bir para
  // biriminden çevrildiyse (ör. "Dolara çevir") çevrilen tutar, birimi ve kullanılan kur — yalnız bilgi.
  fxRole: text("fx_role").notNull().default(""),
  fxLinkId: integer("fx_link_id"),
  originalAmount: numeric("original_amount", { precision: 16, scale: 2, mode: "number" }),
  originalCurrency: text("original_currency").notNull().default(""),
  fxRate: numeric("fx_rate", { precision: 20, scale: 8, mode: "number" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  index("records_debt_pair_idx").on(table.debtRole, table.cashAccountId, table.debtCashAccountId),
  index("records_kind_idx").on(table.kind),
  index("records_date_idx").on(table.date),
  index("records_cash_account_id_idx").on(table.cashAccountId),
  index("records_cash_account_idx").on(table.cashAccount),
  index("records_import_key_idx").on(table.importKey),
  index("records_import_batch_idx").on(table.importBatch),
  // Her kasa kaydı ya gelir ya giderdir; eski "kasa kaydı" türü 0050 göçüyle gelir/gidere çevrildi.
  check("records_kind_check", sql`${table.kind} IN ('income', 'expense')`),
]);

// A money movement between two kasas ("Kasa Aktarımı"). Creating one moves
// the money right away: the two ledger `records` rows (fromRecordId /
// toRecordId) are written immediately; `status` only tracks whether the
// recipient side has confirmed it (POST /api/cash-transfers/:id/confirm).
// Created from the "Kasalar arası aktarım" window of a kasa card
// (app/components/records/KasaTransfer.tsx).
export const cashTransfers = pgTable("cash_transfers", {
  id: serial("id").primaryKey(),
  fromCashAccountId: integer("from_cash_account_id").notNull().references(() => cashAccounts.id, { onDelete: "cascade" }),
  toCashAccountId: integer("to_cash_account_id").notNull().references(() => cashAccounts.id, { onDelete: "cascade" }),
  amount: numeric("amount", { precision: 14, scale: 2, mode: "number" }).notNull(),
  currency: text("currency").notNull().default("USD"),
  date: text("date").notNull(),
  detail: text("detail").notNull().default(""),
  note: text("note").notNull().default(""),
  recipientPerson: text("recipient_person").notNull().default(""),
  recipientUserId: integer("recipient_user_id").references(() => users.id, { onDelete: "set null" }),
  createdByUserId: integer("created_by_user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  status: text("status").notNull().default("pending"),
  confirmedByUserId: integer("confirmed_by_user_id").references(() => users.id, { onDelete: "set null" }),
  confirmedAt: timestamp("confirmed_at", { withTimezone: true }),
  // The two ledger rows written when the transfer is created: an "expense"
  // row on the source kasa and an "income" row on the target kasa, both for
  // the same positive amount and titled "Kasa Aktarımı". Set null if a leg is
  // deleted (the transfer is then cancelled — see app/api/_lib/transfers.ts).
  fromRecordId: integer("from_record_id").references(() => records.id, { onDelete: "set null" }),
  toRecordId: integer("to_record_id").references(() => records.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  index("cash_transfers_from_idx").on(table.fromCashAccountId),
  index("cash_transfers_to_idx").on(table.toCashAccountId),
  index("cash_transfers_status_idx").on(table.status),
  check("cash_transfers_status_check", sql`${table.status} IN ('pending', 'confirmed', 'cancelled')`),
]);

// A discussion thread attached to one records row (Kasalar/Gelir/Gider).
// Added from the "💬" action on that record's row, or replied to from
// Mali Özel Notlar > Yorumlar, which lists every record that has at least
// one comment as a card — same thread, two entry points.
export const recordComments = pgTable("record_comments", {
  id: serial("id").primaryKey(),
  recordId: integer("record_id").notNull().references(() => records.id, { onDelete: "cascade" }),
  userId: integer("user_id").references(() => users.id, { onDelete: "set null" }),
  userName: text("user_name").notNull().default(""),
  text: text("text").notNull(),
  // "⚠️ Dikkat" — the author flags this comment as needing attention; such
  // comments get a warning style wherever they render and are what Yorumlar
  // > "Dikkat Yorumları" filters down to (see app/components/Comments.tsx).
  isAttention: boolean("is_attention").notNull().default(false),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  index("record_comments_record_id_idx").on(table.recordId),
]);

// A whole comment THREAD (every comment on one record) archived out of the
// main Yorumlar list at once — presence of a row = that record's thread is
// archived. Kept separate from record_comments itself since archiving is a
// per-thread action, not a per-comment one (see Comments.tsx "Arşivle").
export const commentThreadArchives = pgTable("comment_thread_archives", {
  recordId: integer("record_id").notNull().references(() => records.id, { onDelete: "cascade" }).primaryKey(),
  archivedByUserId: integer("archived_by_user_id").references(() => users.id, { onDelete: "set null" }),
  archivedByName: text("archived_by_name").notNull().default(""),
  archivedAt: timestamp("archived_at", { withTimezone: true }).notNull().defaultNow(),
});

// One user's emoji reaction on one comment — presence of a row = reacted,
// same "presence-as-state" pattern as cashAccountAccess. The composite key
// lets the same user drop several different emoji on one comment, but never
// the same emoji twice (the POST toggles: exists → delete, absent → insert).
export const commentReactions = pgTable("comment_reactions", {
  commentId: integer("comment_id").notNull().references(() => recordComments.id, { onDelete: "cascade" }),
  userId: integer("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  emoji: text("emoji").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  primaryKey({ columns: [table.commentId, table.userId, table.emoji] }),
  index("comment_reactions_comment_id_idx").on(table.commentId),
]);

// Per-user "read up to" marker for one record's comment thread — powers the
// unread-count badge next to "Yorumlar" in the sidebar (see
// app/api/comments/unread-count). Opening a thread (its modal or its card
// on the Yorumlar page) upserts this row to now; any comment on that record
// newer than lastReadAt, written by someone else, still counts as unread.
export const commentReads = pgTable("comment_reads", {
  userId: integer("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  recordId: integer("record_id").notNull().references(() => records.id, { onDelete: "cascade" }),
  lastReadAt: timestamp("last_read_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  primaryKey({ columns: [table.userId, table.recordId] }),
  index("comment_reads_user_id_idx").on(table.userId),
]);

export const archive = pgTable("archive", {
  id: serial("id").primaryKey(),
  action: text("action").notNull(),
  at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
  userName: text("user_name").notNull(),
  oldRecord: jsonb("old_record").notNull(),
  // Silme gerekçesi (yalnızca "Silindi" kayıtlarında dolu).
  reason: text("reason").notNull().default(""),
}, (table) => [
  index("archive_at_idx").on(table.at.desc()),
]);

// Son İşlemler: kullanıcıların yaptığı işlemlerin kronolojik kaydı (kayıt, kasa, çalışma alanı, kullanıcı, rapor, giriş…).
export const activityLog = pgTable("activity_log", {
  id: serial("id").primaryKey(),
  at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
  userId: integer("user_id"),
  userName: text("user_name").notNull(),
  category: text("category").notNull(),
  action: text("action").notNull(),
  summary: text("summary").notNull(),
  kasa: text("kasa").notNull().default(""),
  workspace: text("workspace").notNull().default(""),
  meta: jsonb("meta"),
}, (table) => [
  index("activity_log_at_idx").on(table.at.desc()),
]);

export const financeNotes = pgTable("finance_notes", {
  id: serial("id").primaryKey(),
  title: text("title").notNull(),
  content: text("content").notNull().default(""),
  // Not biçimi: "text" düz not, "sheet" Excel tarzı tablo. Tablo notunda hücreler `sheet` alanındadır;
  // `content` isteğe bağlı açıklama olarak kalır.
  format: text("format").notNull().default("text"),
  // Tablo notu: { rows, cols, data: string[][] (ham hücre girişleri, "=" ile başlayan formüller), colWidths? }.
  sheet: jsonb("sheet"),
  status: text("status").notNull(),
  relation: text("relation").notNull().default("none"),
  relationDetail: text("relation_detail").notNull().default(""),
  // Bu notla ilgilenmesi/görmesi gereken kullanıcılar (birden fazla olabilir)
  // — Notlar panosunda ve kartlarda gösterilir, bildirim/rozet mantığıyla
  // doğrudan bağlantılı değil (herkes tüm notların okunmamış sayısını
  // görür). users.dashboardIncludedUserIds ile aynı desen: FK bütünlüğü
  // yerine basit bir id dizisi — bir kullanıcı silinirse dizide kalan id
  // sessizce göz ardı edilir (bkz. app/api/notes/route.ts'teki isim eşleme).
  assignedUserIds: jsonb("assigned_user_ids").notNull().default([]),
  // Sistem kullanıcısı olmayan, serbest metinle girilen ilgili kişiler (müşteri, tedarikçi, çalışan…) —
  // Notlar sayfasındaki kişi süzgecinin esası. Ad dizisi; eşleştirme büyük/küçük harf duyarsızdır.
  people: jsonb("people").notNull().default([]),
  // Nota iliştirilen dış bağlantı (http/https; sunucu normalize eder).
  link: text("link").notNull().default(""),
  // "Arşivle" — elle tetiklenen bir eylem; arşivlenen not Notlar panosundan
  // kaybolup Arşiv > Notlar Arşivi bölümünde kalıcı olarak görünür kalır.
  // Bu, panonun zamanla birikip kalabalıklaşmasını (kullanıcının bahsettiği
  // "birikme") önlemek için var.
  isArchived: boolean("is_archived").notNull().default(false),
  archivedAt: timestamp("archived_at", { withTimezone: true }),
  // Nota eklenen belgeler (kayıt ekleriyle aynı biçim: { name, data(base64 data URL) }).
  attachments: jsonb("attachments").notNull().default([]),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

// Not panosunun sütunları (Ayarlar > Not Görevleri): eklenebilir, silinebilir, yeniden adlandırılabilir.
// finance_notes.status bu tablodaki `key` değerini taşır.
export const noteColumns = pgTable("note_columns", {
  id: serial("id").primaryKey(),
  key: text("key").notNull().unique(),
  label: text("label").notNull(),
  color: text("color").notNull().default("#398db1"),
  sortOrder: integer("sort_order").notNull().default(0),
});

// Notla ilişkili (atanmış) kullanıcıların not üzerindeki yorum / mesajları.
export const noteComments = pgTable("note_comments", {
  id: serial("id").primaryKey(),
  noteId: integer("note_id").notNull().references(() => financeNotes.id, { onDelete: "cascade" }),
  userId: integer("user_id"),
  userName: text("user_name").notNull(),
  text: text("text").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  index("note_comments_note_id_idx").on(table.noteId),
]);

// Per-user "read up to" marker for one finance note — aynı commentReads
// deseni, "Mali Özel Notlar" rozetini (sidebar'daki okunmamış say) besler.
// Notu görüntülemek (Notlar sayfasını açmak) bu satırı şimdiye günceller;
// not.updatedAt bundan daha yeniyse (yeniden düzenlendiyse) hâlâ okunmamış
// sayılır.
export const noteReads = pgTable("note_reads", {
  userId: integer("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  noteId: integer("note_id").notNull().references(() => financeNotes.id, { onDelete: "cascade" }),
  lastReadAt: timestamp("last_read_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  primaryKey({ columns: [table.userId, table.noteId] }),
  index("note_reads_user_id_idx").on(table.userId),
]);

export const preparedReports = pgTable("prepared_reports", {
  id: text("id").primaryKey(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  date: text("date").notNull(),
  title: text("title").notNull(),
  detail: text("detail").notNull().default(""),
  presentedTo: text("presented_to").notNull().default(""),
  cashAccount: text("cash_account").notNull().default(""),
  signature: text("signature").notNull().default(""),
  income: jsonb("income").notNull().default([]),
  expense: jsonb("expense").notNull().default([]),
});

// Rapor > Rapor Yükle: yüklenen Excel raporları içeriği okunmadan, dosyanın kendisi olarak saklanır (base64 data URL).
// Kullanıcı istediğinde açar (önizleme) ya da indirir. Liste yanıtları `data`yı taşımaz.
export const reportFiles = pgTable(
  "report_files",
  {
    id: serial("id").primaryKey(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    title: text("title").notNull(),
    fileName: text("file_name").notNull(),
    size: integer("size").notNull().default(0),
    data: text("data").notNull(),
    note: text("note").notNull().default(""),
    cashAccount: text("cash_account").notNull().default(""),
    uploadedById: integer("uploaded_by_id"),
    uploadedBy: text("uploaded_by").notNull().default(""),
  },
  (t) => [index("report_files_created_at_idx").on(t.createdAt)],
);

// Gelir > Gelir Çizelgesi / Gider > Gider Çizelgesi: one row per kasa/project
// being tracked against a manually-entered budget, tagged 'income' or
// 'expense' by `kind` so the same table backs both pages. Actual spend/income
// and the per-person breakdown are NOT stored here — they are computed
// client-side, live, from `records` (kind=this row's kind, cashAccount =
// cashAccountName, grouped by person) so the sheet never drifts from the
// underlying ledger.
export const cashExpenseSheets = pgTable("cash_expense_sheets", {
  id: serial("id").primaryKey(),
  kind: text("kind").notNull().default("expense"),
  // Short display code (e.g. "26-01"), assigned once at creation time.
  code: text("code").notNull().default(""),
  cashAccountId: integer("cash_account_id").references(() => cashAccounts.id, { onDelete: "set null" }),
  cashAccountName: text("cash_account_name").notNull().default(""),
  startDate: text("start_date").notNull().default(""),
  endDate: text("end_date").notNull().default(""),
  budget: numeric("budget", { precision: 14, scale: 2, mode: "number" }).notNull().default(0),
  // true (default): budget is auto-summed from records in [startDate,
  // endDate] (or the kasa's own amount when no range is set) — see
  // CashExpenseSheetModal's auto-recompute effect. false: the user typed
  // it in and it's never overwritten automatically.
  budgetAuto: boolean("budget_auto").notNull().default(true),
  reportReady: boolean("report_ready").notNull().default(false),
  reportDelivered: boolean("report_delivered").notNull().default(false),
  reportDate: text("report_date").notNull().default(""),
  responsible: text("responsible").notNull().default(""),
  note: text("note").notNull().default(""),
  resultNote: text("result_note").notNull().default(""),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  index("cash_expense_sheets_cash_account_id_idx").on(table.cashAccountId),
  index("cash_expense_sheets_cash_account_name_idx").on(table.cashAccountName),
  index("cash_expense_sheets_kind_idx").on(table.kind),
  check("cash_expense_sheets_kind_check", sql`${table.kind} IN ('income', 'expense')`),
]);

// A simple (no reactions/attention-flag) comment thread attached to one
// Kasa Gider Çizelgesi row — the "Detay" section's "Yorum" entry point.
// Deliberately a separate table from record_comments rather than reusing it:
// recordComments.recordId is a FK to records.id, and a sheet row is not a
// records row.
export const cashExpenseSheetComments = pgTable("cash_expense_sheet_comments", {
  id: serial("id").primaryKey(),
  sheetRowId: integer("sheet_row_id").notNull().references(() => cashExpenseSheets.id, { onDelete: "cascade" }),
  userId: integer("user_id").references(() => users.id, { onDelete: "set null" }),
  userName: text("user_name").notNull().default(""),
  text: text("text").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  index("cash_expense_sheet_comments_sheet_row_id_idx").on(table.sheetRowId),
]);

export const settings = pgTable("settings", {
  id: serial("id").primaryKey(),
  company: text("company").notNull().default("Maliye-Finans"),
  logo: text("logo").notNull().default(""),
  typography: jsonb("typography").notNull(),
  language: text("language").notNull().default("tr"),
  // Döviz kurları: "1 USD = X birim" (EUR, TRY, IQD, SYP) — tablolarda USD karşılığı sütununu besler.
  exchangeRates: jsonb("exchange_rates").notNull().default({}),
  // Günlük otomatik kurlar (internetten, günde bir kez çekilir) ve çekildikleri gün (YYYY-MM-DD). Elle girilen kurlar bunların önüne geçer.
  autoExchangeRates: jsonb("auto_exchange_rates").notNull().default({}),
  autoExchangeRatesDate: text("auto_exchange_rates_date"),
  // Kasa Kontrol Merkezi: çalışma alanlarının (sec-<id>) elle sıralaması.
  cashWorkspaceOrder: jsonb("cash_workspace_order").notNull().default([]),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});
