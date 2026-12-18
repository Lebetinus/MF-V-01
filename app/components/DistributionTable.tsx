"use client";

import { Fragment, useEffect, useMemo, useState, type CSSProperties, type ReactNode } from "react";
import { TableTools } from "./TableTools";
import { MoneyStack } from "./MoneyStack";
import { Money } from "./Money";
import { localizeData, tx } from "../lib/i18n";
import { date, excelMoneyFormat, orderedMoney } from "../lib/finance";
import { isStatExcluded } from "../lib/debts";
import { computeDistribution, fieldIssue, fieldValue, mergeBy, NO_PERSON, personKeyOf, similarPersons, type ByCurrency, type DistributionField, type PersonIssue } from "../lib/distribution";
import { downloadWorkbook, newWorkbook } from "../lib/excel";
import { notify } from "../lib/notify";
import type { Language, RecordItem } from "../lib/types";

// Kasa-Gelir-Gider Detayları → "Dağıtım" sekmesi: kasaların aldığı para, giderlerinin kişilere (ya da rumuzlara)
// dağılımı, toplam gider ve kalan (Google Sheets'teki "Kasa Gelirleri / Gider Detay / Sonuç / Kalan Sonuç" tablosunun
// karşılığı). Üstteki seçenekle sütunlar Kişi alanından ya da Rumuz alanından oluşur. Hesap: lib/distribution.ts.
// Bir hücreye tıklayınca o tutarı oluşturan kayıtlar listelenir; altta o alanı muhtemelen hatalı olan gider kayıtları
// düzeltilmek üzere listelenir.

export type DistributionGroup = { key: string; name: string; color: string; kasas: string[] };
type Drill = { title: string; kasas: string[]; kind: "income" | "expense"; person?: string };
const MODE_KEY = "mfv01.distribution.field";

