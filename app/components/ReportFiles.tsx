"use client";

import { useEffect, useMemo, useState } from "react";
import { date } from "../lib/finance";
import { localizeData, tx } from "../lib/i18n";
import { openAttachment } from "../lib/attachments";
import { notify } from "../lib/notify";
import type { CashAccountSummary, Language } from "../lib/types";
import { DeleteConfirmModal } from "./shared";
import { ExcelAttachmentModal } from "./records/documents";

// Rapor > Rapor Yükle: Excel raporu içeriği okunmadan, dosyanın kendisi olarak saklanır (app/api/report-files).
// Listeden açılır (Excel önizlemesi) ya da indirilir. Kasa seçimi isteğe bağlıdır: kasaya bağlı dosyayı yalnız o
// kasayı görebilenler görür.
type ReportFile = { id: number; createdAt: string; title: string; fileName: string; size: number; note: string; cashAccount: string; uploadedBy: string };

const MAX_BYTES = 15 * 1024 * 1024;
const ACCEPT = ".xlsx,.xlsm,.xls,.csv";
const isExcelName = (name: string) => /\.(xlsx|xlsm|xls|csv)$/i.test(name);
// Önizleme yalnız .xlsx / .xlsm için (eski .xls ve .csv indirilir).
const canPreview = (name: string) => /\.(xlsx|xlsm)$/i.test(name);
const withoutExt = (name: string) => name.replace(/\.[^.]+$/, "");

