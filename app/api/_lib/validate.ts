import { z, type ZodType } from "zod";
import { json } from "./http";
import { restrictablePages } from "./types";

// Shared body-parsing helper: reads JSON, validates against a zod schema,
// and returns either the typed data or a ready-to-return 400 Response with
// the field-level issues (never both). Route handlers do:
//   const parsed = await parseBody(request, recordInputSchema);
//   if ("response" in parsed) return parsed.response;
//   const payload = parsed.data;
export async function parseBody<T extends ZodType>(
  request: Request,
  schema: T,
): Promise<{ data: z.infer<T> } | { response: Response }> {
  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    return { response: json({ error: "Invalid request body" }, { status: 400 }) };
  }
  const result = schema.safeParse(raw);
  if (!result.success) {
    return {
      response: json(
        { error: "Validation failed", issues: result.error.issues.map((i) => ({ path: i.path.join("."), message: i.message })) },
        { status: 400 },
      ),
    };
  }
  return { data: result.data };
}

const kindSchema = z.enum(["income", "expense"]);
// Eski (0050 öncesi) dışa aktarımlarda / JSON içe aktarımlarında hâlâ
// bulunabilen "kasa kaydı" türü: yalnızca içe aktarmada kabul edilir ve
// sunucuda hemen gelir (eksi tutarlıysa gider) kaydına çevrilir — bkz.
// convertLegacyKasaItem. Yeni kayıt olarak asla yazılmaz.
export const LEGACY_KASA_KIND = "cash";
const importKindSchema = z.enum(["income", "expense", LEGACY_KASA_KIND]);
const signedAmountSchema = z.number().finite().min(-999_999_999_999.99).max(999_999_999_999.99);
const currencySchema = z.enum(["USD", "IQD", "TRY", "EUR", "SYP"]);
const dateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Invalid date format (expected YYYY-MM-DD)");
const amountSchema = z.number().finite().min(0).max(999_999_999_999.99);
const shortText = (max: number) => z.string().max(max).optional().default("");
const tagsSchema = z.array(z.string().max(64)).max(20).optional().default([]);
// Bağlantı: boş olabilir; doluysa http/https olmalı ("www.x.com" gelirse https:// eklenir). Geçersizse boşaltılır.
export function normalizeLink(value: string): string {
  const raw = value.trim();
  if (!raw) return "";
  const withScheme = /^[a-z][a-z0-9+.-]*:/i.test(raw) ? raw : `https://${raw}`;
  try {
    const url = new URL(withScheme);
    return url.protocol === "http:" || url.protocol === "https:" ? url.toString() : "";
  } catch {
    return "";
  }
}
const linkSchema = z.string().max(2000).transform(normalizeLink);
// Ekli dosyalar birer base64 data URL olarak saklanıyor (bkz. db/schema.ts
// attachments) — base64, ham baytların ~4/3'ü kadar yer kapladığı için bu
// sınır kabaca 6MB'lık bir dosyaya karşılık gelir. Kayıt başına en fazla
// 5 dosya, DB'nin aşırı şişmesini önlemek için makul bir üst sınır.
const MAX_ATTACHMENT_BASE64_LENGTH = 8_500_000;
const MAX_ATTACHMENTS = 5;
// Tarayıcıda açıldığında script çalıştırabilen ("aktif") türler. Bunlar ek
// olarak kabul edilmez; istemci ayrıca yalnız PDF/raster resimleri satır
// içi açar (app/lib/attachments.ts), bu sunucu kontrolü ikinci katmandır.
// Office türleri (…openxmlformats…) "xml" içerir ama pasiftir, eşleşmemeli.
const ACTIVE_CONTENT_MIME = /^\s*(text\/html|(text|application)\/xml|(text|application)\/(x-)?(java|ecma)script|application\/x-shockwave-flash|[\w.-]+\/[\w.-]*\+xml)\s*$/i;
const attachmentDataSchema = z
  .string()
  .max(MAX_ATTACHMENT_BASE64_LENGTH, "Dosya çok büyük (en fazla ~6MB)")
  .refine((v) => v.startsWith("data:"), "Geçersiz dosya verisi")
  .refine((v) => !ACTIVE_CONTENT_MIME.test(/^data:([^;,]*)/i.exec(v)?.[1] ?? ""), "Bu dosya türü güvenlik nedeniyle eklenemez (SVG/HTML/XML/JS)");