// Seçili alana göre değişen metinler.
function fieldTexts(language: Language, field: DistributionField) {
  const alias = field === "alias";
  return {
    column: alias ? tx(language, "Rumuz", "Alias", "Leqeb") : tx(language, "Kişi", "Person", "Kes"),
    none: alias ? tx(language, "Rumuzsuz", "No alias", "Bê leqeb") : tx(language, "Kişisiz", "No person", "Bê kes"),
    intro: alias
      ? tx(
          language,
          "Her kasanın aldığı para, giderlerinin rumuzlara dağılımı ve kalan. Sütunlar kayıtlardaki Rumuz alanından oluşur; birden çok para birimi alt alta ayrı toplanır. Bir tutara tıklayınca o tutarı oluşturan kayıtlar açılır.",
          "Money received by each cash account, how its expenses were distributed by alias, and what remains. Columns come from the records' Alias field; currencies are totalled separately, one under the other. Click an amount to see the records behind it.",
          "Pereyê her qaseyê standiye, belavbûna mesrefan li ser leqeban û ya mayî. Stûn ji qada Leqeb tên; dirav cuda têne berhevkirin. Li meblaxekê bitikîne da ku tomarên wê bibînî.",
        )
      : tx(
          language,
          "Her kasanın aldığı para, giderlerinin kişilere dağılımı ve kalan. Sütunlar kayıtlardaki Kişi alanından oluşur; birden çok para birimi alt alta ayrı toplanır. Bir tutara tıklayınca o tutarı oluşturan kayıtlar açılır.",
          "Money received by each cash account, how its expenses were distributed to people, and what remains. Columns come from the records' Person field; currencies are totalled separately, one under the other. Click an amount to see the records behind it.",
          "Pereyê her qaseyê standiye, belavbûna mesrefan li ser kesan û ya mayî. Stûn ji qada Kes a tomaran tên; dirav cuda têne berhevkirin. Li meblaxekê bitikîne da ku tomarên wê bibînî.",
        ),
    checkTitle: alias ? tx(language, "Kontrol edilecek rumuzlar", "Aliases to check", "Leqebên ku divê werin kontrolkirin") : tx(language, "Kontrol edilecek kişiler", "People to check", "Kesên ku divê werin kontrolkirin"),
    noIssue: alias ? tx(language, "Rumuz alanında sorun görünmüyor.", "No problems found in the Alias field.", "Di qada Leqeb de pirsgirêk nayê dîtin.") : tx(language, "Kişi alanında sorun görünmüyor.", "No problems found in the Person field.", "Di qada Kes de pirsgirêk nayê dîtin."),
    hint: alias
      ? tx(
          language,
          "Bu gider kayıtlarının Rumuz alanı boş, bir rumuza benzemiyor ya da başka bir rumuzun yazılışına çok yakın (bunlar ayrı sütunlara düşer). Düzelttiğinizde tablo kendiliğinden güncellenir.",
          "The Alias field of these expense records is empty, does not look like an alias, or is spelled almost like another alias (these end up in separate columns). The table updates as soon as you fix them.",
          "Qada Leqeb a van tomaran vala ye an nêzîkî leqebeke din e. Dema tu rast bikî tablo bixwe nû dibe.",
        )
      : tx(
          language,
          "Bu gider kayıtlarının Kişi alanı boş, bir kişi adına benzemiyor ya da başka bir kişinin yazılışına çok yakın (bunlar ayrı sütunlara düşer). Düzelttiğinizde tablo kendiliğinden güncellenir.",
          "The Person field of these expense records is empty, does not look like a person's name, or is spelled almost like another person (these end up in separate columns). The table updates as soon as you fix them.",
          "Qada Kes a van tomaran vala ye an ne wek navê kesekî ye. Dema tu rast bikî tablo bixwe nû dibe.",
        ),
    empty: alias ? tx(language, "Rumuz boş", "Alias is empty", "Leqeb vala ye") : tx(language, "Kişi boş", "Person is empty", "Kes vala ye"),
    combined: alias ? tx(language, "Birden çok rumuz", "More than one alias", "Ji yek leqebê zêdetir") : tx(language, "Birden çok kişi", "More than one person", "Ji yek kesî zêdetir"),
    rename: alias ? tx(language, "Rumuzu değiştir", "Rename alias", "Leqebê biguherîne") : tx(language, "Kişi adını değiştir", "Rename person", "Navê kesî biguherîne"),
    renameIntro: alias
      ? tx(
          language,
          "Seçtiğiniz rumuzun geçtiği tüm gelir ve gider kayıtlarında Rumuz alanı yeni adla değiştirilir. Her kaydın eski hali Arşiv'de saklanır.",
          "The Alias field is changed to the new name in every income and expense record with the selected alias. The old version of each record is kept in the Archive.",
          "Di hemû tomarên dahat û mesrefê yên bi vî leqebî de qada Leqeb bi navê nû tê guhertin. Rewşa kevn a her tomarê di Arşîvê de dimîne.",
        )
      : tx(
          language,
          "Seçtiğiniz kişinin geçtiği tüm gelir ve gider kayıtlarında Kişi alanı yeni adla değiştirilir. Her kaydın eski hali Arşiv'de saklanır.",
          "The Person field is changed to the new name in every income and expense record of the selected person. The old version of each record is kept in the Archive.",
          "Di hemû tomarên dahat û mesrefê yên vî kesî de qada Kes bi navê nû tê guhertin. Rewşa kevn a her tomarê di Arşîvê de dimîne.",
        ),
    choose: alias ? tx(language, "Rumuz seçin", "Choose an alias", "Leqebekê hilbijêre") : tx(language, "Kişi seçin", "Choose a person", "Kesekî hilbijêre"),
    renameFailed: alias ? tx(language, "Rumuz değiştirilemedi.", "Could not rename the alias.", "Leqeb nehat guhertin.") : tx(language, "Kişi adı değiştirilemedi.", "Could not rename the person.", "Navê kesî nehat guhertin."),
    title: alias ? tx(language, "Dağıtım tablosu (rumuza göre)", "Distribution table (by alias)", "Tabloya belavkirinê (li gor leqebê)") : tx(language, "Dağıtım tablosu (kişiye göre)", "Distribution table (by person)", "Tabloya belavkirinê (li gor kesan)"),
    file: alias ? "dagitim-tablosu-rumuz" : "dagitim-tablosu-kisi",
  };
}

