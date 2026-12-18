"use client";

import { useEffect, useRef, useState, type MouseEvent as ReactMouseEvent } from "react";

// Kasalar/Gelir/Gider tablosunun sütunları — kullanıcı bunları sürükleyerek
// sırasını değiştirebilir ve kenarından tutup genişliğini ayarlayabilir
// (bkz. columnOrder/manualWidths ve autoWidth.ts). Tek bir liste hem sütun
// kimliklerini hem de varsayılan genişliklerini taşır; sırası
// DEFAULT_COLUMN_ORDER'ın başlangıç durumudur.
export type ColumnId = "date" | "title" | "workspace" | "documents" | "detail" | "messages" | "person" | "alias" | "amount" | "location" | "tags" | "debt" | "action";
// Ana görünüm: Tarih, Ana Başlık, Detay, Çalışma Alanı, Kişi, Rumuz, Belgeler, Miktar, Etiket, İşlem. Mesajlar ve Kasa Yeri ana
// tabloda yok; not da tabloda gösterilmez (kayıt panelinde okunur).
const DEFAULT_COLUMN_ORDER: ColumnId[] = ["date", "title", "detail", "workspace", "person", "alias", "documents", "amount", "tags", "debt", "action"];
// Sütun genişlikleri öntanımlı olarak hücre içeriğinden hesaplanır (bkz. autoWidth.ts): kısa içerikli sütun daralır,
// uzun içerikli sütun makul bir üst sınırda kalır. Kullanıcı bir sütunu kenarından tutup boyutlandırırsa o sütun
// elle verilen genişlikte kalır; kenara çift tıklamak sütunu yeniden otomatik genişliğe döndürür.
// İlk çizimde (sunucu çıktısıyla aynı olsun diye) bu varsayılanlar kullanılır.
export const DEFAULT_COLUMN_WIDTHS: Record<ColumnId, number> = {
  date: 100,
  title: 170,
  workspace: 130,
  documents: 90,
  detail: 160,
  messages: 110,
  person: 80,
  alias: 80,
  amount: 130,
  location: 120,
  tags: 100,
  debt: 56,
  action: 104,
};
const MIN_COLUMN_WIDTH = 48;
// v6: genişlikler artık yalnızca elle ayarlanan sütunlar için saklanır. Eski anahtardaki (v5) sıra korunur;
// oradaki genişlikler ise tüm sütunların sabit genişliği olduğu için alınmaz — sütunlar otomatik genişliğe geçer.
const COLUMNS_STORAGE_KEY = "mf-records-columns-v6";
const LEGACY_COLUMNS_STORAGE_KEY = "mf-records-columns-v5";