// role "detail": gider detay dosyası; yoksa sıradan belge.
const attachmentRoleSchema = z.enum(["detail"]).optional();
const attachmentSchema = z.object({
  name: z.string().max(255),
  data: attachmentDataSchema,
  role: attachmentRoleSchema,
});
// Düzenlemede ek ya yeni içerikle (`data`) ya da kayıtta zaten duran bir eke
// sırasıyla (`ref`, `data` boş) gelir: liste yanıtları içeriği göndermediği
// için istemci değişmeyen eki yeniden yükleyemez (bkz. _lib/records.ts).
const attachmentUpdateSchema = z
  .object({
    name: z.string().max(255),
    data: z.string().optional().default(""),
    ref: z.number().int().min(0).max(MAX_ATTACHMENTS - 1).optional(),
    role: attachmentRoleSchema,
  })
  .superRefine((value, ctx) => {
    if (!value.data && value.ref !== undefined) return;
    const result = attachmentDataSchema.safeParse(value.data);
    if (!result.success) for (const issue of result.error.issues) ctx.addIssue({ code: "custom", message: issue.message, path: ["data"] });
  });
const attachmentsSchema = z.array(attachmentSchema).max(MAX_ATTACHMENTS, `En fazla ${MAX_ATTACHMENTS} dosya eklenebilir`).optional().default([]);

// Gider detay tablosu (Excel/Sheets'ten yapıştırılan) — satır/hücre sayısı
// ve hücre uzunluğu makul sınırlarla kısıtlı.
const detailTableSchema = z.array(z.array(z.string().max(500)).max(50)).max(500);
const detailTableLayoutSchema = z.object({
  cols: z.array(z.number().min(20).max(1000)).max(50).default([]),
  rows: z.array(z.number().min(16).max(600)).max(500).default([]),
  // Sütun bazında yatay hizalama (cols ile aynı sıra; eksikse "left").
  colAlign: z.array(z.enum(["left", "center", "right"])).max(50).default([]),
  // Tek hücreye özel hizalama: "satır:sütun" -> { h?, v? }.
  cellAlign: z
    .record(
      z.string().regex(/^\d{1,3}:\d{1,2}$/),
      z.object({
        h: z.enum(["left", "center", "right"]).optional(),
        v: z.enum(["top", "middle", "bottom"]).optional(),
      }),
    )
    .refine((o) => Object.keys(o).length <= 25_000, "Too many cell alignments")
    .default({}),
});

export const recordInputSchema = z.object({
  kind: kindSchema,
  date: dateSchema,
  source: shortText(200),
  detail: shortText(2000),
  note: shortText(2000),
  person: shortText(200),
  // Rumuz: kişinin kısa takma adı (eski istemciler göndermez → boş).
  alias: shortText(200),
  amount: amountSchema,
  currency: currencySchema.optional().default("USD"),
  project: shortText(200),
  tags: tagsSchema,
  link: linkSchema.optional().default(""),
  cashAccount: shortText(200),
  // Borç artık normal kayıtla oluşturulamaz (tek yol: POST /api/debts ve /api/debts/repay). Eski istemcinin
  // gönderdiği bir borç işareti sessizce yok sayılıp sıradan gider yazılmasın diye reddedilir.
  debtMode: z
    .unknown()
    .optional()
    .refine((v) => v === undefined || v === null || v === "", "Borç kaydı yalnız “Borç ver / Borç öde” ile oluşturulabilir"),
  attachments: attachmentsSchema,
  detailTable: detailTableSchema.optional().default([]),
  detailTableLayout: detailTableLayoutSchema.optional().default({ cols: [], rows: [], colAlign: [], cellAlign: {} }),
});

// PUT allows partial updates: unlike recordInputSchema's fields (which
// default a *missing* key to "" via .optional().default("")), every field
// here is plainly optional with no default, so an absent key parses to
// `undefined` and the route can fall back to the existing row's value
// (`payload.field ?? old.field`) instead of clobbering it with "".
export const recordUpdateSchema = z.object({
  kind: kindSchema.optional(),
  date: dateSchema.optional(),
  source: z.string().max(200).optional(),
  detail: z.string().max(2000).optional(),
  note: z.string().max(2000).optional(),
  person: z.string().max(200).optional(),
  alias: z.string().max(200).optional(),
  amount: amountSchema.optional(),
  currency: currencySchema.optional(),
  project: z.string().max(200).optional(),
  tags: z.array(z.string().max(64)).max(20).optional(),
  link: linkSchema.optional(),
  cashAccount: z.string().max(200).optional(),
  attachments: z.array(attachmentUpdateSchema).max(MAX_ATTACHMENTS, `En fazla ${MAX_ATTACHMENTS} dosya eklenebilir`).optional(),
  detailTable: detailTableSchema.optional(),
  detailTableLayout: detailTableLayoutSchema.optional(),
  // Optimistic-locking token: the updatedAt the client last saw. If it
  // doesn't match the row's current value, someone else changed it first.
  updatedAt: z.string().optional(),
});

