"use client";

import { useMemo, useState, type MouseEvent as ReactMouseEvent } from "react";
import { PersonChip, Title } from "./shared";
import { TableTools } from "./TableTools";
import { RecordCommentsModal } from "./Comments";
import { DetailTableModal } from "./records/detailTable";
import { RecordViewPanel } from "./records/RecordViewPanel";
import { tx, localizeData } from "../lib/i18n";
import { combineByCurrency, date, money, moneyBreakdown } from "../lib/finance";
import { isDebtLeg } from "../lib/debts";
import type { CashAccountSummary, Kind, Language, RecordItem } from "../lib/types";

// Tüm Kasa Hareketleri: kullanıcının görebildiği tüm kasalardaki gelir ve gider kayıtları tek bir tabloda, en yeni önce.
// Kasalara tek tek girmeden son işlemleri izlemek içindir. Veri zaten yetkiye göre süzülmüş gelir (bkz. /api/records);
// burada ek yetki mantığı yoktur, yalnızca süzme ve sıralama yapılır.

type Period = "today" | "7d" | "30d" | "thisMonth" | "lastMonth" | "all" | "custom";
type SortMode = "date" | "added";

const PAGE_SIZE = 100;

// Tarayıcının yerel gününe göre YYYY-AA-GG (kayıt tarihleri de bu biçimde).
function isoDay(d: Date) {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function periodRange(period: Period, customFrom: string, customTo: string): { from: string; to: string } {
  const now = new Date();
  const today = isoDay(now);
  const daysAgo = (n: number) => isoDay(new Date(now.getFullYear(), now.getMonth(), now.getDate() - n));
  switch (period) {
    case "today":
      return { from: today, to: today };
    case "7d":
      return { from: daysAgo(6), to: today };
    case "30d":
      return { from: daysAgo(29), to: today };
    case "thisMonth":
      return { from: isoDay(new Date(now.getFullYear(), now.getMonth(), 1)), to: today };
    case "lastMonth":
      return {
        from: isoDay(new Date(now.getFullYear(), now.getMonth() - 1, 1)),
        to: isoDay(new Date(now.getFullYear(), now.getMonth(), 0)),
      };
    case "custom":
      return { from: customFrom, to: customTo };
    default:
      return { from: "", to: "" };
  }
}

export function RecentMovements({
  language,
  records,
  cashAccounts,
  canEditKind,
  onEdit,
  onCommentsRead,
}: {
  language: Language;
  records: RecordItem[];
  cashAccounts: CashAccountSummary[];
  canEditKind: (kind: Kind) => boolean;
  onEdit: (item: RecordItem) => void;
  onCommentsRead?: () => void;
}) {
  const [period, setPeriod] = useState<Period>("30d");
  const [customFrom, setCustomFrom] = useState("");
  const [customTo, setCustomTo] = useState("");
  const [kasa, setKasa] = useState("");
  const [kind, setKind] = useState<"" | Kind>("");
  const [currency, setCurrency] = useState("");
  const [search, setSearch] = useState("");
  const [sortMode, setSortMode] = useState<SortMode>("date");
  const [limit, setLimit] = useState(PAGE_SIZE);
  const [viewTarget, setViewTarget] = useState<RecordItem | null>(null);
  const [commentTarget, setCommentTarget] = useState<RecordItem | null>(null);
  const [detailViewTarget, setDetailViewTarget] = useState<RecordItem | null>(null);

  const kasaOptions = useMemo(
    () =>
      [...new Set([...cashAccounts.map((a) => a.name), ...records.map((x) => x.cashAccount)].filter(Boolean))].sort((a, b) =>
        a.localeCompare(b, "tr"),
      ),
    [cashAccounts, records],
  );
  const currencyOptions = useMemo(() => [...new Set(records.map((x) => x.currency).filter(Boolean))].sort(), [records]);

  const { from, to } = periodRange(period, customFrom, customTo);
  const needle = search.trim().toLocaleLowerCase("tr");

  const rows = useMemo(() => {
    const list = records.filter((x) => {
      if (from && x.date < from) return false;
      if (to && x.date > to) return false;
      if (kasa && x.cashAccount !== kasa) return false;
      if (kind && x.kind !== kind) return false;
      if (currency && x.currency !== currency) return false;
      if (needle) {
        const hay = [x.source, x.subject ?? "", x.person, x.detail, x.note, x.cashAccount, x.project, ...(x.tags ?? [])]
          .join(" ")
          .toLocaleLowerCase("tr");
        if (!hay.includes(needle)) return false;
      }
      return true;
    });
    return sortMode === "added"
      ? list.sort((a, b) => b.id - a.id)
      : list.sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id);
  }, [records, from, to, kasa, kind, currency, needle, sortMode]);

  const incomeRows = rows.filter((x) => x.kind === "income" && !isDebtLeg(x));
  const expenseRows = rows.filter((x) => x.kind === "expense" && !isDebtLeg(x));
  const kasaCount = new Set(rows.map((x) => x.cashAccount)).size;
  const shown = rows.slice(0, limit);
  const activeFilters = [period !== "30d", kasa, kind, currency, needle].filter(Boolean).length;

  // Filtre değişince liste yeniden ilk 100 kayıttan başlar.
  const resetLimit = () => setLimit(PAGE_SIZE);
  function clearFilters() {
    setPeriod("30d");
    setCustomFrom("");
    setCustomTo("");
    setKasa("");
    setKind("");
    setCurrency("");
    setSearch("");
    resetLimit();
  }

  const periodLabels: [Period, string][] = [
    ["today", tx(language, "Bugün", "Today", "Îro")],
    ["7d", tx(language, "Son 7 gün", "Last 7 days", "7 rojên dawî")],
    ["30d", tx(language, "Son 30 gün", "Last 30 days", "30 rojên dawî")],
    ["thisMonth", tx(language, "Bu ay", "This month", "Vê mehê")],
    ["lastMonth", tx(language, "Geçen ay", "Last month", "Meha borî")],
    ["all", tx(language, "Tümü", "All", "Hemû")],
    ["custom", tx(language, "Tarih aralığı", "Date range", "Navbera tarîxan")],
  ];

  const openRow = (e: ReactMouseEvent<HTMLTableRowElement>, x: RecordItem) => {
    const target = e.target as HTMLElement;
    if (target.closest("button, a, input, select, textarea, label")) return;
    if (window.getSelection()?.toString()) return;
    if (e.ctrlKey || e.metaKey || e.shiftKey || e.currentTarget.querySelector("td[data-calc-sel]")) return;
    setViewTarget(x);
  };

  return (
    <div className="panel recentMovements">
      <div className="toolbar">
        <Title
          title={tx(language, "Tüm Kasa Hareketleri", "All Cash Movements", "Hemû Tevgerên Qaseyan")}
          inline
          sub={tx(
            language,
            "Tüm kasalardaki gelir ve giderler tek tabloda, en yeni önce",
            "Income and expenses from every cash account in one table, newest first",
            "Dahat û mesrefên hemû qaseyan di yek tabloyê de, ya herî nû pêşî",
          )}
        />
      </div>

      <div className="recentPeriods" role="group" aria-label={tx(language, "Tarih", "Date", "Tarîx")}>
        {periodLabels.map(([id, label]) => (
          <button
            key={id}
            type="button"
            className={period === id ? "active" : ""}
            aria-pressed={period === id}
            onClick={() => {
              setPeriod(id);
              resetLimit();
            }}
          >
            {label}
          </button>
        ))}
      </div>

      <div className="filterPanel recentFilters">
        {period === "custom" && (
          <>
            <label>
              {tx(language, "Başlangıç Tarihi", "From Date", "Ji Tarîxê")}
              <input type="date" value={customFrom} onChange={(e) => { setCustomFrom(e.target.value); resetLimit(); }} />
            </label>
            <label>
              {tx(language, "Bitiş Tarihi", "To Date", "Heta Tarîxê")}
              <input type="date" value={customTo} onChange={(e) => { setCustomTo(e.target.value); resetLimit(); }} />
            </label>
          </>
        )}
        <label>
          {tx(language, "Kasa", "Cash account", "Qase")}
          <select value={kasa} onChange={(e) => { setKasa(e.target.value); resetLimit(); }}>
            <option value="">{tx(language, "Tüm kasalar", "All cash accounts", "Hemû qase")}</option>
            {kasaOptions.map((name) => (
              <option key={name} value={name}>
                {localizeData(name, language)}
              </option>
            ))}
          </select>
        </label>
        <label>
          {tx(language, "Tür", "Type", "Cure")}
          <select value={kind} onChange={(e) => { setKind(e.target.value as "" | Kind); resetLimit(); }}>
            <option value="">{tx(language, "Gelir ve gider", "Income and expenses", "Dahat û mesref")}</option>
            <option value="income">{tx(language, "Yalnız gelir", "Income only", "Tenê dahat")}</option>
            <option value="expense">{tx(language, "Yalnız gider", "Expenses only", "Tenê mesref")}</option>
          </select>
        </label>
        <label>
          {tx(language, "Para birimi", "Currency", "Dirav")}
          <select value={currency} onChange={(e) => { setCurrency(e.target.value); resetLimit(); }}>
            <option value="">{tx(language, "Tümü", "All", "Hemû")}</option>
            {currencyOptions.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </label>
        <label>
          {tx(language, "Sıralama", "Sort", "Rêzkirin")}
          <select value={sortMode} onChange={(e) => setSortMode(e.target.value as SortMode)}>
            <option value="date">{tx(language, "İşlem tarihine göre", "By transaction date", "Li gorî tarîxa çalakiyê")}</option>
            <option value="added">{tx(language, "Son eklenen önce", "Most recently added first", "Ya dawî hatî zêdekirin pêşî")}</option>
          </select>
        </label>
        <label className="recentSearch">
          {tx(language, "Ara", "Search", "Bigere")}
          <input
            type="search"
            value={search}
            placeholder={tx(language, "Başlık, konu, kişi, not…", "Title, subject, person, note…", "Sernav, mijar, kes, nîşe…")}
            onChange={(e) => { setSearch(e.target.value); resetLimit(); }}
          />
        </label>
        {activeFilters > 0 && (
          <button type="button" className="light" onClick={clearFilters}>
            ✕ {tx(language, "Filtreleri Temizle", "Clear Filters", "Parzûnan Paqij Bike")}
          </button>
        )}
      </div>

      <div className="recentSummary">
        <span>
          <b>{rows.length}</b> {tx(language, "kayıt", "records", "tomar")} · <b>{kasaCount}</b> {tx(language, "kasa", "cash accounts", "qase")}
        </span>
        <span className="positive">
          ↗ {tx(language, "Gelir", "Income", "Dahat")}: <b>{incomeRows.length ? moneyBreakdown(combineByCurrency([{ rows: incomeRows }])) : "—"}</b>
        </span>
        <span className="negative">
          ↘ {tx(language, "Gider", "Expenses", "Mesref")}: <b>{expenseRows.length ? moneyBreakdown(combineByCurrency([{ rows: expenseRows }])) : "—"}</b>
        </span>
      </div>

      <div className="recordsGrid">
        <div>
          <TableTools id="recent-movements" language={language} className="recordsTable recentTable">
            <table>
              {/* Sütunlar yüzde olarak paylaşılır: tablo kutuya sığar, Miktar sütunu yatay kaydırmada kaybolmaz. */}
              <colgroup>
                {[11, 12, 8, 19, 12, 10, 15, 13].map((w, i) => (
                  <col key={i} style={{ width: `${w}%` }} />
                ))}
              </colgroup>
              <thead>
                <tr>
                  <th>{tx(language, "Tarih", "Date", "Tarîx")}</th>
                  <th>{tx(language, "Kasa", "Cash account", "Qase")}</th>
                  <th>{tx(language, "Tür", "Type", "Cure")}</th>
                  <th>{tx(language, "Ana Başlık", "Main Category", "Sernavê Sereke")}</th>
                  <th>{tx(language, "Konu", "Subject", "Mijar")}</th>
                  <th>{tx(language, "Kişi", "Person", "Kes")}</th>
                  <th>{tx(language, "Detay / Not", "Detail / Note", "Hûragahî / Nîşe")}</th>
                  <th className="amount">{tx(language, "Miktar", "Amount", "Meblağ")}</th>
                </tr>
              </thead>
              <tbody>
                {shown.length === 0 && (
                  <tr>
                    <td colSpan={8} className="empty">
                      {tx(
                        language,
                        "Bu filtrelere uyan kayıt yok. Tarih aralığını genişletmeyi deneyin.",
                        "No records match these filters. Try a wider date range.",
                        "Tu tomar li van parzûnan nayê. Navbera tarîxê fireh bike.",
                      )}
                    </td>
                  </tr>
                )}
                {shown.map((x) => (
                  <tr
                    key={x.id}
                    className={`${x.kind}${viewTarget?.id === x.id ? " selected" : ""}`}
                    onClick={(e) => openRow(e, x)}
                  >
                    <td><span className="cellDate">{date(x.date, language)}</span></td>
                    <td><span className="recentKasa" title={x.cashAccount}>{localizeData(x.cashAccount, language)}</span></td>
                    <td>
                      <span className={`recentKind ${x.kind}`}>
                        {x.kind === "income" ? tx(language, "Gelir", "Income", "Dahat") : tx(language, "Gider", "Expense", "Mesref")}
                        {x.debtRole ? ` · ${tx(language, "Borç", "Debt", "Deyn")}` : ""}
                      </span>
                    </td>
                    <td>
                      <button type="button" className="cellTitle cellTitleButton" onClick={() => setViewTarget(x)}>
                        {localizeData(x.source, language)}
                      </button>
                    </td>
                    <td><span className="cellDetailText" title={x.subject ?? ""}>{localizeData(x.subject ?? "", language)}</span></td>
                    <td>{x.person ? <PersonChip name={x.person}>{localizeData(x.person, language)}</PersonChip> : null}</td>
                    <td><span className="cellDetailText" title={x.detail || x.note}>{localizeData(x.detail || x.note, language)}</span></td>
                    <td className="amount">
                      <span className={x.kind === "income" ? "amountIncome" : "amountExpense"}>
                        {x.kind === "expense" ? "−" : "+"}
                        {money(x.amount, x.currency)}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableTools>
          {rows.length > shown.length && (
            <div className="recentMore">
              <small>
                {shown.length} / {rows.length} {tx(language, "kayıt gösteriliyor", "records shown", "tomar têne nîşandan")}
              </small>
              <button type="button" className="light" onClick={() => setLimit((n) => n + PAGE_SIZE)}>
                {tx(language, "Daha fazla göster", "Show more", "Zêdetir nîşan bide")}
              </button>
            </div>
          )}
        </div>
        <aside className="latestRecords cash">
          {viewTarget ? (
            <RecordViewPanel
              inline
              language={language}
              record={viewTarget}
              canEdit={canEditKind(viewTarget.kind)}
              onClose={() => setViewTarget(null)}
              onEdit={() => { const item = viewTarget; setViewTarget(null); onEdit(item); }}
              onMessages={() => { const item = viewTarget; setViewTarget(null); setCommentTarget(item); }}
              onOpenTable={() => { const item = viewTarget; setViewTarget(null); setDetailViewTarget(item); }}
            />
          ) : (
            <p className="latestNotesEmpty">
              {tx(language, "Bir satıra tıklayın; kaydın içeriği burada görünsün.", "Click a row to see the record here.", "Li rêzekê bitikîne; naveroka tomarê li vir xuya dibe.")}
            </p>
          )}
        </aside>
      </div>

      {detailViewTarget && (
        <DetailTableModal language={language} record={detailViewTarget} onClose={() => setDetailViewTarget(null)} />
      )}
      {commentTarget && (
        <RecordCommentsModal language={language} record={commentTarget} onRead={onCommentsRead} onClose={() => setCommentTarget(null)} />
      )}
    </div>
  );
}
