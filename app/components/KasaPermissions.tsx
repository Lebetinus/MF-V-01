"use client";

import { Fragment, useEffect, useState } from "react";
import { Title } from "./shared";
import { groupKasasByWorkspace } from "./Users";
import { nav, tx } from "../lib/i18n";
import type { CashAccountSummary, KasaSection, Language, Page, UserAccount } from "../lib/types";

type Level = "none" | "view" | "full";

// Kasa işlemleri için hesapta ayrıca açık olması gereken sayfa izinleri.
const kasaPages: Page[] = ["cash", "income", "expense"];

// Ayarlar > Kasa izinleri (yalnız süper admin): satır = kasa, sütun = kişi, hücre = izin düzeyi (yok / görür / tam yetki;
// kural: app/api/_lib/cash-access.ts canWriteCashAccount). Değişiklikler taslaktır, "Kaydet" ile yazılır.
export function KasaPermissions({ language, users, sections, onChanged }: { language: Language; users: UserAccount[]; sections: KasaSection[]; onChanged: () => void }) {
  const [accounts, setAccounts] = useState<CashAccountSummary[] | null>(null);
  const [reload, setReload] = useState(0);
  const [failed, setFailed] = useState(false);
  const [draft, setDraft] = useState<Record<string, Level>>({});
  const [query, setQuery] = useState("");
  const [personId, setPersonId] = useState("");
  const [onlyShared, setOnlyShared] = useState(false);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/cash-accounts")
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then((d: { cashAccounts: CashAccountSummary[] }) => {
        if (cancelled) return;
        setAccounts(d.cashAccounts);
        setFailed(false);
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [reload]);

  const text = {
    none: tx(language, "Görmez", "No access", "Nabîne"),
    view: tx(language, "Görür", "Can view", "Dibîne"),
    full: tx(language, "Tam yetki", "Full access", "Destûra tam"),
    opener: tx(language, "Kasayı açan", "Opened it", "Vekirî"),
  };
  const superAdmins = users.filter((u) => u.isSuperAdmin);
  const people = users.filter((u) => !u.isSuperAdmin);
  const shownPeople = personId ? people.filter((u) => String(u.id) === personId) : people;
  const keyOf = (a: CashAccountSummary, userId: number) => `${a.id}:${userId}`;
  const savedLevel = (a: CashAccountSummary, userId: number): Level =>
    a.ownerUserId === userId || a.writerUserIds.includes(userId) ? "full" : a.sharedWithUserIds.includes(userId) ? "view" : "none";
  const levelOf = (a: CashAccountSummary, userId: number): Level => draft[keyOf(a, userId)] ?? savedLevel(a, userId);
  const changeCount = Object.keys(draft).length;

  function change(a: CashAccountSummary, userId: number, level: Level) {
    setMessage(null);
    setDraft((current) => {
      const next = { ...current };
      if (level === savedLevel(a, userId)) delete next[keyOf(a, userId)];
      else next[keyOf(a, userId)] = level;
      return next;
    });
  }

  const q = query.trim().toLocaleLowerCase("tr");
  const visible = (accounts ?? []).filter(
    (a) => (!q || a.name.toLocaleLowerCase("tr").includes(q)) && (!onlyShared || shownPeople.some((u) => a.ownerUserId !== u.id && levelOf(a, u.id) !== "none")),
  );
  const groups = groupKasasByWorkspace(visible, sections, language);

  // Kişinin en az bir kasası varken hesabında kapalı olan sayfa izinleri: kasa izni tek başına yetmez.
  const closedPages = (u: UserAccount) =>
    u.isAdmin || !(accounts ?? []).some((a) => levelOf(a, u.id) !== "none")
      ? []
      : kasaPages.filter((p) => !u.permissions.includes(p)).map((p) => nav.find((n) => n.id === p)?.label[language] ?? p);

  async function save() {
    if (!accounts) return;
    setSaving(true);
    setMessage(null);
    // Kasa başına bir istek; yalnız değişen kişiler gönderilir, başkalarının izinlerine dokunulmaz.
    const pending = { ...draft };
    let error = false;
    for (const a of accounts) {
      const changed = people.filter((u) => pending[keyOf(a, u.id)] !== undefined);
      if (!changed.length) continue;
      try {
        const response = await fetch("/api/workspace-access", {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            cashAccountIds: [a.id],
            grants: Object.fromEntries(changed.map((u) => [u.id, pending[keyOf(a, u.id)] === "none" ? [] : [a.id]])),
            writers: Object.fromEntries(changed.map((u) => [u.id, pending[keyOf(a, u.id)] === "full" ? [a.id] : []])),
          }),
        });
        if (!response.ok) throw new Error();
        for (const u of changed) delete pending[keyOf(a, u.id)];
      } catch {
        error = true;
      }
    }
    setDraft(pending);
    setReload((n) => n + 1);
    onChanged();
    setSaving(false);
    setMessage(
      error
        ? { ok: false, text: tx(language, "Bazı izinler kaydedilemedi; kaydedilmeyenler işaretli duruyor.", "Some permissions could not be saved; the unsaved ones stay marked.", "Hin destûr nehatin tomarkirin; yên netomarkirî nîşankirî dimînin.") }
        : { ok: true, text: tx(language, "İzinler kaydedildi.", "Permissions saved.", "Destûr hatin tomarkirin.") },
    );
  }

  return (
    <div className="panel kasaPerms">
      <Title
        title={tx(language, "Kasa İzinleri", "Cash Account Permissions", "Destûrên Qaseyan")}
        sub={tx(language, "Hangi kasayı kim görüyor, kim düzenleyebiliyor; hepsi tek tabloda", "Who can view and who can edit each cash account, in one table", "Kî kîjan qaseyê dibîne û kî dikare biguherîne; hemû di yek tabloyê de")}
      />
      <div className="kasaPermsLegend">
        <span><i className="view">{text.view}</i> {tx(language, "yalnızca görür", "view only", "tenê dibîne")}</span>
        <span><i className="full">{text.full}</i> {tx(language, "kasayı kendisi açmış gibi her şeyi yapar", "does everything, as if they had opened it", "her tiştî dike, wek ku wî vekiribe")}</span>
        <span><i className="opener">★ {text.opener}</i> {tx(language, "her zaman tam yetkilidir", "always has full access", "her tim destûra tam heye")}</span>
      </div>
      {superAdmins.length > 0 && (
        <p className="kasaPermsNote">
          {tx(language, "Süper adminler her kasada tam yetkilidir, tabloda yer almaz:", "Super admins have full access to every cash account and are not in the table:", "Super admîn di her qaseyê de destûra tam heye û di tabloyê de nînin:")} <b>{superAdmins.map((u) => u.name).join(", ")}</b>
        </p>
      )}
      <div className="kasaPermsFilters">
        <input type="search" value={query} placeholder={tx(language, "Kasa ara…", "Search cash account…", "Qaseyê bigere…")} aria-label={tx(language, "Kasa ara", "Search cash account", "Qaseyê bigere")} onChange={(e) => setQuery(e.target.value)} />
        <select value={personId} aria-label={tx(language, "Kişi", "Person", "Kes")} onChange={(e) => setPersonId(e.target.value)}>
          <option value="">{tx(language, "Tüm kişiler", "Everyone", "Hemû kes")}</option>
          {people.map((u) => (
            <option key={u.id} value={u.id}>{u.name}</option>
          ))}
        </select>
        <label>
          <input type="checkbox" checked={onlyShared} onChange={(e) => setOnlyShared(e.target.checked)} />
          {tx(language, "Yalnızca paylaşılan kasalar", "Shared cash accounts only", "Tenê qaseyên parvekirî")}
        </label>
      </div>
      {accounts === null ? (
        <p className="kasaPermsNote">{failed ? tx(language, "Kasalar alınamadı.", "Could not load the cash accounts.", "Qase nehatin girtin.") : tx(language, "Yükleniyor…", "Loading…", "Tê barkirin…")}</p>
      ) : !people.length ? (
        <p className="kasaPermsNote">{tx(language, "Süper admin dışında kullanıcı yok.", "There are no users other than super admins.", "Ji bilî super admîn bikarhêner tune.")}</p>
      ) : !groups.length ? (
        <p className="kasaPermsNote">{tx(language, "Bu filtreye uyan kasa yok.", "No cash account matches this filter.", "Tu qase li gorî vê parzûnê tune.")}</p>
      ) : (
        <div className="kasaPermsWrap">
          <table>
            <thead>
              <tr>
                <th>{tx(language, "Kasa", "Cash account", "Qase")}</th>
                {shownPeople.map((u) => {
                  const closed = closedPages(u);
                  return (
                    <th key={u.id} title={`@${u.username}`}>
                      {u.name}
                      {closed.length > 0 && (
                        <small title={tx(language, "Kasa izni olsa da bu sayfalar hesabında kapalı; Kullanıcılar ve yetkiler'den açılır", "These pages are off in the account despite the cash access; turn them on in Users and permissions", "Ev rûpel di hesabê de girtî ne; ji Bikarhêner û destûr têne vekirin")}>
                          ⚠ {closed.join(", ")} {tx(language, "kapalı", "off", "girtî")}
                        </small>
                      )}
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody>
              {groups.map((g) => (
                <Fragment key={g.key}>
                  <tr className="kasaPermsGroup">
                    <th colSpan={shownPeople.length + 1}><span>{g.label} <small>{g.kasas.length} {tx(language, "kasa", "cash accounts", "qase")}</small></span></th>
                  </tr>
                  {g.kasas.map((a) => {
                    const others = people.filter((u) => u.id !== a.ownerUserId);
                    const full = others.filter((u) => levelOf(a, u.id) === "full").length;
                    const view = others.filter((u) => levelOf(a, u.id) === "view").length;
                    return (
                      <tr key={a.id}>
                        <th>
                          {a.name}
                          <small>
                            {a.ownerName ? `★ ${a.ownerName} · ` : ""}
                            {full + view === 0
                              ? tx(language, "paylaşılmamış", "not shared", "nehatiye parvekirin")
                              : [view ? tx(language, `${view} kişi görür`, `${view} can view`, `${view} kes dibînin`) : "", full ? tx(language, `${full} kişi tam yetkili`, `${full} with full access`, `${full} kes bi destûra tam`) : ""].filter(Boolean).join(" · ")}
                          </small>
                        </th>
                        {shownPeople.map((u) => {
                          if (a.ownerUserId === u.id) return <td key={u.id}><span className="kasaPermsOpener">★ {text.opener}</span></td>;
                          const level = levelOf(a, u.id);
                          return (
                            <td key={u.id} className={draft[keyOf(a, u.id)] ? "changed" : undefined}>
                              <select className={level} value={level} disabled={saving} aria-label={`${a.name} — ${u.name}`} onChange={(e) => change(a, u.id, e.target.value as Level)}>
                                <option value="none">{text.none}</option>
                                <option value="view">{text.view}</option>
                                <option value="full">{text.full}</option>
                              </select>
                            </td>
                          );
                        })}
                      </tr>
                    );
                  })}
                </Fragment>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {(changeCount > 0 || message) && (
        <div className="kasaPermsSave">
          <span className={message ? (message.ok ? "ok" : "bad") : undefined}>
            {message?.text ?? tx(language, `${changeCount} değişiklik kaydedilmedi`, `${changeCount} unsaved change(s)`, `${changeCount} guhertin nehatin tomarkirin`)}
          </span>
          {changeCount > 0 && (
            <>
              <button type="button" className="light" disabled={saving} onClick={() => { setDraft({}); setMessage(null); }}>{tx(language, "Vazgeç", "Cancel", "Betal")}</button>
              <button type="button" className="primary" disabled={saving} onClick={save}>{tx(language, "Kaydet", "Save", "Tomar bike")}</button>
            </>
          )}
        </div>
      )}
    </div>
  );
}