// An import row's date may be blank (the route then defaults it to today)
// but if present must still be a real YYYY-MM-DD date — plain
// z.string() here would let a malformed date like "16-01-2026" straight
// into the database unvalidated.
const importDateSchema = z.union([z.literal(""), dateSchema]);
// Eski biçimdeki "kasa kaydı" satırları da kabul edilir (bkz. LEGACY_KASA_KIND);
// eksi tutar yalnız onlarda olabilir (eski kasa aktarımı gönderen tarafı).
const legacyAwareRecordFields = {
  kind: importKindSchema,
  amount: signedAmountSchema,
};
const legacyNegativeOnlyForKasa = <T extends { kind: string; amount: number }>(r: T) => r.amount >= 0 || r.kind === LEGACY_KASA_KIND;
const legacyNegativeMessage = { message: "Eksi tutar yalnız eski biçimdeki kasa kaydında olabilir", path: ["amount"] };
export const recordImportSchema = z.object({
  items: z
    .array(
      recordInputSchema
        .partial({ date: true })
        .extend({ date: importDateSchema.optional().default(""), ...legacyAwareRecordFields })
        .refine(legacyNegativeOnlyForKasa, legacyNegativeMessage),
    )
    .min(1)
    .max(2000),
});

// Eski biçimdeki bir "kasa kaydı"nı (kind "cash") bugünkü modele çevirir:
// kaynak adındaki kasaya bir Gelir kaydı olur; eksi tutarlıysa (eski kasa
// aktarımının gönderen tarafı) aynı kasada mutlak tutarlı bir Gider olur.
// Kasa bakiyesine etkisi aynıdır. Diğer satırlar olduğu gibi döner.
export function convertLegacyKasaItem<T extends { kind: string; amount: number; source: string; cashAccount: string }>(
  item: T,
): Omit<T, "kind"> & { kind: "income" | "expense"; legacyKasa: boolean } {
  if (item.kind !== LEGACY_KASA_KIND) return { ...item, kind: item.kind as "income" | "expense", legacyKasa: false };
  const kasaName = item.cashAccount?.trim() || item.source;
  return { ...item, kind: item.amount < 0 ? "expense" : "income", amount: Math.abs(item.amount), cashAccount: kasaName, legacyKasa: true };
}

export const sectionInputSchema = z.object({
  // Yalnız kasa çalışma alanları/bölümleri vardır (eski Gelir/Gider bölümleri kaldırıldı).
  scope: z.literal("cash").optional().default("cash"),
  name: z.string().trim().min(1, "Ad gerekli").max(80),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional().default("#7b52bf"),
  // Doluysa ("sec-<id>") yeni alan, üstündekinin içinde "bölüm" olarak oluşturulur.
  parentKey: z.string().regex(/^sec-\d+$/).nullable().optional(),
});
// parentKey: "sec-<id>" ya da null (üst alandan çıkar, çalışma alanı olur).
export const sectionUpdateSchema = z.object({
  parentKey: z.string().regex(/^sec-\d+$/).nullable().optional(),
  name: z.string().trim().min(1).max(80).optional(),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
});

// Yeni Kasa (POST /api/cash-accounts): kasa kendi başına açılır; açılış
// bakiyesi verilirse kasaya "Açılış bakiyesi" başlıklı bir Gelir kaydı yazılır.
export const cashAccountCreateSchema = z.object({
  name: z.string().trim().min(1, "Kasa adı gerekli").max(120),
  // Her kasa bir çalışma alanında (ya da onun bir bölümünde) açılır.
  sectionId: z.number({ error: "Çalışma alanı seçin" }).int().positive(),
  openingAmount: amountSchema.optional().default(0),
  currency: currencySchema.optional().default("USD"),
  date: dateSchema.optional(),
});