// Her kişi sütununun rengi: başlıkta renkli etiket, sütunda açık ton. Sıra kişi sütunlarının sırasıdır; kişi çoksa renkler
// baştan tekrar eder. Kişisiz sütunu gridir.
type PersonColor = { chip: string; tint: string; ink?: string };
const PERSON_COLORS: PersonColor[] = [
  { chip: "#ec5f8c", tint: "#fdebf1" },
  { chip: "#7c5cf0", tint: "#f1edfd" },
  { chip: "#3a8fd8", tint: "#e8f2fb" },
  { chip: "#e9b90f", tint: "#fdf6d8", ink: "#4a3b00" },
  { chip: "#17a067", tint: "#e3f4eb" },
  { chip: "#f07a3a", tint: "#fdeee4" },
  { chip: "#0ea5a5", tint: "#e0f4f4" },
  { chip: "#a855c9", tint: "#f6ebfa" },
];
const NO_PERSON_COLOR: PersonColor = { chip: "#7b8494", tint: "#f1f3f6" };

const has = (by: ByCurrency | undefined): by is ByCurrency => Boolean(by && Object.values(by).some((v) => Math.abs(v) > 0.004));

export function DistributionTable({
  language,
  records,
  groups,
  inPeriod,
  periodWord,
  canEditKind,
  onEdit,
  canRename = false,
  onRenamed,
}: {
  language: Language;
  records: RecordItem[];
  groups: DistributionGroup[];
  inPeriod: (x: RecordItem) => boolean;
  periodWord: string;
  canEditKind: (kind: RecordItem["kind"]) => boolean;
  onEdit: (item: RecordItem) => void;
  // Kişi adını toplu değiştirme (bkz. /api/records/rename-person); değişince kayıtlar yeniden yüklenir.
  canRename?: boolean;
  onRenamed?: () => void;
}) {
  const [drill, setDrill] = useState<Drill | null>(null);
  const [rename, setRename] = useState<{ from: string; to: string } | null>(null);
  // Sütunlar Kişi alanından mı, Rumuz alanından mı oluşsun; seçim tarayıcıda hatırlanır.
  // (Sekme yalnız tarayıcıda, kullanıcı tıklayınca açılır; sunucuda çizilmez.)
  const [field, setField] = useState<DistributionField>(() => {
    try { return typeof window !== "undefined" && window.localStorage.getItem(MODE_KEY) === "alias" ? "alias" : "person"; } catch { return "person"; }
  });
  const chooseField = (f: DistributionField) => {
    setField(f);
    setDrill(null);
    setRename(null);
    try { window.localStorage.setItem(MODE_KEY, f); } catch { /* tarayıcı depolamayı kapatmış olabilir */ }
  };
  const T = fieldTexts(language, field);
  const kasas = useMemo(() => groups.flatMap((g) => g.kasas), [groups]);
  const dist = useMemo(() => computeDistribution(records, kasas, inPeriod, field), [records, kasas, inPeriod, field]);
  const rowOf = useMemo(() => new Map(dist.rows.map((r) => [r.kasa, r])), [dist]);
  const shownGroups = groups
    .map((g) => ({ ...g, rows: g.kasas.map((k) => rowOf.get(k)).filter((r) => r !== undefined) }))
    .filter((g) => g.rows.length > 0);

  const noPersonLabel = T.none;
  const personLabel = (key: string, name: string) => (key === NO_PERSON ? noPersonLabel : localizeData(name, language));
  const sumOf = (rows: typeof dist.rows) => ({
    income: mergeBy(rows.map((r) => r.income)),
    expense: mergeBy(rows.map((r) => r.expense)),
    remaining: mergeBy(rows.map((r) => r.remaining)),
    byPerson: Object.fromEntries(dist.persons.map((p) => [p.key, mergeBy(rows.map((r) => r.byPerson[p.key] ?? {}))])) as Record<string, ByCurrency>,
  });
  const grand = sumOf(dist.rows);

  // Kişi alanı muhtemelen hatalı olan gider kayıtları (tabloda görünen kasalar ve dönem).
  const issues = useMemo(() => {
    const wanted = new Set(kasas);
    const expenses = records.filter((x) => x.kind === "expense" && wanted.has(x.cashAccount) && inPeriod(x) && !isStatExcluded(x) && x.amount);
    const similar = similarPersons(expenses.map((x) => fieldValue(x, field)));
    return expenses
      .map((x) => {
        const value = fieldValue(x, field);
        const issue: PersonIssue | null = fieldIssue(value, field) ?? (similar.has(personKeyOf(value)) ? "similar" : null);
        return { x, issue, others: similar.get(personKeyOf(value)) ?? [] };
      })
      .filter((r): r is { x: RecordItem; issue: PersonIssue; others: string[] } => r.issue !== null)
      .sort((a, b) => b.x.date.localeCompare(a.x.date) || b.x.id - a.x.id);
  }, [records, kasas, inPeriod, field]);
  const issueText = (issue: PersonIssue, others: string[]) =>
    ({
      empty: T.empty,
      long: tx(language, "Açıklama gibi uzun", "Long, like a description", "Dirêj e, wek ravekirinê"),
      combined: T.combined,
      similar: `${tx(language, "Benzer yazılış", "Similar spelling", "Nivîsa nêzîk")}: ${others.join(", ")}`,
    })[issue];

  const colorOf = (key: string, i: number) => (key === NO_PERSON ? NO_PERSON_COLOR : PERSON_COLORS[i % PERSON_COLORS.length]);
  const dash = <span className="distDash">—</span>;
  const cell = (by: ByCurrency | undefined, onClick?: () => void, className = "", style?: CSSProperties) =>
    has(by) ? (
      <td className={`num ${className}`} style={style}>
        <button type="button" className="distCell" onClick={onClick} title={tx(language, "Kayıtları göster", "Show records", "Tomaran nîşan bide")}>
          <MoneyStack by={by} />
        </button>
      </td>
    ) : (
      <td className={`num ${className}`} style={style}>{dash}</td>
    );
  // Kalan: her para birimi kendi işaretine göre yeşil (artı) ya da kırmızı (eksi).
  const remainCell = (by: ByCurrency) => (
    <td className="num distRemain">
      {has(by) ? (
        <span className="moneyStack">
          {orderedMoney(by).map(([c, v]) => (
            <span key={c} className={`msLine ${v < -0.004 ? "distNeg" : "distPos"}`}><Money v={v} c={c} /></span>
          ))}
        </span>
      ) : dash}
    </td>
  );

  const line = (key: string, label: ReactNode, kasaNames: string[], s: ReturnType<typeof sumOf>, className: string) => (
    <tr key={key} className={className}>
      <th scope="row">{label}</th>
      {cell(s.income, () => setDrill({ title: `${labelText(kasaNames)} · ${tx(language, "Alınan", "Received", "Hatî standin")}`, kasas: kasaNames, kind: "income" }), "pos")}
      {dist.persons.map((p, i) => (
        <Fragment key={p.key}>
          {cell(
            s.byPerson[p.key],
            () => setDrill({ title: `${labelText(kasaNames)} · ${personLabel(p.key, p.name)}`, kasas: kasaNames, kind: "expense", person: p.key }),
            "distPersonCol",
            { background: colorOf(p.key, i).tint },
          )}
        </Fragment>
      ))}
      {cell(s.expense, () => setDrill({ title: `${labelText(kasaNames)} · ${tx(language, "Toplam gider", "Total expenses", "Mesrefa giştî")}`, kasas: kasaNames, kind: "expense" }), "distTotalCol")}
      {remainCell(s.remaining)}
    </tr>
  );
  function labelText(kasaNames: string[]) {
    if (kasaNames.length === 1) return localizeData(kasaNames[0], language);
    const g = shownGroups.find((x) => x.kasas.length === kasaNames.length && x.kasas.every((k) => kasaNames.includes(k)));
    return g ? g.name : tx(language, "Genel toplam", "Grand total", "Giştiya giştî");
  }

  async function exportExcel() {
    try {
      const workbook = await newWorkbook();
      const sheet = workbook.addWorksheet(tx(language, "Dağıtım", "Distribution", "Belavkirin").slice(0, 31), { views: [{ state: "frozen", xSplit: 2, ySplit: 2 }] });
      const heads = [
        tx(language, "Kasa", "Cash account", "Qase"),
        tx(language, "Para birimi", "Currency", "Dirav"),
        tx(language, "Alınan", "Received", "Hatî standin"),
        ...dist.persons.map((p) => personLabel(p.key, p.name)),
        tx(language, "Toplam gider", "Total expenses", "Mesrefa giştî"),
        tx(language, "Kalan", "Remaining", "Mayî"),
      ];
      const title = sheet.addRow([`${T.title} · ${periodWord}`]);
      title.font = { bold: true, size: 13 };
      const argb = (hex: string) => `FF${hex.slice(1).toUpperCase()}`;
      const personColor = (col: number) => (col > 3 && col <= 3 + dist.persons.length ? colorOf(dist.persons[col - 4].key, col - 4) : null);
      const head = sheet.addRow(heads);
      head.height = 22;
      head.eachCell((c, col) => {
        const pc = personColor(col);
        c.font = { bold: true, color: { argb: pc?.ink ? argb(pc.ink) : "FFFFFFFF" } };
        c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: pc ? argb(pc.chip) : "FF12243C" } };
        c.alignment = { horizontal: "center", vertical: "middle", wrapText: true };
      });
      // Birden çok para birimi olan satır, para birimi başına bir Excel satırına bölünür (tablodaki alt alta gösterim).
      const put = (label: string, s: ReturnType<typeof sumOf>, style: "group" | "kasa" | "total") => {
        const cells = [s.income, ...dist.persons.map((p) => s.byPerson[p.key]), s.expense, s.remaining];
        const currencies = orderedMoney(mergeBy(cells.map((by) => Object.fromEntries(Object.keys(by ?? {}).map((c) => [c, 1]))))).map(([c]) => c);
        (currencies.length ? currencies : ["USD"]).forEach((currency, i) => {
          const row = sheet.addRow([i === 0 ? label : "", currency, ...cells.map((by) => (by && Math.abs(by[currency] ?? 0) > 0.004 ? by[currency] : null))]);
          row.eachCell({ includeEmpty: true }, (c, col) => {
            if (col > 2) c.numFmt = excelMoneyFormat(currency);
            if (style !== "kasa") c.font = { bold: true };
            const pc = personColor(col);
            const fill =
              style === "total" ? "FF12243C" : col === heads.length - 1 ? "FFE3EAF3" : col === heads.length ? "FFF1F3F6" : pc ? argb(pc.tint) : style === "group" ? "FFF2F5FA" : "";
            if (fill) c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: fill } };
            if (style === "total") c.font = { bold: true, color: { argb: "FFFFFFFF" } };
          });
        });
      };
      for (const g of shownGroups) {
        put(g.name, sumOf(g.rows), "group");
        for (const r of g.rows) put(localizeData(r.kasa, language), sumOf([r]), "kasa");
      }
      put(tx(language, "Genel toplam", "Grand total", "Giştiya giştî"), grand, "total");
      sheet.columns = heads.map((_, i) => ({ width: i === 0 ? 28 : i === 1 ? 10 : 17 }));
      await downloadWorkbook(workbook, `${T.file}-${new Date().toISOString().slice(0, 10)}.xlsx`);
    } catch {
      notify(tx(language, "Excel dosyası oluşturulamadı.", "Could not create the Excel file.", "Pelê Excel nehat çêkirin."));
    }
  }

  return (
    <div className="distribution">
      <div className="panel distHead">
        <div className="distMode" role="radiogroup" aria-label={tx(language, "Tablo türü", "Table type", "Cureyê tabloyê")}>
          {(["person", "alias"] as const).map((f) => (
            <button key={f} type="button" role="radio" aria-checked={field === f} className={field === f ? "active" : ""} onClick={() => chooseField(f)}>
              {f === "person" ? tx(language, "Kişiye göre", "By person", "Li gor kesan") : tx(language, "Rumuza göre", "By alias", "Li gor leqebê")}
            </button>
          ))}
        </div>
        <p>
          {T.intro}
          <small> · {periodWord}</small>
        </p>
        <button type="button" className="light" onClick={exportExcel} disabled={dist.rows.length === 0}>
          ⬇ {tx(language, "Excel'e aktar", "Export to Excel", "Bo Excel derxe")}
        </button>
      </div>

      {dist.rows.length === 0 ? (
        <p className="lpEmpty panel">{tx(language, "Seçili kasalarda bu dönemde kayıt yok.", "No records in the selected cash accounts for this period.", "Di vê demê de tomar tune.")}</p>
      ) : (
        <div className="panel adTableWrap">
          <TableTools id="area-distribution" language={language} resize={false}>
            <table className="lpTable adTable distTable">
              <thead>
                <tr>
                  <th>{tx(language, "Kasa", "Cash account", "Qase")}</th>
                  <th className="num pos">{tx(language, "Alınan", "Received", "Hatî standin")}</th>
                  {dist.persons.map((p, i) => {
                    const color = colorOf(p.key, i);
                    return (
                      <th key={p.key} className="distPersonHead" style={{ background: color.tint }}>
                        <span className="distChip" style={{ background: color.chip, color: color.ink ?? "#fff" }} title={personLabel(p.key, p.name)}>
                          {personLabel(p.key, p.name)}
                        </span>
                      </th>
                    );
                  })}
                  <th className="num distTotalCol">{tx(language, "Toplam gider", "Total expenses", "Mesrefa giştî")}</th>
                  <th className="num distRemain">{tx(language, "Kalan", "Remaining", "Mayî")}</th>
                </tr>
              </thead>
              <tbody>
                {shownGroups.flatMap((g) => [
                  line(g.key, <span className="adName"><i className="adDot" style={{ background: g.color }} />{g.name}</span>, g.rows.map((r) => r.kasa), sumOf(g.rows), "distGroup"),
                  ...g.rows.map((r) => line(`${g.key}:${r.kasa}`, localizeData(r.kasa, language), [r.kasa], sumOf([r]), "distKasa")),
                ])}
                {line("grand", tx(language, "Genel toplam", "Grand total", "Giştiya giştî"), dist.rows.map((r) => r.kasa), grand, "distGrand")}
              </tbody>
            </table>
          </TableTools>
        </div>
      )}

      <div className="panel distIssues">
        <div className="distIssuesHead">
          <h3>
            {T.checkTitle}
            <em>{issues.length}</em>
          </h3>
          {canRename && (
            <button type="button" className="light" onClick={() => setRename({ from: "", to: "" })}>
              ⇄ {T.rename}
            </button>
          )}
        </div>
        {issues.length === 0 ? (
          <p className="lpEmpty">{T.noIssue}</p>
        ) : (
          <>
            <p className="distHint">{T.hint}</p>
            <RecordList
              language={language}
              field={field}
              rows={issues.map((r) => r.x)}
              reason={(x) => { const r = issues.find((i) => i.x === x)!; return issueText(r.issue, r.others); }}
              canEditKind={canEditKind}
              onEdit={onEdit}
              onMerge={
                canRename
                  ? (x) => {
                      const r = issues.find((i) => i.x === x);
                      return r?.issue === "similar" ? () => setRename({ from: fieldValue(x, field), to: r.others[0] ?? "" }) : undefined;
                    }
                  : undefined
              }
            />
          </>
        )}
      </div>

      {rename && (
        <RenamePersonModal
          language={language}
          field={field}
          records={records}
          initial={rename}
          onDone={() => {
            setRename(null);
            onRenamed?.();
          }}
          onClose={() => setRename(null)}
        />
      )}
      {drill && (
        <DrillModal
          language={language}
          drill={drill}
          rows={records.filter(
            (x) =>
              x.kind === drill.kind &&
              drill.kasas.includes(x.cashAccount) &&
              inPeriod(x) &&
              !isStatExcluded(x) &&
              x.amount &&
              (drill.person === undefined || personKeyOf(fieldValue(x, field)) === drill.person),
          )}
          field={field}
          canEditKind={canEditKind}
          onEdit={(x) => {
            setDrill(null);
            onEdit(x);
          }}
          onClose={() => setDrill(null)}
        />
      )}
    </div>
  );
}

