"use client";

import { useEffect, useState } from "react";
import { tx } from "../../lib/i18n";
import type { CashAccountSummary, Language } from "../../lib/types";

export function ShareKasaModal({
  language,
  account,
  onToggle,
  busyKey,
  onToggleDashboardShare,
  dashboardShareBusy,
  onClose,
}: {
  language: Language;
  account: CashAccountSummary;
  onToggle: (userId: number, grant: boolean, canWrite?: boolean) => void;
  busyKey: string | null;
  onToggleDashboardShare: (enabled: boolean) => void;
  dashboardShareBusy: boolean;
  onClose: () => void;
}) {
  // Kişi listesi pencere açılınca alınır: kullanıcı listesi yalnız yöneticilerde yüklüdür, oysa kasada tam yetkisi olan
  // herkes paylaşabilir.
  const [people, setPeople] = useState<{ id: number; name: string }[] | null>(null);
  const [me, setMe] = useState<number | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let cancelled = false;
    fetch(`/api/cash-accounts/${account.id}/access`)
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then((d: { people: { id: number; name: string }[]; me: number }) => {
        if (cancelled) return;
        setPeople(d.people);
        setMe(d.me);
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [account.id]);
  return (
    <div className="overlay" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="modalHead">
          <div>
            <h2>{tx(language, "Kasayı Paylaş", "Share Kasa", "Qaseyê Parve Bike")}</h2>
            <small>{account.name}</small>
          </div>
          <button type="button" onClick={onClose}>
            ×
          </button>
        </div>
        <p className="shareHint">
          {tx(
            language,
            "İşaretlediğiniz kişi kasayı yalnızca görür. \"Tam yetki\" verirseniz kasayı kendisi açmış gibi kullanır: kayıt, aktarım, borç, döviz bozdurma, paylaşma, düzenleme ve silme dahil her şeyi yapabilir.",
            "A checked user can only view the cash account. With \"Full access\" they use it as if they had opened it themselves: records, transfers, debts, currency exchange, sharing, editing and deleting.",
            "Kesê nîşankirî qaseyê tenê dibîne. Bi \"Destûra tam\" ew qaseyê wek ku wî vekiribe bi kar tîne: tomar, veguhastin, deyn, guherandina dirav, parvekirin, guherandin û jêbirin.",
          )}
        </p>
        <div className="shareList">
          {people === null && <small>{failed ? tx(language, "Kullanıcı listesi alınamadı.", "Could not load the user list.", "Lîsteya bikarhêneran nehat girtin.") : tx(language, "Yükleniyor…", "Loading…", "Tê barkirin…")}</small>}
          {(people ?? []).map((u) => {
            const key = `${account.id}-${u.id}`;
            const shared = account.sharedWithUserIds.includes(u.id);
            const isOwner = account.ownerUserId === u.id;
            // Kişi kendi yetkisini yanlışlıkla kapatıp kasanın dışında kalmasın.
            const locked = busyKey === key || (u.id === me && account.writerUserIds.includes(u.id));
            return (
              <div key={u.id} className="shareRow">
                <label>
                  <input
                    type="checkbox"
                    checked={shared || isOwner}
                    disabled={isOwner || locked}
                    onChange={(e) => onToggle(u.id, e.target.checked)}
                  />
                  {u.name} {isOwner ? `(${tx(language, "kasayı açan", "opened it", "vekirî")})` : ""}
                </label>
                {shared && !isOwner && (
                  <label className="shareWrite">
                    <input
                      type="checkbox"
                      checked={account.writerUserIds.includes(u.id)}
                      disabled={locked}
                      onChange={(e) => onToggle(u.id, true, e.target.checked)}
                    />
                    {tx(language, "Tam yetki", "Full access", "Destûra tam")}
                  </label>
                )}
              </div>
            );
          })}
        </div>
        <label className="wide check dashboardShareOption">
          <input
            type="checkbox"
            checked={account.dashboardShareEnabled}
            disabled={dashboardShareBusy}
            onChange={(e) => onToggleDashboardShare(e.target.checked)}
          />
          <span>
            <b>{tx(language, "Süper Admin'in Ana Sayfa'sında göster", "Show in Super Admin's Ana Sayfa", "Di Ana Sayfaya Super Admin de nîşan bide")}</b>
            <small>
              {tx(
                language,
                "İşaretlerseniz, süper admin isterse (Ayarlar > Görüntüle) bu kasanın sonuçlarını kendi Ana Sayfa toplamlarına dahil edebilir.",
                "If checked, a super admin can choose (Ayarlar > Görüntüle) to fold this kasa's results into their own Ana Sayfa totals.",
                "Heke hatibe nîşankirin, super admin dikare (Ayarlar > Nîşandan) encamên vê qaseyê têxe nav giştiyên Ana Sayfaya xwe.",
              )}
            </small>
          </span>
        </label>
        <div className="modalActions">
          <button type="button" onClick={onClose}>
            {tx(language, "Kapat", "Close", "Bigire")}
          </button>
        </div>
      </div>
    </div>
  );
}

export function SuggestInput({
  value,
  onChange,
  options,
  placeholder,
  required,
  disabled,
}: {
  value: string;
  onChange: (v: string) => void;
  options: string[];
  placeholder?: string;
  required?: boolean;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const filtered = options
    .filter((o) => o.toLowerCase().includes(value.toLowerCase()))
    .slice(0, 8);
  return (
    <div className="suggestField">
      <input
        required={required}
        disabled={disabled}
        autoComplete="off"
        value={value}
        placeholder={placeholder}
        onChange={(e) => {
          onChange(e.target.value);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 120)}
      />
      {open && filtered.length > 0 && (
        <div className="suggestList">
          {filtered.map((o) => (
            <button
              type="button"
              key={o}
              onMouseDown={(e) => {
                e.preventDefault();
                onChange(o);
                setOpen(false);
              }}
            >
              {o}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

// Virgülle ayrılmış çoklu etiket girişi — SuggestInput'tan farklı olarak
// önerileri tüm metne değil, en son (henüz yazılmakta olan) etikete göre
// filtreler, böylece "sa" yazınca daha önce girilmiş "sabit" gibi bir
// etiket baş harfleri eşleşir eşleşmez seçenek olarak çıkar. Yerel metin
// tamponu (text state) tutuyor ki kullanıcı virgül yazıp yeni bir etikete
// geçerken input değeri elindeki yazının altından kaymasın.
export function TagsInput({
  tags,
  onChange,
  options,
  placeholder,
}: {
  tags: string[];
  onChange: (tags: string[]) => void;
  options: string[];
  placeholder?: string;
}) {
  const [text, setText] = useState(tags.join(", "));
  const [open, setOpen] = useState(false);
  const segments = text.split(",");
  const draft = (segments[segments.length - 1] ?? "").trim();
  const confirmed = segments.slice(0, -1).map((s) => s.trim()).filter(Boolean);
  const confirmedLower = new Set(confirmed.map((t) => t.toLowerCase()));
  const filtered = options
    .filter((o) => !confirmedLower.has(o.toLowerCase()))
    .filter((o) => (draft ? o.toLowerCase().startsWith(draft.toLowerCase()) : true))
    .filter((o) => o.toLowerCase() !== draft.toLowerCase())
    .slice(0, 8);

  function commitText(next: string) {
    setText(next);
    onChange(
      next
        .split(",")
        .map((x) => x.trim())
        .filter(Boolean),
    );
  }
  function pick(tag: string) {
    commitText([...confirmed, tag].join(", ") + ", ");
  }

  return (
    <div className="suggestField">
      <input
        autoComplete="off"
        value={text}
        placeholder={placeholder}
        onChange={(e) => {
          commitText(e.target.value);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 120)}
      />
      {open && filtered.length > 0 && (
        <div className="suggestList">
          {filtered.map((o) => (
            <button
              type="button"
              key={o}
              onMouseDown={(e) => {
                e.preventDefault();
                pick(o);
              }}
            >
              {o}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