// Kasalar arası borç (bkz. app/api/_lib/debts.ts). Tutar sıfırdan büyük olmalı; para birimi çiftin borç birimidir.
const debtAmountSchema = amountSchema.refine((n) => n > 0, "Tutar sıfırdan büyük olmalıdır");
// Karşı taraf ya sistemdeki bir kasadır (…CashAccountId) ya da sistem dışı bir kasa / proje (…Party, adıyla);
// ikisinden tam biri verilmelidir. person: parayı alan / ödeyen kişi (yalnız kayıt bilgisi).
const debtPartySchema = z.string().trim().max(200).optional().default("");
const oneCounterparty = (id: number | undefined, party: string) => (id != null) !== (party.trim().length > 0);
export const debtLendSchema = z.object({
  lenderCashAccountId: z.number().int().positive(),
  borrowerCashAccountId: z.number().int().positive().optional(),
  borrowerParty: debtPartySchema,
  person: shortText(200),
  amount: debtAmountSchema,
  currency: currencySchema.optional().default("USD"),
  date: dateSchema,
  note: shortText(2000),
  detail: shortText(2000),
}).refine((d) => oneCounterparty(d.borrowerCashAccountId, d.borrowerParty), "Borç alan kasa ya da sistem dışı kasa / proje adı seçilmelidir");
export const debtRepaySchema = z.object({
  debtorCashAccountId: z.number().int().positive().optional(),
  debtorParty: debtPartySchema,
  creditorCashAccountId: z.number().int().positive(),
  person: shortText(200),
  amount: debtAmountSchema,
  currency: currencySchema.optional().default("USD"),
  date: dateSchema,
  note: shortText(2000),
  detail: shortText(2000),
}).refine((d) => oneCounterparty(d.debtorCashAccountId, d.debtorParty), "Borçlu kasa ya da sistem dışı kasa / proje adı seçilmelidir");
// Döviz (bkz. app/api/_lib/fx.ts). Kur: bir taraf USD ise "1 USD = rate diğer birim", değilse "1 kaynak = rate hedef".
const fxRateSchema = z.number().finite().positive("Kur sıfırdan büyük olmalıdır").max(1_000_000_000);
export const fxExchangeSchema = z.object({
  cashAccountId: z.number().int().positive(),
  fromCurrency: currencySchema,
  toCurrency: currencySchema,
  amount: amountSchema.refine((n) => n > 0, "Tutar sıfırdan büyük olmalıdır"),
  rate: fxRateSchema,
  date: dateSchema,
  note: shortText(2000),
}).refine((d) => d.fromCurrency !== d.toCurrency, "Verilen ve alınan para birimi farklı olmalıdır");
export const recordConvertSchema = z.object({
  toCurrency: currencySchema.optional().default("USD"),
  rate: fxRateSchema,
  updatedAt: z.string().optional(),
});

// Var olan bir kaydı borç olarak işaretleme ("Borca çevir"): gider → verilen borç, gelir → borç tahsilatı. Karşı taraf
// ya sistemdeki bir kasa / proje (cashAccountId; listeden seçilir) ya da sistem dışı bir kasa / proje (party; adıyla).
export const recordDebtMarkSchema = z.object({
  cashAccountId: z.number().int().positive().optional(),
  party: z.string().trim().max(200).optional().default(""),
  updatedAt: z.string().optional(),
}).refine((d) => oneCounterparty(d.cashAccountId, d.party), "Borç alan kasa / proje seçilmelidir");

export const cashTransferInputSchema = z.object({
  fromCashAccountId: z.number().int().positive(),
  // Exactly one of these: an existing kasa's id, or a brand new kasa's name.
  toCashAccountId: z.number().int().positive().optional(),
  toCashAccountName: z.string().max(200).optional(),
  amount: amountSchema.refine((n) => n > 0, "Amount must be greater than zero"),
  currency: currencySchema.optional().default("USD"),
  date: dateSchema,
  detail: shortText(2000),
  note: shortText(2000),
  recipientPerson: shortText(200),
  recipientUserId: z.number().int().positive().optional(),
});

// Sütun anahtarı (note_columns.key) — Ayarlar > Not Görevleri'nde düzenlenebilir.
const noteStatusSchema = z.string().trim().min(1).max(60);
const noteRelationSchema = z.enum(["none", "cash", "income", "expense", "reports", "archive", "other"]);

