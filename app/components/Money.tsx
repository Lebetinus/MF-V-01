"use client";

import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { ChangeEvent, ClipboardEvent as ReactClipboardEvent, InputHTMLAttributes, SyntheticEvent } from "react";
import { copyableAmount, groupAmount, moneyParts, orderedMoney, parseAmountText, ungroupAmount } from "../lib/finance";
import { tx } from "../lib/i18n";
import { notify } from "../lib/notify";
import type { Language } from "../lib/types";

// Tutarlar pek çok bileşende göründüğü için dil tek yerden (page.tsx) verilir.
export const MoneyLanguage = createContext<Language>("tr");

// Tutarın yanındaki kopyalama simgesi: sayıyı ayırıcısız ("20000", "44835.5") kopyalar; böylece tablolama programına
// ya da tutar kutusuna sayı olarak yapışır. Tutarlar düğme ve tıklanır satırların içinde de durduğu için gerçek <button>
// olamaz (iç içe düğme geçersizdir) ve tıklama dışarıya (kasayı / kaydı açma, kutu işaretleme) geçmez.
export function CopyAmount({ value }: { value: number }) {
  const language = useContext(MoneyLanguage);
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 1400);
    return () => clearTimeout(timer);
  }, [copied]);
  async function copy(e: SyntheticEvent) {
    e.preventDefault();
    e.stopPropagation();
    try {
      await navigator.clipboard.writeText(copyableAmount(value));
      setCopied(true);
    } catch {
      notify(tx(language, "Tutar kopyalanamadı. Tarayıcı panoya erişime izin vermiyor.", "The amount could not be copied. The browser blocks clipboard access.", "Meblağ nehat kopîkirin."));
    }
  }
  const label = copied ? tx(language, "Kopyalandı", "Copied", "Hat kopîkirin") : tx(language, "Tutarı kopyala", "Copy amount", "Meblağê kopî bike");
  return (
    <bdi
      role="button"
      tabIndex={0}
      className={`copyAmt${copied ? " done" : ""}`}
      title={label}
      aria-label={label}
      onClick={copy}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") void copy(e);
      }}
    >
      <svg viewBox="0 0 16 16" aria-hidden="true">
        {copied ? <path d="M3 8.5l3.2 3.2L13 4.8" /> : <path d="M5.5 5.5h7v8h-7zM3.5 10.5v-8h7" />}
      </svg>
    </bdi>
  );
}

// Google Sheets muhasebe biçimi: para simgesi solda, tutar sağda ("$   20,000.00"). Simge ile tutar arasındaki boşluk
// tablo hücrelerinde hücreyi doldurur (bkz. globals.css .mny). <span> yerine <data>/<bdi>: sayfalardaki genel "span"
// biçimleri tutarın parçalarına bulaşmasın.
export function Money({ v, c = "USD", sign = "" }: { v: number; c?: string; sign?: "" | "+" | "−" }) {
  const p = moneyParts(v, c);
  return (
    <data className="mny" value={copyableAmount(v)}>
      <bdi className="mnySym">{sign}{p.sign}{p.symbol}</bdi>
      <bdi className="mnyNum">{p.text}</bdi>
      <CopyAmount value={v} />
    </data>
  );
}

// Para birimlerini yan yana gösterir: "$ 10.00 + € 5.00".
export function MoneyList({ by }: { by: Record<string, number> }) {
  const entries = orderedMoney(by);
  if (!entries.length) return <Money v={0} />;
  return (
    <>
      {entries.map(([currency, v], i) => (
        <data key={currency} value={currency}>{i > 0 ? " + " : ""}<Money v={v} c={currency} /></data>
      ))}
    </>
  );
}

// Tutar kutusu: yazarken binlikler virgülle ayrılır, ondalık noktadır; kutudan çıkınca ".00" tamamlanır.
// Türkçe klavyedeki virgül tuşu da ondalık yazar. onValue ayırıcısız metin verir ("20000.5"; boşsa "").
type AmountInputProps = Omit<InputHTMLAttributes<HTMLInputElement>, "value" | "onChange" | "type"> & {
  value: number | string;
  onValue: (value: string) => void;
};
export function AmountInput({ value, onValue, ...rest }: AmountInputProps) {
  const ref = useRef<HTMLInputElement>(null);
  const [state, setState] = useState<{ text: string; caret: number | null }>(() => ({ text: groupAmount(String(value)), caret: null }));
  // Değer dışarıdan değişirse ("Tamamı" düğmesi, formun sıfırlanması) kutu ona uyar; kullanıcının yazdığı biçim korunur.
  const [seen, setSeen] = useState(value);
  if (seen !== value) {
    setSeen(value);
    if (Number(ungroupAmount(state.text) || 0) !== Number(value || 0)) setState({ text: groupAmount(String(value)), caret: null });
  }
  useLayoutEffect(() => {
    if (state.caret !== null && document.activeElement === ref.current) ref.current?.setSelectionRange(state.caret, state.caret);
  }, [state]);

  // raw: kutunun yeni metni, at: imlecin yeri. İmleç, solundaki rakam sayısı korunarak yerleştirilir.
  function apply(raw: string, at: number) {
    const decimals = Math.max(2, (ungroupAmount(state.text).split(".")[1] ?? "").length);
    const text = groupAmount(raw, decimals);
    const left = raw.slice(0, at).replace(/[^\d.]/g, "").length;
    let caret = 0;
    for (let n = 0; caret < text.length && n < left; caret++) if (text[caret] !== ",") n++;
    setState({ text, caret });
    onValue(ungroupAmount(text));
  }
  function change(e: ChangeEvent<HTMLInputElement>) {
    let raw = e.target.value;
    let at = e.target.selectionStart ?? raw.length;
    const { data: typed, inputType } = e.nativeEvent as InputEvent;
    // Tek tuş değil de bütün bir metin geldiyse (otomatik doldurma, sesle yazma, sürükleyip bırakma) ayırıcıları yorumlanır.
    if ((typed && typed.length > 1) || inputType === "insertFromDrop" || inputType === "insertReplacementText") {
      const n = parseAmountText(raw);
      if (n !== null) { raw = copyableAmount(Math.abs(n)); at = raw.length; }
    } else if (typed === "," || typed === ".") {
      const rest = raw.slice(0, at - 1) + raw.slice(at);
      if (rest.includes(".")) { raw = rest; at -= 1; }
      else raw = `${raw.slice(0, at - 1)}.${raw.slice(at)}`;
    }
    apply(raw, at);
  }
  function paste(e: ReactClipboardEvent<HTMLInputElement>) {
    e.preventDefault();
    const n = parseAmountText(e.clipboardData.getData("text"));
    if (n === null) return;
    const el = e.currentTarget;
    const start = el.selectionStart ?? state.text.length;
    const plain = copyableAmount(Math.abs(n));
    const head = state.text.slice(0, start);
    const tail = state.text.slice(el.selectionEnd ?? start);
    // Dolu bir kutunun ortasına ondalıklı sayı yapıştırmak iki nokta üretir: o durumda yapıştırılan, kutunun yerine geçer.
    if (plain.includes(".") && (head + tail).includes(".")) apply(plain, plain.length);
    else apply(head + plain + tail, start + plain.length);
  }
  return (
    <input
      {...rest}
      ref={ref}
      type="text"
      inputMode="decimal"
      autoComplete="off"
      value={state.text}
      onChange={change}
      onPaste={paste}
      onBlur={() => {
        if (state.text) setState({ text: groupAmount(ungroupAmount(state.text), 10, 2), caret: null });
      }}
    />
  );
}