// Records tablosunun sütun düzeni: sıra, genişlik, başlığı sürükleyerek taşıma ve kenarından boyutlandırma.
export function useColumnLayout() {
  // Sütun sırası ve genişlikleri — Kasalar/Gelir/Gider üçünde de aynı
  // sütun kimlikleri geçerli olduğu için tek, paylaşılan bir tercih olarak
  // saklanır (kind'a göre ayrı değil).
  const [columnOrder, setColumnOrder] = useState<ColumnId[]>(DEFAULT_COLUMN_ORDER);
  // Yalnızca kullanıcının elle boyutlandırdığı sütunlar; diğerleri içeriğe göre otomatik.
  const [manualWidths, setManualWidths] = useState<Partial<Record<ColumnId, number>>>({});
  const [columnsLoaded, setColumnsLoaded] = useState(false);
  const [draggedColumn, setDraggedColumn] = useState<ColumnId | null>(null);
  const resizingRef = useRef<{ id: ColumnId; startX: number; startWidth: number } | null>(null);

  useEffect(() => {
    try {
      const current = localStorage.getItem(COLUMNS_STORAGE_KEY);
      const saved = current ?? localStorage.getItem(LEGACY_COLUMNS_STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved) as { order?: string[]; widths?: Partial<Record<string, number>> };
        if (Array.isArray(parsed.order)) {
          // Kaldırılan "Konu" sütunu kayıtlı sıralarda yerini (ve genişliğini) Detay'a bırakır.
          const savedOrder = parsed.order.includes("detail") ? parsed.order : parsed.order.map((id) => (id === "subject" ? "detail" : id));
          // Gizliyken kaydedilmiş dar Detay genişliği (110) yeni varsayılanı ezmesin.
          if (!parsed.order.includes("detail") && parsed.widths) {
            parsed.widths.detail = Math.max(parsed.widths.subject ?? 0, DEFAULT_COLUMN_WIDTHS.detail);
          }
          const valid = savedOrder.filter((id): id is ColumnId => (DEFAULT_COLUMN_ORDER as string[]).includes(id));
          const missing = DEFAULT_COLUMN_ORDER.filter((id) => !valid.includes(id));
          // Kayıtlı sırada hiç yoksa Detay/Not, Ana Başlık'ın hemen arkasına konur.
          if ((missing as string[]).includes("detail")) {
            const at = valid.indexOf("title");
            valid.splice(at < 0 ? valid.length : at + 1, 0, "detail");
            missing.splice(missing.indexOf("detail"), 1);
          }
          // Yeni "Rumuz" sütunu, kayıtlı sıralarda Kişi'nin hemen arkasına konur.
          if ((missing as string[]).includes("alias")) {
            const at = valid.indexOf("person");
            valid.splice(at < 0 ? valid.length : at + 1, 0, "alias");
            missing.splice(missing.indexOf("alias"), 1);
          }
          const merged = [...valid, ...missing];
          // Yeni "Borç" simge sütunu, kayıtlı sıralarda Etiket ile İşlem arasına konur.
          if ((missing as string[]).includes("debt")) {
            const without: ColumnId[] = merged.filter((id) => id !== "debt");
            const at = without.indexOf("action");
            without.splice(at < 0 ? without.length : at, 0, "debt");
            // eslint-disable-next-line react-hooks/set-state-in-effect -- localStorage yalnız tarayıcıda okunabilir; ilk render sunucu çıktısıyla aynı kalmalı (hydration)
            setColumnOrder(without);
          } else setColumnOrder(merged);
        }
        if (current && parsed.widths) {
          const widths = Object.fromEntries(
            Object.entries(parsed.widths).filter(([id, v]) => id in DEFAULT_COLUMN_WIDTHS && typeof v === "number"),
          ) as Partial<Record<ColumnId, number>>;
          setManualWidths(widths);
        }
      }
    } catch {
      // Corrupt/unavailable storage — defaults stay in place.
    }
    setColumnsLoaded(true);
  }, []);

  useEffect(() => {
    if (!columnsLoaded) return;
    try {
      localStorage.setItem(COLUMNS_STORAGE_KEY, JSON.stringify({ order: columnOrder, widths: manualWidths }));
    } catch {
      // Quota or private-mode failure — the layout just won't survive reload.
    }
  }, [columnOrder, manualWidths, columnsLoaded]);

  function reorderColumn(draggedId: ColumnId, targetId: ColumnId) {
    setColumnOrder((order) => {
      const from = order.indexOf(draggedId);
      const to = order.indexOf(targetId);
      if (from === -1 || to === -1 || from === to) return order;
      const next = [...order];
      next.splice(from, 1);
      next.splice(to, 0, draggedId);
      return next;
    });
  }

  function onResizeMove(e: MouseEvent) {
    const r = resizingRef.current;
    if (!r) return;
    const next = Math.max(MIN_COLUMN_WIDTH, Math.round(r.startWidth + (e.clientX - r.startX)));
    setManualWidths((w) => ({ ...w, [r.id]: next }));
  }
  function onResizeEnd() {
    resizingRef.current = null;
    window.removeEventListener("mousemove", onResizeMove);
    window.removeEventListener("mouseup", onResizeEnd);
  }
  // startWidth: sütunun o anki (otomatik ya da elle verilmiş) genişliği.
  function startResize(e: ReactMouseEvent, id: ColumnId, startWidth: number) {
    e.preventDefault();
    e.stopPropagation();
    resizingRef.current = { id, startX: e.clientX, startWidth };
    window.addEventListener("mousemove", onResizeMove);
    window.addEventListener("mouseup", onResizeEnd);
  }

  // Kenara çift tıklama: elle verilen genişlik silinir, sütun içeriğe göre otomatik genişliğe döner.
  function resetWidth(id: ColumnId) {
    setManualWidths((w) => {
      if (!(id in w)) return w;
      const next = { ...w };
      delete next[id];
      return next;
    });
  }

  return { columnOrder, manualWidths, columnsLoaded, draggedColumn, setDraggedColumn, reorderColumn, startResize, resetWidth };
}