function fileSize(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / 1024 / 1024).toLocaleString("tr-TR", { maximumFractionDigits: 1 })} MB`;
  return `${Math.max(1, Math.round(bytes / 1024)).toLocaleString("tr-TR")} KB`;
}

function readDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ""));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

export function ReportFiles({
  language,
  cashAccounts,
  checkPassword,
  readOnly,
}: {
  language: Language;
  cashAccounts: CashAccountSummary[];
  checkPassword: (password: string) => Promise<boolean>;
  readOnly?: boolean;
}) {
  const [files, setFiles] = useState<ReportFile[] | null>(null);
  const [uploadOpen, setUploadOpen] = useState(false);
  const [preview, setPreview] = useState<{ name: string; data: string } | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<ReportFile | null>(null);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [query, setQuery] = useState("");

  const load = () =>
    fetch("/api/report-files")
      .then((r) => (r.ok ? r.json() : { reportFiles: [] }))
      .then((d: { reportFiles: ReportFile[] }) => setFiles(d.reportFiles))
      .catch(() => setFiles([]));
  useEffect(() => {
    void load();
  }, []);

  const shown = useMemo(() => {
    const q = query.trim().toLocaleLowerCase("tr-TR");
    if (!q || !files) return files ?? [];
    return files.filter((f) => [f.title, f.fileName, f.cashAccount, f.note, f.uploadedBy].join(" ").toLocaleLowerCase("tr-TR").includes(q));
  }, [files, query]);

  async function fetchFile(f: ReportFile): Promise<{ name: string; data: string } | null> {
    setBusyId(f.id);
    try {
      const response = await fetch(`/api/report-files/${f.id}`);
      if (!response.ok) throw new Error(String(response.status));
      const body = (await response.json()) as { reportFile: { fileName: string; data: string } };
      return { name: body.reportFile.fileName, data: body.reportFile.data };
    } catch {
      notify(tx(language, "Dosya alınamadı. Lütfen tekrar deneyin.", "The file could not be loaded. Please try again.", "Pel nehat standin."));
      return null;
    } finally {
      setBusyId(null);
    }
  }

  async function openFile(f: ReportFile) {
    const file = await fetchFile(f);
    if (!file) return;
    if (canPreview(f.fileName)) setPreview(file);
    else openAttachment(file, { forceDownload: true });
  }

  async function downloadFile(f: ReportFile) {
    const file = await fetchFile(f);
    if (file) openAttachment(file, { forceDownload: true });
  }

  async function remove(f: ReportFile, reason: string) {
    const response = await fetch(`/api/report-files/${f.id}?reason=${encodeURIComponent(reason)}`, { method: "DELETE" });
    if (!response.ok) {
      notify(tx(language, "Dosya silinemedi.", "The file could not be deleted.", "Pel nehat jêbirin."));
      return;
    }
    setFiles((current) => (current ?? []).filter((x) => x.id !== f.id));
    notify(tx(language, "Dosya silindi.", "File deleted.", "Pel hat jêbirin."), "success");
  }

  return (
    <div className="reportFiles">
      <div className="reportFilesBar">
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={tx(language, "Başlık, dosya, kasa veya not ara", "Search title, file, kasa or note", "Lêgerîn")}
          aria-label={tx(language, "Ara", "Search", "Lêgerîn")}
        />
        {!readOnly && (
          <button type="button" className="primary" onClick={() => setUploadOpen(true)}>⇧ {tx(language, "Excel Yükle", "Upload Excel", "Excel Barke")}</button>
        )}
      </div>
      {files === null ? (
        <p className="reportFilesEmpty">{tx(language, "Yükleniyor…", "Loading…", "Tê barkirin…")}</p>
      ) : shown.length === 0 ? (
        <p className="reportFilesEmpty">
          {files.length === 0
            ? tx(language, "Henüz yüklenmiş rapor dosyası yok. “Excel Yükle” ile ekleyin.", "No report files yet. Add one with “Upload Excel”.", "Hêj pela raporê tune.")
            : tx(language, "Aramaya uyan dosya yok.", "No file matches the search.", "Tu pel li gorî lêgerînê tune.")}
        </p>
      ) : (
        <ul className="reportFileList">
          {shown.map((f) => (
            <li key={f.id}>
              <button type="button" className="reportFileOpen" onClick={() => void openFile(f)} disabled={busyId === f.id} title={canPreview(f.fileName) ? tx(language, "Dosyayı aç", "Open the file", "Pelê veke") : tx(language, "Dosyayı indir", "Download the file", "Pelê daxe")}>
                <i aria-hidden="true">▦</i>
                <span>
                  <b>{f.title}</b>
                  <small>{f.fileName} · {fileSize(f.size)}</small>
                </span>
              </button>
              <div className="reportFileMeta">
                {f.cashAccount ? <span className="reportFileKasa">{localizeData(f.cashAccount, language)}</span> : <span className="reportFileKasa none">{tx(language, "Kasasız", "No kasa", "Bê qase")}</span>}
                <small>{date(f.createdAt.slice(0, 10), language)}{f.uploadedBy ? ` · ${f.uploadedBy}` : ""}</small>
                {f.note && <small className="reportFileNote">{f.note}</small>}
              </div>
              <div className="reportFileActions">
                {canPreview(f.fileName) && (
                  <button type="button" className="light compact" onClick={() => void openFile(f)} disabled={busyId === f.id}>{tx(language, "Aç", "Open", "Veke")}</button>
                )}
                <button type="button" className="light compact" onClick={() => void downloadFile(f)} disabled={busyId === f.id}>⇩ {tx(language, "İndir", "Download", "Daxe")}</button>
                {!readOnly && (
                  <button type="button" className="light compact danger" onClick={() => setDeleteTarget(f)} aria-label={tx(language, "Sil", "Delete", "Jê bibe")}>{tx(language, "Sil", "Delete", "Jê bibe")}</button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
      {uploadOpen && (
        <ReportFileUploadModal
          language={language}
          cashAccounts={cashAccounts}
          onClose={() => setUploadOpen(false)}
          onDone={(f) => {
            setFiles((current) => [f, ...(current ?? [])]);
            setUploadOpen(false);
          }}
        />
      )}
      {preview && <ExcelAttachmentModal language={language} attachment={preview} onClose={() => setPreview(null)} />}
      {deleteTarget && (
        <DeleteConfirmModal
          language={language}
          itemLabel={`${deleteTarget.title} (${deleteTarget.fileName})`}
          checkPassword={checkPassword}
          onClose={() => setDeleteTarget(null)}
          onConfirm={(reason) => {
            const target = deleteTarget;
            setDeleteTarget(null);
            void remove(target, reason);
          }}
        />
      )}
    </div>
  );
}

function ReportFileUploadModal({
  language,
  cashAccounts,
  onClose,
  onDone,
}: {
  language: Language;
  cashAccounts: CashAccountSummary[];
  onClose: () => void;
  onDone: (file: ReportFile) => void;
}) {
  const [file, setFile] = useState<File | null>(null);
  const [title, setTitle] = useState("");
  const [kasa, setKasa] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  const kasaNames = useMemo(() => [...new Set(cashAccounts.map((a) => a.name))].sort((a, b) => a.localeCompare(b, "tr")), [cashAccounts]);

  function pick(f: File | undefined) {
    setError("");
    if (!f) return;
    if (!isExcelName(f.name)) {
      setFile(null);
      setError(tx(language, "Yalnız Excel dosyası yüklenebilir (.xlsx, .xls, .xlsm, .csv).", "Only Excel files can be uploaded (.xlsx, .xls, .xlsm, .csv).", "Tenê pelên Excel."));
      return;
    }
    if (f.size > MAX_BYTES) {
      setFile(null);
      setError(tx(language, "Dosya çok büyük (en fazla 15 MB).", "The file is too large (15 MB at most).", "Pel pir mezin e (herî zêde 15 MB)."));
      return;
    }
    setFile(f);
    if (!title.trim()) setTitle(withoutExt(f.name));
  }

  async function submit() {
    if (!file || !title.trim() || busy) return;
    setBusy(true);
    setError("");
    try {
      const data = await readDataUrl(file);
      const response = await fetch("/api/report-files", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: title.trim(), fileName: file.name, data, note, cashAccount: kasa }),
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) {
        setError(body.error && body.error !== "Validation failed" ? body.error : body.issues?.[0]?.message || tx(language, "Dosya yüklenemedi.", "The file could not be uploaded.", "Pel nehat barkirin."));
        return;
      }
      notify(tx(language, "Rapor dosyası yüklendi.", "Report file uploaded.", "Pela raporê hat barkirin."), "success");
      onDone(body.reportFile as ReportFile);
    } catch {
      setError(tx(language, "Dosya yüklenemedi.", "The file could not be uploaded.", "Pel nehat barkirin."));
    } finally {
      setBusy(false);
    }
  }

  const heading = tx(language, "Excel raporu yükle", "Upload an Excel report", "Rapora Excel barke");
  return (
    <div className="overlay">
      <div className="modal reportFileModal" role="dialog" aria-label={heading} onClick={(e) => e.stopPropagation()}>
        <div className="modalHead">
          <div>
            <h2>{heading}</h2>
            <p>{tx(language, "Dosya olduğu gibi saklanır; içi kayıtlara aktarılmaz. Sonra listeden açılabilir ya da indirilebilir.", "The file is stored as it is; its contents are not turned into records. It can be opened or downloaded from the list later.", "Pel wekî xwe tê parastin; naveroka wê nabe qeyd.")}</p>
          </div>
          <button type="button" onClick={onClose} aria-label={tx(language, "Kapat", "Close", "Bigire")}>×</button>
        </div>
        <div className="formGrid">
          <label className="wide">
            {tx(language, "Excel dosyası", "Excel file", "Pela Excel")}
            <input type="file" accept={ACCEPT} onChange={(e) => pick(e.target.files?.[0])} />
            {file && <small className="debtHint">{file.name} · {fileSize(file.size)}</small>}
          </label>
          <label className="wide">
            {tx(language, "Başlık", "Title", "Sernav")}
            <input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} placeholder={tx(language, "Örn. Ekim 2026 raporu", "e.g. October 2026 report", "Mînak: rapora Cotmeh 2026")} />
          </label>
          <label className="wide">
            {tx(language, "Kasa (isteğe bağlı)", "Kasa (optional)", "Qase (bijarte)")}
            <select value={kasa} onChange={(e) => setKasa(e.target.value)}>
              <option value="">{tx(language, "Kasaya bağlı değil", "Not tied to a kasa", "Ne girêdayî qaseyê")}</option>
              {kasaNames.map((n) => <option key={n} value={n}>{localizeData(n, language)}</option>)}
            </select>
            <small className="debtHint">{tx(language, "Kasa seçilirse dosyayı yalnız o kasayı görebilenler görür.", "If a kasa is chosen, only people who can see that kasa see the file.", "Heke qase were hilbijartin, tenê yên ku wê qaseyê dibînin pelê dibînin.")}</small>
          </label>
          <label className="wide">
            {tx(language, "Not", "Note", "Nîşe")}
            <textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} maxLength={2000} />
          </label>
        </div>
        {error && <small className="formWarning">{error}</small>}
        <div className="modalActions">
          <button type="button" className="light" onClick={onClose}>{tx(language, "Vazgeç", "Cancel", "Betal")}</button>
          <button type="button" className="primary" disabled={!file || !title.trim() || busy} onClick={() => void submit()}>
            {busy ? tx(language, "Yükleniyor…", "Uploading…", "Tê barkirin…") : tx(language, "Yükle", "Upload", "Barke")}
          </button>
        </div>
      </div>
    </div>
  );
}
