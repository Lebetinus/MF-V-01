"use client";

import { useState } from "react";
import { createPortal } from "react-dom";
import { ConfirmModal } from "../shared";
import { noWorkspaceLabel, workspaceKeyOf, workspaceOptions } from "../KasaManage";
import { tx, localizeData, noteRelationLabel } from "../../lib/i18n";
import { fxRateLabel } from "../../lib/fx";
import { loadRecordAttachment, openAttachment } from "../../lib/attachments";
import { date, money, normalizeRecord } from "../../lib/finance";
import type { CashAccountSummary, FinanceNote, KasaSection, Kind, Language, NoteRelation, NoteStatus, RecordAttachment, RecordItem } from "../../lib/types";
import { notify } from "../../lib/notify";
import { DetailTableEditor } from "./detailTable";
import { SuggestInput, TagsInput } from "./inputs";
import { ExcelAttachmentModal } from "./documents";
import { AmountInput, Money } from "../Money";

export function RecordModal({
  language,
  kind: kindProp,
  initial,
  copyFrom,
  prefillCashAccount,
  records,
  onCreateNote,
  onClose,
  onSave,
  cashAccounts,
  sections = [],
  onOpenDebt,
  onOpenConvert,
}: {
  // Kayıtlı bir gelir/gideri başka para birimine çevirme penceresini açar ("Dolara çevir"; FxConvertModal).
  onOpenConvert?: () => void;
  // Kayıtlı bir gelir/giderin borç bilgisini açar (Borca çevir / karşı kasayı değiştir / Borçtan çıkar; DebtMarkModal).
  // Verilmezse (yeni kayıt, kasa aktarımı) borç bölümü gösterilmez.
  onOpenDebt?: () => void;
  language: Language;
  kind: Kind;
  initial?: RecordItem;
  // "Benzerini kaydet": bu kaydın bilgileriyle dolu yeni kayıt açılır. Tarih bugündür; belgeler, borç/döviz bilgisi ve
  // eskiden yapıştırılmış detay tablosu kopyalanmaz (yeni kayıt sıradan bir gelir/giderdir).
  copyFrom?: RecordItem;
  prefillCashAccount?: string;
  sections?: KasaSection[];
  records: RecordItem[];
  onCreateNote: (input: Omit<FinanceNote, "id" | "createdAt" | "updatedAt" | "isArchived" | "archivedAt">) => void;
  onClose: () => void;
  onSave: (x: Omit<RecordItem, "id">, id?: number) => void;
  cashAccounts: CashAccountSummary[];
}) {
  // Yeni Gelir/Gider kaydında tür, pencerenin içinden değiştirilebilir (borç: Borç ver / Borç öde penceresi).
  const [kind, setKindState] = useState<Kind>(kindProp);
  const defaultNoteRelation: NoteRelation = kind;
  const [financeNote, setFinanceNote] = useState("");
  const [duplicateConfirmOpen, setDuplicateConfirmOpen] = useState(false);
  const [financeNoteStatus, setFinanceNoteStatus] = useState<NoteStatus>("pending");
  const [financeNoteRelation, setFinanceNoteRelation] = useState<NoteRelation>(defaultNoteRelation);
  const [financeNoteRelationDetail, setFinanceNoteRelationDetail] = useState("");
  const financeNoteStatusOptions: { id: NoteStatus; label: string }[] = [
    { id: "important", label: tx(language, "Önemli Notlar", "Important Notes", "Nîşeyên Girîng") },
    { id: "urgent", label: tx(language, "Acil Notlar", "Urgent Notes", "Nîşeyên Acîl") },
    { id: "pending", label: tx(language, "Bekleyen Notlar", "Pending Notes", "Nîşeyên Li Bendê") },
    { id: "completed", label: tx(language, "Tamamlanmış Notlar", "Completed Notes", "Nîşeyên Qediyayî") },
  ];
  const financeNoteRelationOptions: NoteRelation[] = ["none", "cash", "income", "expense", "reports", "archive", "other"];
  const financeNoteTitleOptions = [
    ...new Set(
      records
        .filter((x) => x.kind === financeNoteRelation)
        .map((x) => x.source)
        .filter(Boolean),
    ),
  ];
  const copied = copyFrom ? normalizeRecord(copyFrom) : null;
  const base = initial
    ? normalizeRecord(initial)
    : copied
    ? {
        kind,
        date: new Date().toISOString().slice(0, 10),
        source: copied.source,
        detail: copied.detail,
        note: copied.note,
        person: copied.person,
        alias: copied.alias ?? "",
        amount: copied.amount,
        currency: copied.currency,
        project: copied.project,
        tags: [...copied.tags],
        link: copied.link ?? "",
        cashAccount: copied.cashAccount,
        attachments: [],
        detailTable: [],
        detailTableLayout: { cols: [], rows: [], colAlign: [], cellAlign: {} },
      }
    : {
        kind,
        date: new Date().toISOString().slice(0, 10),
        source: "",
        detail: "",
        note: "",
        person: "",
        alias: "",
        amount: 0,
        currency: "USD",
        project: "",
        tags: [],
        link: "",
        cashAccount: prefillCashAccount ?? "",
        attachments: [],
        detailTable: [],
        detailTableLayout: { cols: [], rows: [], colAlign: [], cellAlign: {} },
      };
  // Always seed the form with the raw stored values, never the display-only
  // Kurdish demo translations — otherwise saving without touching a field
  // (or picking a translated autocomplete suggestion below) would write the
  // translated string back to the database, breaking cashAccount name
  // matching and silently corrupting data across languages.
  const [form, setForm] = useState<Omit<RecordItem, "id">>(base);
  const tone: "in" | "out" = kind === "income" ? "in" : "out";
  function switchType(next: "in" | "out") {
    const nextKind: Kind = next === "in" ? "income" : "expense";
    setKindState(nextKind);
    setFinanceNoteRelation(nextKind);
    setForm((f) => ({ ...f, kind: nextKind }));
  }
  // Eskiden yapıştırılmış detay tablosu (yalnız eski kayıtlarda) kayıt penceresi her açıldığında kapalı başlar.
  const [excelView, setExcelView] = useState<{ name: string; data: string } | null>(null);
  const [detailOpen, setDetailOpen] = useState(false);
  const previous = (field: "source" | "person" | "alias" | "project") => [
    ...new Set(
      records
        .filter((x) => field !== "source" || x.kind === kind)
        .map((x) => x[field] ?? "")
        .filter(Boolean),
    ),
  ];
  const previousTags = [...new Set(records.flatMap((x) => x.tags))];
  // Excel/Office/PDF ekleri (birden fazla olabilir) — avatar/logo ile aynı
  // desen: her dosya base64 data URL'e çevrilip form state'teki diziye
  // eklenir, kayıtla birlikte gönderilir. Sunucudaki sınırlarla aynı
  // seviyede burada da erken uyarı verilir.
  const MAX_ATTACHMENT_BYTES = 6 * 1024 * 1024;
  const MAX_ATTACHMENTS = 5;
  // Dosya okunurken (FileReader eşzamansız) Kaydet'e basılırsa belge kayda girmiyordu: okuma bitene kadar Kaydet bekletilir.
  const [readingFiles, setReadingFiles] = useState(0);
  function pickAttachments(files: FileList | null, role?: "detail") {
    if (!files || !files.length) return;
    const room = MAX_ATTACHMENTS - (form.attachments?.length ?? 0);
    if (room <= 0) {
      notify(
        tx(
          language,
          `En fazla ${MAX_ATTACHMENTS} dosya eklenebilir.`,
          `You can attach at most ${MAX_ATTACHMENTS} files.`,
          `Herî zêde ${MAX_ATTACHMENTS} pel dikarin werin pêvekirin.`,
        ),
      );
      return;
    }
    const selected = Array.from(files).slice(0, room);
    for (const file of selected) {
      if (file.size > MAX_ATTACHMENT_BYTES) {
        notify(
          tx(
            language,
            `"${file.name}" çok büyük (en fazla 6MB).`,
            `"${file.name}" is too large (max 6MB).`,
            `"${file.name}" pir mezin e (herî zêde 6MB).`,
          ),
        );
        continue;
      }
      const reader = new FileReader();
      setReadingFiles((n) => n + 1);
      reader.onerror = () => {
        setReadingFiles((n) => Math.max(0, n - 1));
        notify(tx(language, `"${file.name}" okunamadı.`, `"${file.name}" could not be read.`, `"${file.name}" nehat xwendin.`));
      };
      // Functional update — birden çok dosya aynı anda seçildiğinde her
      // FileReader kendi temposunda tamamlanır; kapalı (closure) bir
      // `form` üzerinden yazmak eş zamanlı okumalardan birini kaybettirir.
      reader.onload = () => {
        setForm((f) => ({
          ...f,
          attachments: [...(f.attachments ?? []), { name: file.name, data: String(reader.result), ...(role ? { role } : {}) }],
        }));
        setReadingFiles((n) => Math.max(0, n - 1));
      };
      reader.readAsDataURL(file);
    }
  }
  function removeAttachment(index: number) {
    setForm({ ...form, attachments: (form.attachments ?? []).filter((_, i) => i !== index) });
  }
  // "İndir" — her dosya türü için, bu uygulamadaki "Excel'e Çıkar" ile aynı,
  // kanıtlanmış yöntem: download özellikli gizli bir <a>. target="_blank"
  // kullanılmıyor; bu yüzden hiçbir popup/engelleme sorunu yaşanmıyor.
  // Kayıttan gelen ekin içeriği listede yoktur (`data` boş): önce indirilir. Yeni eklenen dosya zaten formdadır.
  async function resolveAttachment(attachment: RecordAttachment, index: number) {
    try {
      return await loadRecordAttachment(initial?.id, attachment, index);
    } catch {
      notify(tx(language, "Belge açılamadı. Lütfen tekrar deneyin.", "The document could not be opened. Please try again.", "Belge nehat vekirin. Ji kerema xwe dîsa biceribîne."));
      return null;
    }
  }
  async function showExcelAttachment(attachment: RecordAttachment, index: number) {
    const loaded = await resolveAttachment(attachment, index);
    if (loaded) setExcelView(loaded);
  }
  async function downloadAttachment(stored: RecordAttachment, index: number) {
    const attachment = await resolveAttachment(stored, index);
    if (!attachment) return;
    try {
      openAttachment(attachment, { forceDownload: true });
    } catch {
      const link = document.createElement("a");
      link.href = attachment.data;
      link.download = attachment.name;
      document.body.appendChild(link);
      link.click();
      link.remove();
    }
  }
  // Gider detay dosyaları (role "detail") kendi bölümünde, öteki dosyalar "Belgeler"de listelenir; ikisi de aynı
  // eklerde saklanır (kayıt başına en fazla 5). Gelir kaydında bölüm yalnız detay dosyası varsa görünür.
  const indexedDocs = (form.attachments ?? []).map((att, index) => ({ att, index }));
  const detailDocs = indexedDocs.filter((d) => d.att.role === "detail");
  const showDetailFiles = kind === "expense" || detailDocs.length > 0 || (form.detailTable?.length ?? 0) > 0;
  const plainDocs = showDetailFiles ? indexedDocs.filter((d) => d.att.role !== "detail") : indexedDocs;
  function commitSave() {
    if (financeNote.trim()) {
      onCreateNote({
        title: form.source.trim() || tx(language, "Mali Özel Not", "Private Finance Note", "Nîşeya Darayî ya Taybet"),
        content: financeNote.trim(),
        status: financeNoteStatus,
        relation: financeNoteRelation,
        relationDetail: financeNoteRelation === "none" ? "" : (financeNoteRelationDetail.trim() || form.source),
        assignedUserIds: [],
      });
    }
    onSave(form, initial?.id);
  }
  const rfHero = (
    <div className="wide rfHero">
      <div className="rfAmt">
        <span>{tx(language, "Tutar", "Amount", "Meblağ")}</span>
        <div>
          <i aria-hidden="true">{form.currency === "USD" ? "$" : form.currency === "EUR" ? "€" : form.currency === "TRY" ? "₺" : form.currency}</i>
          <AmountInput
            placeholder="0.00"
            value={form.amount || ""}
            onValue={(v) => setForm({ ...form, amount: Number(v) })}
            aria-label={tx(language, "Tutar", "Amount", "Meblağ")}
          />
        </div>
      </div>
      <div className="rfCur" role="group" aria-label={tx(language, "Para birimi", "Currency", "Yekeya Pere")}>
        {["USD", "EUR", "IQD", "SYP", "TRY"].map((c) => (
          <button key={c} type="button" className={form.currency === c ? "on" : ""} aria-pressed={form.currency === c} onClick={() => setForm({ ...form, currency: c })}>{c}</button>
        ))}
      </div>
    </div>
  );
  const sec = (text: string) => <div className="wide rfSec"><span>{text}</span></div>;
  // Kasa seçimi: Çalışma Alanı › Bölüm başlıkları altında gruplanır.
  const rfWsOptions = workspaceOptions(sections);
  const rfWsOf = (name: string) => {
    const a = cashAccounts.find((x) => x.name === name);
    const key = workspaceKeyOf(a?.sectionId, sections);
    return rfWsOptions.find((o) => o.key === key)?.label || noWorkspaceLabel(language);
  };
  const kasaGroups = (() => {
    const names = [...new Set([...cashAccounts.map((a) => a.name), form.cashAccount || ""].filter(Boolean))];
    const map = new Map<string, string[]>();
    for (const n of names) { const g = rfWsOf(n); map.set(g, [...(map.get(g) ?? []), n]); }
    const order = rfWsOptions.map((o) => o.label);
    return [...map.entries()]
      .sort((x, y) => (order.indexOf(x[0]) + 1 || 999) - (order.indexOf(y[0]) + 1 || 999))
      .map(([label, list]) => ({ label, names: list.sort((p, q) => p.localeCompare(q)) }));
  })();
  const toneLabel = tone === "in" ? tx(language, "Gelir", "Income", "Dahat") : tx(language, "Gider", "Expense", "Mesref");
  const rfSource = (          <label>
            <span>{kind === "income"
                ? tx(
                    language,
                    "Gelir Ana Başlığı",
                    "Income Category",
                    "Sernavê Dahatê",
                  )
                : tx(
                    language,
                    "Gider Ana Başlığı",
                    "Expense Category",
                    "Sernavê Mesrefê",
                  )} <b className="rfReq">*</b></span>
            <SuggestInput
              required
              value={form.source}
              onChange={(v) => setForm({ ...form, source: v })}
              options={previous("source")}
            />
          </label>
);
  const rfDate = (          <label>
            {tx(language, "Tarih", "Date", "Tarîx")}
            <input
              type="date"
              value={form.date}
              onChange={(e) => setForm({ ...form, date: e.target.value })}
            />
          </label>
);
  const rfPerson = (          <label>
            {tx(language, "Kişi", "Person", "Kes")}
            <SuggestInput
              value={form.person}
              onChange={(v) => setForm({ ...form, person: v })}
              options={previous("person")}
            />
          </label>
);
  const rfAlias = (          <label>
            {tx(language, "Rumuz", "Alias", "Leqeb")}
            <SuggestInput
              value={form.alias ?? ""}
              onChange={(v) => setForm({ ...form, alias: v })}
              options={previous("alias")}
            />
          </label>
);
  const rfUnit = (          <label>
            {tx(language, "Birim Adı", "Unit Name", "Navê Yekîneyê")}
            <SuggestInput
              value={form.project}
              onChange={(v) => setForm({ ...form, project: v })}
              options={previous("project")}
            />
          </label>
);
  const rfDetail = (          <label>
            {tx(language, "Detay", "Detail", "Hûragahî")}
            <input
              value={form.detail}
              onChange={(e) => setForm({ ...form, detail: e.target.value })}
            />
          </label>
);
  const rfTags = (          <label>
            {tx(language, "Etiketler", "Tags", "Etîket")}
            <TagsInput
              tags={form.tags}
              onChange={(tags) => setForm({ ...form, tags })}
              options={previousTags}
              placeholder={tx(
                language,
                "Örn: maaş, sabit, solar",
                "E.g. salary, fixed, solar",
                "Mînak: mûçe, sabît, solar",
              )}
            />
          </label>
);
  const linkValue = (form.link ?? "").trim();
  const linkHref = /^https?:\/\//i.test(linkValue) ? linkValue : linkValue ? `https://${linkValue}` : "";
  const rfLink = (
    <label>
      {tx(language, "Link", "Link", "Lînk")}
      <span className="rfLinkRow">
        <input
          type="text"
          inputMode="url"
          autoComplete="off"
          value={form.link ?? ""}
          placeholder="https://…"
          onChange={(e) => setForm({ ...form, link: e.target.value })}
        />
        {linkHref && (
          <a className="rfLinkOpen" href={linkHref} target="_blank" rel="noopener noreferrer" title={tx(language, "Bağlantıyı yeni sekmede aç", "Open the link in a new tab", "Lînkê di tabeke nû de veke")}>↗</a>
        )}
      </span>
    </label>
  );
  const rfKasa = (
            <label>
              <span>{tx(language, "Kasa", "Cash account", "Qase")} <b className="rfReq">*</b></span>
              <select
                required
                value={form.cashAccount || ""}
                onChange={(e) => setForm({ ...form, cashAccount: e.target.value })}
              >
                <option value="" disabled>
                  {tx(language, "Kasa seçin (zorunlu)", "Select a cash account (required)", "Qaseyekê hilbijêre (mecbûrî)")}
                </option>
                {kasaGroups.map((g) => (
                  <optgroup key={g.label} label={g.label}>
                    {g.names.map((name) => <option key={name} value={name}>{localizeData(name, language)}</option>)}
                  </optgroup>
                ))}
              </select>
            </label>
          );
  return (
    <div className="overlay overlayScrollThrough">
      <form
        className={`modal recordModal rf-${tone}`}
        onSubmit={(e) => {
          e.preventDefault();
          const duplicate = records.find((x) => x.id !== initial?.id && x.kind === kind && x.date === form.date && x.amount === form.amount && x.currency === form.currency && (x.cashAccount || "") === (form.cashAccount || "") && x.source === form.source);
          if (duplicate) {
            setDuplicateConfirmOpen(true);
            return;
          }
          commitSave();
        }}
      >
        <div className="modalHead rfHead">
          <span className={`rfIcon ${tone}`} aria-hidden="true">{tone === "in" ? "↗" : "↘"}</span>
          <div className="rfTitle">
            <h2>
              {initial
                ? tx(language, "Kaydı Düzenle", "Edit Record", "Qeydê Biguherîne")
                : copyFrom
                ? `${tx(language, "Benzerini kaydet", "Save a similar record", "Yeke wek vê tomar bike")} · ${toneLabel}`
                : `${toneLabel} ${tx(language, "ekle", "add", "zêde bike")}`}
            </h2>
            <p>
              {initial
                ? tx(language, "Eski hali otomatik olarak Arşiv bölümünde saklanacaktır.", "The previous version will be stored automatically in Archive.", "Rewşa berê dê bixweber di Arşîvê de were parastin.")
                : copyFrom
                ? tx(
                    language,
                    `Bilgiler ${date(copyFrom.date, language)} tarihli “${copyFrom.source}” kaydından kopyalandı. Tarih bugün; belgeler kopyalanmaz. Kaydettiğinizde yeni bir kayıt oluşur, eski kayıt değişmez.`,
                    `Details copied from “${copyFrom.source}” dated ${date(copyFrom.date, language)}. The date is today; documents are not copied. Saving creates a new record; the original is unchanged.`,
                    `Agahî ji tomara “${copyFrom.source}” (${date(copyFrom.date, language)}) hatin kopîkirin. Dîrok îro ye; belge nayên kopîkirin.`,
                  )
                : tx(language, "Daha önce kullanılan bilgiler alanlarda öneri olarak görünür.", "Previously used information appears as suggestions.", "Agahiyên berê hatine bikaranîn wek pêşniyar xuya dibin.")}
            </p>
          </div>
          {!initial && (
            <div className="rfType" role="tablist" aria-label={tx(language, "Kayıt türü", "Record type", "Cureyê qeydê")}>
              {([["in", tx(language, "Gelir", "Income", "Dahat")], ["out", tx(language, "Gider", "Expense", "Mesref")]] as const).map(([id, label]) => (
                <button key={id} type="button" role="tab" aria-selected={tone === id} className={`${id}${tone === id ? " on" : ""}`} onClick={() => switchType(id)}>{label}</button>
              ))}
            </div>
          )}
          <button type="button" className="rfClose" onClick={onClose} aria-label={tx(language, "Kapat", "Close", "Bigire")}>
            ×
          </button>
        </div>
        <div className="formGrid">
          {rfHero}
          {sec(tx(language, "NEREYE", "WHERE", "KU"))}
          {rfKasa}
          {rfDate}
          {sec(tx(language, "NE İÇİN", "WHAT FOR", "BI ÇI"))}
          {rfSource}
          {rfPerson}
          {rfAlias}
          {rfUnit}
          {rfDetail}
          {rfTags}
          {rfLink}
          {initial && onOpenDebt && (
            <>
              {sec(tx(language, "BORÇ", "DEBT", "DEYN"))}
              <div className="wide rfDebt">
                <span>
                  {initial.debtRole
                    ? `${initial.debtRole === "lent" || initial.debtRole === "repay" ? "→" : "←"} ${localizeData(initial.debtParty || initial.source, language)}${initial.debtCashAccountId == null ? ` · ${tx(language, "sistem dışı", "outside", "derveyî")}` : ""}`
                    : tx(language, "Bu kayıt borç değil.", "This record is not a debt.", "Ev qeyd ne deyn e.")}
                  {initial.debtRole && <small>{tx(language, "Tutar, kasa ve para birimi borç kaydında değiştirilemez.", "Amount, kasa and currency cannot be changed on a debt record.", "Meblağ, qase û diravê di qeyda deynê de nayên guhertin.")}</small>}
                </span>
                <button type="button" className="light compact" onClick={onOpenDebt}>
                  ⇄ {initial.debtRole
                    ? tx(language, "Borç bilgisini değiştir", "Change debt details", "Agahiya deynê biguherîne")
                    : kind === "expense"
                      ? tx(language, "Borca çevir", "Mark as debt", "Bike deyn")
                      : tx(language, "Borç tahsilatı olarak işaretle", "Mark as debt collection", "Wek standina deynê nîşan bike")}
                </button>
              </div>
            </>
          )}
          {initial && onOpenConvert && (initial.currency !== "USD" || initial.originalCurrency) && (
            <>
              {sec(tx(language, "KUR", "CURRENCY", "KUR"))}
              <div className="wide rfDebt rfFx">
                <span>
                  {initial.originalCurrency && initial.originalAmount != null
                    ? <>⇆ <Money v={initial.originalAmount} c={initial.originalCurrency} /> → <Money v={initial.amount} c={initial.currency} />{initial.fxRate != null ? ` · ${fxRateLabel(initial.originalCurrency, initial.currency, initial.fxRate)}` : ""}</>
                    : tx(language, `Bu kayıt ${initial.currency} cinsinden.`, `This record is in ${initial.currency}.`, `Ev qeyd bi ${initial.currency} e.`)}
                  <small>{tx(language, "Çevirince ilk tutar ve kur kayıtta bilgi olarak kalır.", "The original amount and the rate stay on the record.", "Meblağa destpêkê û kur wek agahî dimînin.")}</small>
                </span>
                <button type="button" className="light compact" onClick={onOpenConvert}>
                  ⇆ {initial.originalCurrency ? tx(language, "Çevirmeyi gör / geri al", "View / undo conversion", "Guhertinê bibîne") : tx(language, "Dolara çevir", "Convert to dollars", "Bike dolar")}
                </button>
              </div>
            </>
          )}
          {sec(tx(language, "EK BİLGİ", "EXTRA", "ZÊDE"))}
          <label className="wide">
            {tx(language, "Belgeler", "Documents", "Belge")}
            <div className="rfDrop">
              <b aria-hidden="true">⇪</b>
              <span>{tx(language, "Dosyayı sürükleyip bırakın veya ", "Drag a file here or ", "Pelê bikişîne vir an ")}<u>{tx(language, "bilgisayardan seçin", "browse", "hilbijêre")}</u></span>
              <small>{tx(language, "Excel, Office, PDF · gider detaylarıyla birlikte en fazla 5 dosya · her biri 6 MB", "Excel, Office, PDF · up to 5 files including expense details · 6 MB each", "Excel, Office, PDF · heta 5 pel · her yek 6 MB")}</small>
              <input
                type="file"
                multiple
                accept=".xlsx,.xls,.csv,.doc,.docx,.ppt,.pptx,.pdf"
                disabled={(form.attachments?.length ?? 0) >= MAX_ATTACHMENTS}
                onChange={(e) => {
                  pickAttachments(e.target.files);
                  e.target.value = "";
                }}
              />
            </div>
            {plainDocs.length > 0 && (
              <ul className="attachmentList">
                {plainDocs.map(({ att, index }) => (
                  <li key={`${att.name}-${index}`}>
                    <small className="attachmentFieldName">{att.name}</small>
                    {/\.(xlsx|xlsm)$/i.test(att.name) && (
                      <button type="button" className="light compact" onClick={() => void showExcelAttachment(att, index)}>
                        ▦ {tx(language, "Excel Detayı", "Excel Detail", "Hûrguliyên Excelê")}
                      </button>
                    )}
                    <button
                      type="button"
                      className="light compact"
                      onClick={() => void downloadAttachment(att, index)}
                    >
                      ⇩ {tx(language, "İndir", "Download", "Daxîne")}
                    </button>
                    <button
                      type="button"
                      className="light compact"
                      onClick={() => removeAttachment(index)}
                    >
                      {tx(language, "Kaldır", "Remove", "Rake")}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </label>
          {excelView && createPortal(<ExcelAttachmentModal language={language} attachment={excelView} onClose={() => setExcelView(null)} />, document.body)}
          {showDetailFiles && (
            <div className="wide detailFilesBox">
              <div className="detailFilesHead">
                <b>▦ {tx(language, "Gider Detayları", "Expense Details", "Hûrguliyên Mesrefê")}</b>
                <small>{tx(language, "Gider detaylarını Excel ya da başka bir dosya olarak ekleyin. Dosya olduğu gibi saklanır; kontrol etmek isteyen açar ya da indirir.", "Add the expense details as an Excel or any other file. The file is kept as it is; anyone checking can open or download it.", "Hûrguliyên mesrefê wekî pelê Excel an pelekî din zêde bikin. Pel wekî xwe tê parastin.")}</small>
              </div>
              <div className="rfDrop">
                <b aria-hidden="true">＋</b>
                <span>{tx(language, "Gider detaylarını ekle: dosyayı sürükleyip bırakın veya ", "Add expense details: drag a file here or ", "Hûrguliyan zêde bike: pelê bikişîne vir an ")}<u>{tx(language, "bilgisayardan seçin", "browse", "hilbijêre")}</u></span>
                <small>{tx(language, "Excel, PDF, Word, resim… · her biri 6 MB", "Excel, PDF, Word, images… · 6 MB each", "Excel, PDF, Word, wêne… · her yek 6 MB")}</small>
                <input
                  type="file"
                  multiple
                  aria-label={tx(language, "Gider detaylarını ekle", "Add expense details", "Hûrguliyên mesrefê zêde bike")}
                  disabled={(form.attachments?.length ?? 0) >= MAX_ATTACHMENTS}
                  onChange={(e) => {
                    pickAttachments(e.target.files, "detail");
                    e.target.value = "";
                  }}
                />
              </div>
              {detailDocs.length > 0 && (
                <ul className="attachmentList">
                  {detailDocs.map(({ att, index }) => (
                    <li key={`${att.name}-${index}`}>
                      <small className="attachmentFieldName">{att.name}</small>
                      {/\.(xlsx|xlsm)$/i.test(att.name) && (
                        <button type="button" className="light compact" onClick={() => void showExcelAttachment(att, index)}>
                          ▦ {tx(language, "Aç", "Open", "Veke")}
                        </button>
                      )}
                      <button type="button" className="light compact" onClick={() => void downloadAttachment(att, index)}>
                        ⇩ {tx(language, "İndir", "Download", "Daxîne")}
                      </button>
                      <button type="button" className="light compact" onClick={() => removeAttachment(index)}>
                        {tx(language, "Kaldır", "Remove", "Rake")}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              {(form.detailTable?.length ?? 0) > 0 && (
                <details className="detailTableBox" open={detailOpen} onToggle={(e) => setDetailOpen(e.currentTarget.open)}>
                  <summary>
                    {tx(language, "Önceden yapıştırılmış detay tablosu", "Previously pasted detail table", "Tabloya hûrguliyan a berê")}
                    <em>{form.detailTable!.length} {tx(language, "satır", "rows", "rêz")}</em>
                  </summary>
                  <div className="detailTableBody">
                    <DetailTableEditor
                      language={language}
                      table={form.detailTable ?? []}
                      layout={form.detailTableLayout ?? { cols: [], rows: [] }}
                      onChange={(table, layout) => setForm((f) => ({ ...f, detailTable: table, detailTableLayout: layout }))}
                    />
                    <div className="detailActions">
                      <button
                        type="button"
                        className="light compact"
                        onClick={() => setForm((f) => ({ ...f, detailTable: [], detailTableLayout: { cols: [], rows: [], colAlign: [], cellAlign: {} } }))}
                      >
                        {tx(language, "Tabloyu kaldır", "Remove the table", "Tabloyê rake")}
                      </button>
                    </div>
                  </div>
                </details>
              )}
            </div>
          )}
          <div className="wide notesRow">
            <label>
              {tx(language, "Not", "Note", "Nîşe")}
              <textarea
                rows={3}
                value={form.note}
                onChange={(e) => setForm({ ...form, note: e.target.value })}
              />
            </label>
            <label>
              {tx(language, "Mali Özel Not", "Private Finance Note", "Nîşeya Darayî ya Taybet")}
              <textarea
                rows={3}
                value={financeNote}
                onChange={(e) => setFinanceNote(e.target.value)}
                placeholder={tx(
                  language,
                  "Bu kayıtla ilişkili mali özel not…",
                  "A private finance note linked to this record…",
                  "Nîşeyeke darayî ya taybet a girêdayî vê qeydê…",
                )}
              />
            </label>
          </div>
          {financeNote.trim() && (
            <div className="wide notesRow noteExpand">
              <label>
                {tx(language, "Not Durumu", "Note Status", "Rewşa Nîşeyê")}
                <select
                  value={financeNoteStatus}
                  onChange={(e) => setFinanceNoteStatus(e.target.value as NoteStatus)}
                >
                  {financeNoteStatusOptions.map((option) => (
                    <option key={option.id} value={option.id}>
                      {option.label}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                {tx(language, "İlişkili Bölüm", "Linked Section", "Beşa Girêdayî")}
                <select
                  value={financeNoteRelation}
                  onChange={(e) => {
                    setFinanceNoteRelation(e.target.value as NoteRelation);
                    setFinanceNoteRelationDetail("");
                  }}
                >
                  {financeNoteRelationOptions.map((option) => (
                    <option key={option} value={option}>
                      {noteRelationLabel(option, language)}
                    </option>
                  ))}
                </select>
              </label>
              <label className="wide">
                {tx(language, "İlişkili Başlık", "Linked Title", "Sernavê Girêdayî")}
                <SuggestInput
                  disabled={financeNoteRelation === "none"}
                  value={financeNoteRelationDetail}
                  onChange={setFinanceNoteRelationDetail}
                  options={financeNoteTitleOptions}
                  placeholder={
                    financeNoteRelation === "none"
                      ? ""
                      : form.source ||
                        tx(language, "Başlık seçin veya yazın", "Choose or type a title", "Sernav hilbijêre an binivîse")
                  }
                />
              </label>
            </div>
          )}
        </div>
        <div className="modalActions">
          <button type="button" className="light" onClick={onClose}>
            {tx(language, "Vazgeç", "Cancel", "Betal")}
          </button>
          <button className={`primary rfSave ${tone}`} disabled={readingFiles > 0} title={readingFiles > 0 ? tx(language, "Dosya okunuyor, lütfen bekleyin", "Reading file, please wait", "Pel tê xwendin, ji kerema xwe bisekine") : undefined}>
            {readingFiles > 0
              ? tx(language, "⏳ Dosya yükleniyor…", "⏳ Loading file…", "⏳ Pel tê barkirin…")
              : initial
              ? tx(
                  language,
                  "Değişiklikleri Kaydet",
                  "Save Changes",
                  "Guherînan Tomar Bike",
                )
              : `${toneLabel} ${tx(language, "kaydet", "save", "tomar bike")}`}
          </button>
        </div>
      </form>
      {duplicateConfirmOpen && (
        <ConfirmModal
          language={language}
          message={tx(
            language,
            `Aynı tarih ve tutarla benzer bir kayıt bulundu (${form.date} · ${money(form.amount, form.currency)}). Bu kaydı yine de eklemek istediğinizden emin misiniz?`,
            `A similar record exists with the same date and amount (${form.date} · ${money(form.amount, form.currency)}). Save anyway?`,
            `Qeydek mîna vê bi heman tarîx û meblağê heye. Dîsa tomar bike?`,
          )}
          onClose={() => setDuplicateConfirmOpen(false)}
          onConfirm={() => {
            setDuplicateConfirmOpen(false);
            commitSave();
          }}
        />
      )}
    </div>
  );
}