// Excel tarzı tablo notu: ham hücre girişleri (formüller "=" ile başlar). Satırlar sondaki boş hücreler
// kırpılmış olarak gelebilir; istemci rows × cols boyutuna tamamlar.
export const NOTE_SHEET_MAX_ROWS = 500;
export const NOTE_SHEET_MAX_COLS = 52;
export const noteSheetSchema = z
  .object({
    rows: z.number().int().min(1).max(NOTE_SHEET_MAX_ROWS),
    cols: z.number().int().min(1).max(NOTE_SHEET_MAX_COLS),
    data: z.array(z.array(z.string().max(2000)).max(NOTE_SHEET_MAX_COLS)).max(NOTE_SHEET_MAX_ROWS),
    colWidths: z.array(z.number().int().min(40).max(800)).max(NOTE_SHEET_MAX_COLS).optional(),
  })
  .refine((s) => s.data.length <= s.rows && s.data.every((r) => r.length <= s.cols), "Tablo boyutu hücrelerle uyuşmuyor")
  .refine((s) => s.data.reduce((n, r) => n + r.reduce((m, c) => m + c.length, 0), 0) <= 400_000, "Tablo çok büyük");

export const noteInputSchema = z.object({
  title: shortText(300),
  content: shortText(5000),
  // Gövdede yoksa (eski istemci) PUT eski değeri korur; POST düz not açar.
  format: z.enum(["text", "sheet"]).optional(),
  sheet: noteSheetSchema.nullable().optional(),
  status: noteStatusSchema.optional().default("important"),
  relation: noteRelationSchema.optional().default("none"),
  relationDetail: shortText(300),
  assignedUserIds: z.array(z.number().int().positive()).max(50).optional().default([]),
  people: z.array(z.string().trim().min(1).max(80)).max(30).optional().default([]),
  link: linkSchema.optional().default(""),
  isArchived: z.boolean().optional().default(false),
  // Belgeler: yeni eklenenler tam veriyle gelir; mevcutlardan kaldırılacaklar sıra numarasıyla bildirilir.
  addAttachments: attachmentsSchema,
  removeAttachmentIndexes: z.array(z.number().int().min(0)).max(MAX_ATTACHMENTS).optional().default([]),
});