function RecordList({
  language,
  field,
  rows,
  reason,
  canEditKind,
  onEdit,
  onMerge,
}: {
  language: Language;
  field: DistributionField;
  rows: RecordItem[];
  reason?: (x: RecordItem) => string;
  canEditKind: (kind: RecordItem["kind"]) => boolean;
  onEdit: (item: RecordItem) => void;
  // Benzer yazılışlı kişi için "birleştir" düğmesi (varsa).
  onMerge?: (x: RecordItem) => (() => void) | undefined;
}) {
  return (
    <div className="distListWrap">
      <table className="distList">
        <thead>
          <tr>
            <th>{tx(language, "Tarih", "Date", "Tarîx")}</th>
            <th>{tx(language, "Kasa", "Cash account", "Qase")}</th>
            <th>{tx(language, "Ana Başlık", "Main Category", "Sernavê Sereke")}</th>
            <th>{fieldTexts(language, field).column}</th>
            <th className="num">{tx(language, "Tutar", "Amount", "Meblağ")}</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {rows.map((x) => (
            <tr key={x.id}>
              <td>{date(x.date, language)}</td>
              <td>{localizeData(x.cashAccount, language)}</td>
              <td className="distSource" title={x.detail}>{localizeData(x.source, language)}</td>
              <td>
                <span className="distPerson">{fieldValue(x, field) || "—"}</span>
                {reason && <small className="distReason">{reason(x)}</small>}
              </td>
              <td className="num"><Money v={x.amount} c={x.currency} /></td>
              <td className="distEdit">
                {onMerge?.(x) && (
                  <button type="button" className="light distEditBtn" onClick={onMerge(x)} title={tx(language, "Tüm kayıtlarda birleştir", "Merge in all records", "Di hemû tomaran de bike yek")}>
                    ⇄
                  </button>
                )}{" "}
                {canEditKind(x.kind) && (
                  <button type="button" className="light distEditBtn" onClick={() => onEdit(x)} title={tx(language, "Düzenle", "Edit", "Biguherîne")} aria-label={tx(language, "Düzenle", "Edit", "Biguherîne")}>
                    ✎
                  </button>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function DrillModal({
  language,
  field,
  drill,
  rows,
  canEditKind,
  onEdit,
  onClose,
}: {
  language: Language;
  field: DistributionField;
  drill: Drill;
  rows: RecordItem[];
  canEditKind: (kind: RecordItem["kind"]) => boolean;
  onEdit: (item: RecordItem) => void;
  onClose: () => void;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  const sorted = [...rows].sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id);
  const totalBy = mergeBy(rows.map((x) => ({ [x.currency || "USD"]: x.amount })));
  return (
    <div className="overlay" onClick={onClose}>
      <div className="modal distModal" role="dialog" aria-label={drill.title} onClick={(e) => e.stopPropagation()}>
        <div className="modalHead">
          <div>
            <h2>{drill.title}</h2>
            <p>
              {rows.length} {tx(language, "kayıt", "records", "tomar")} · <MoneyStack by={totalBy} />
            </p>
          </div>
          <button type="button" className="close" onClick={onClose} aria-label={tx(language, "Kapat", "Close", "Bigire")}>×</button>
        </div>
        <RecordList language={language} field={field} rows={sorted} canEditKind={canEditKind} onEdit={onEdit} />
      </div>
    </div>
  );
}

// Kişi adını toplu değiştirme penceresi: eski ad listeden seçilir, yeni ad yazılır ya da listeden seçilir. Önce kaç
// kaydın değişeceği gösterilir (dryRun), onaylanınca tüm gelir ve gider kayıtlarında değişir; eski halleri Arşiv'e düşer.
function RenamePersonModal({
  language,
  field,
  records,
  initial,
  onDone,
  onClose,
}: {
  language: Language;
  field: DistributionField;
  records: RecordItem[];
  initial: { from: string; to: string };
  onDone: () => void;
  onClose: () => void;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  const T = fieldTexts(language, field);
  // Kayıtlardaki kişiler (her yazılış ayrı), kayıt sayısıyla.
  const people = useMemo(() => {
    const count = new Map<string, number>();
    for (const x of records) {
      const p = fieldValue(x, field).trim().replace(/\s+/g, " ");
      if (p) count.set(p, (count.get(p) ?? 0) + 1);
    }
    return [...count.entries()].sort((a, b) => a[0].localeCompare(b[0], "tr"));
  }, [records, field]);
  const [from, setFrom] = useState(initial.from.trim().replace(/\s+/g, " "));
  const [to, setTo] = useState(initial.to);
  const [preview, setPreview] = useState<{ count: number; skipped: number; kasas: string[] } | null>(null);
  const [busy, setBusy] = useState(false);
  const fromKey = personKeyOf(from);
  const matching = records.filter((x) => from && personKeyOf(fieldValue(x, field)) === fromKey).length;
  const same = !from || !to.trim() || from === to.trim().replace(/\s+/g, " ");

  async function send(dryRun: boolean) {
    setBusy(true);
    try {
      const res = await fetch("/api/records/rename-person", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ field, from, to, dryRun }) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        notify(data.error || T.renameFailed);
        return;
      }
      if (dryRun) setPreview(data);
      else {
        notify(
          tx(language, `${data.count} kayıtta "${from}" → "${to.trim()}" yapıldı.`, `"${from}" → "${to.trim()}" in ${data.count} records.`, `Di ${data.count} tomaran de "${from}" → "${to.trim()}".`),
          "success",
        );
        onDone();
      }
    } catch {
      notify(T.renameFailed);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="overlay" onClick={onClose}>
      <div className="modal distRenameModal" role="dialog" aria-label={T.rename} onClick={(e) => e.stopPropagation()}>
        <div className="modalHead">
          <div>
            <h2>{T.rename}</h2>
            <p>{T.renameIntro}</p>
          </div>
          <button type="button" onClick={onClose} aria-label={tx(language, "Kapat", "Close", "Bigire")}>×</button>
        </div>
        <div className="distRenameForm">
          <label>
            <span>{tx(language, "Eski ad", "Current name", "Navê kevn")}</span>
            <select value={from} onChange={(e) => { setFrom(e.target.value); setPreview(null); }}>
              <option value="">{T.choose}</option>
              {people.map(([p, n]) => <option key={p} value={p}>{p} ({n})</option>)}
            </select>
          </label>
          <span className="distRenameArrow">→</span>
          <label>
            <span>{tx(language, "Yeni ad", "New name", "Navê nû")}</span>
            <input list="distRenamePeople" value={to} maxLength={200} onChange={(e) => { setTo(e.target.value); setPreview(null); }} placeholder={tx(language, "Yazın ya da seçin", "Type or choose", "Binivîse an hilbijêre")} />
            <datalist id="distRenamePeople">{people.map(([p]) => <option key={p} value={p} />)}</datalist>
          </label>
        </div>
        {from && (
          <p className="distRenameInfo">
            {preview
              ? <>
                  <b>{preview.count}</b> {tx(language, "kayıt değişecek", "records will change", "tomar dê biguherin")}
                  {preview.kasas.length > 0 && <> · {preview.kasas.join(", ")}</>}
                  {preview.skipped > 0 && <><br /><span className="negative">{preview.skipped} {tx(language, "kayıt yetkiniz olmadığı için değişmeyecek.", "records will not change because you lack permission.", "tomar ji ber destûrê naguherin.")}</span></>}
                </>
              : <>{matching} {tx(language, "kayıtta geçiyor (büyük/küçük harf farkı dahil).", "records use this name (any letter case).", "tomar vî navî bi kar tînin.")}</>}
          </p>
        )}
        <div className="modalActions">
          <button type="button" className="light" onClick={onClose}>{tx(language, "Vazgeç", "Cancel", "Betal")}</button>
          {preview && preview.count > 0 ? (
            <button type="button" className="primary" disabled={busy || same} onClick={() => send(false)}>
              {tx(language, `${preview.count} kaydı değiştir`, `Change ${preview.count} records`, `${preview.count} tomaran biguherîne`)}
            </button>
          ) : (
            <button type="button" className="primary" disabled={busy || same} onClick={() => send(true)}>
              {tx(language, "Kaç kayıt değişecek?", "How many will change?", "Çend tomar dê biguherin?")}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