export const noteColumnsInputSchema = z.object({
  columns: z
    .array(z.object({ key: z.string().trim().min(1).max(60).optional(), label: z.string().trim().min(1, "Ad gerekli").max(60), color: z.string().regex(/^#[0-9a-fA-F]{6}$/).default("#398db1") }))
    .min(1, "En az bir sütun gerekli")
    .max(12, "En fazla 12 sütun olabilir"),
});

export const noteCommentInputSchema = z.object({ text: z.string().trim().min(1).max(2000) });

export const commentInputSchema = z.object({
  text: z.string().trim().min(1).max(2000),
  isAttention: z.boolean().optional().default(false),
});

export const reactionInputSchema = z.object({
  emoji: z.string().trim().min(1).max(8),
});

// Rapor > Rapor Yükle: Excel dosyası olduğu gibi saklanır. Sınır ~15MB (base64 ~20M karakter); yalnız Excel / CSV.
export const REPORT_FILE_MAX_BASE64 = 20_500_000;
export const reportFileInputSchema = z.object({
  title: z.string().trim().min(1, "Başlık gerekli").max(200),
  fileName: z
    .string()
    .trim()
    .min(1)
    .max(255)
    .refine((v) => /\.(xlsx|xlsm|xls|csv)$/i.test(v), "Yalnız Excel dosyası yüklenebilir (.xlsx, .xls, .xlsm, .csv)"),
  data: z
    .string()
    .max(REPORT_FILE_MAX_BASE64, "Dosya çok büyük (en fazla ~15MB)")
    .refine((v) => /^data:[^,]*;base64,/i.test(v), "Geçersiz dosya verisi")
    .refine((v) => !ACTIVE_CONTENT_MIME.test(/^data:([^;,]*)/i.exec(v)?.[1] ?? ""), "Bu dosya türü güvenlik nedeniyle yüklenemez"),
  note: z.string().max(2000).optional().default(""),
  cashAccount: z.string().trim().max(200).optional().default(""),
});

export const preparedReportInputSchema = z.object({
  id: z.string().max(100).optional(),
  date: shortText(20),
  title: shortText(300),
  detail: shortText(5000),
  presentedTo: shortText(200),
  cashAccount: shortText(200),
  signature: shortText(200),
  income: z.array(z.record(z.string(), z.unknown())).max(2000).optional().default([]),
  expense: z.array(z.record(z.string(), z.unknown())).max(2000).optional().default([]),
});

const languageSchema = z.enum(["tr", "en", "ku"]);

export const settingsInputSchema = z.object({
  company: z.string().max(200).optional().default("Maliye-Finans"),
  logo: z.string().max(1_000_000).optional().default(""),
  typography: z.record(z.string(), z.unknown()).optional().default({}),
  language: languageSchema.optional().default("tr"),
});

const pageSchema = z.enum(restrictablePages as [string, ...string[]]);

export const userCreateSchema = z.object({
  username: z.string().min(1).max(100),
  password: z.string().min(1),
  name: z.string().max(200).optional().default(""),
  roleLabel: z.string().max(200).optional().default(""),
  isAdmin: z.boolean().optional().default(false),
  // Only actually applied when the requester is themself a super admin —
  // see app/api/users/route.ts. Accepted here so the request body can carry
  // it; authorization happens at the route, not the schema.
  isSuperAdmin: z.boolean().optional().default(false),
  permissions: z.array(pageSchema).max(restrictablePages.length).optional().default([]),
});

export const userUpdateSchema = z.object({
  password: z.string().optional().default(""),
  name: z.string().max(200).optional(),
  roleLabel: z.string().max(200).optional(),
  isAdmin: z.boolean().optional().default(false),
  isSuperAdmin: z.boolean().optional().default(false),
  permissions: z.array(pageSchema).max(restrictablePages.length).optional().default([]),
});

export const profileUpdateSchema = z.object({
  name: z.string().min(1).max(200),
  avatar: z.string().max(1_000_000).optional().default(""),
  language: languageSchema.optional(),
});

export const passwordChangeSchema = z.object({
  currentPassword: z.string().min(1),
  newPassword: z.string().min(1),
});

// Ayarlar > Görüntüle (super admin only) — which other users' kasas get
// merged into this super admin's own Ana Sayfa totals.
export const dashboardScopeInputSchema = z.object({
  includedUserIds: z.array(z.number().int().positive()).max(500),
});

// GET /api/database/export produces exactly this shape; POST .../import
// validates against it. Loose on id/createdAt/updatedAt (ignored on
// import — the DB assigns fresh ones) but strict on the business fields.
// Bugünkü kayıtlar yalnız gelir/gider ve eksi olmayan tutarlıdır; eski
// biçimdeki dosyalardaki "kasa kaydı" satırları (eksi tutarlı aktarım
// tarafları dahil) içe aktarılırken convertLegacyKasaItem ile çevrilir.
const exportedRecordSchema = recordInputSchema
  .extend({
    id: z.number().optional(),
    createdAt: z.string().optional(),
    updatedAt: z.string().optional(),
    ...legacyAwareRecordFields,
  })
  .refine(legacyNegativeOnlyForKasa, legacyNegativeMessage);
const exportedArchiveSchema = z.object({
  id: z.number().optional(),
  action: z.string().max(100),
  at: z.string().optional(),
  userName: z.string().max(200),
  oldRecord: z.record(z.string(), z.unknown()),
});
const exportedNoteSchema = noteInputSchema.extend({
  id: z.number().optional(),
  createdAt: z.string().optional(),
  updatedAt: z.string().optional(),
});
const exportedReportSchema = preparedReportInputSchema.extend({
  createdAt: z.string().optional(),
});

export const databaseImportSchema = z.object({
  // İçe aktarmayı yapan süper adminin şifresi; sunucuda yeniden doğrulanır.
  confirmPassword: z.string().max(200).optional(),
  version: z.number().optional(),
  exportedAt: z.string().optional(),
  records: z.array(exportedRecordSchema).max(50_000).optional().default([]),
  archive: z.array(exportedArchiveSchema).max(50_000).optional().default([]),
  notes: z.array(exportedNoteSchema).max(20_000).optional().default([]),
  preparedReports: z.array(exportedReportSchema).max(20_000).optional().default([]),
  settings: z
    .object({
      company: z.string().max(200).optional(),
      logo: z.string().max(1_000_000).optional(),
      typography: z.record(z.string(), z.unknown()).optional(),
      language: languageSchema.optional(),
    })
    .nullable()
    .optional(),
});
