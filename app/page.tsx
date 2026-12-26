"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { LanguageSetup, Login } from "./components/Login";
import { ProfileModal } from "./components/ProfileModal";
import { Dashboard } from "./components/Dashboard";
import { Records } from "./components/Records";
import { KasaPermissions } from "./components/KasaPermissions";
import { recordEditCheck } from "./lib/kasaAccess";
import { RecordModal } from "./components/records/RecordModal";
import { DebtMarkModal } from "./components/DebtMarkModal";
import { FxConvertModal } from "./components/FxModals";
import { useDraggableModals, DeleteConfirmModal } from "./components/shared";
import { Archive } from "./components/Archive";
import { Activity } from "./components/Activity";
import { ReportBuilder } from "./components/ReportBuilder";
import { Notes } from "./components/Notes";
import { DebtDetail } from "./components/DebtDetail";
import { Analysis, type AnalysisTab } from "./components/Analysis";
import { AreaDetails } from "./components/AreaDetails";
import { RecentMovements } from "./components/RecentMovements";
import { Comments } from "./components/Comments";
import { Users } from "./components/Users";
import { Settings } from "./components/Settings";
import { Guide } from "./components/Guide";
import { MoneyLanguage } from "./components/Money";
import { tx, localizedProfileName, localizedRole, kbGroupLogo, nav, disabledPages } from "./lib/i18n";
import { normalizeRecord } from "./lib/finance";
import { defaultTypography, typographyVariables } from "./lib/typography";
import { adminOnlyPages } from "./lib/types";
import { notify } from "./lib/notify";
import type {
  ArchiveItem,
  CashAccountSummary,
  CashTransfer,
  FinanceNote,
  Kind,
  Language,
  NoteRelation,
  NoteColumn,
  RecordAttachment,
  NoteStatus,
  Page,
  PreparedReport,
  Profile,
  RecordItem,
  RecordsView,
  TypographySettings,
  UserAccount,
  KasaSection,
} from "./lib/types";

export default function Home() {
  useDraggableModals();
  const [signedIn, setSignedIn] = useState(false);
  const [page, setPage] = useState<Page>("cash");
  const [pageHistory, setPageHistory] = useState<Page[]>([]);
  const [reportTab, setReportTab] = useState<"prepare" | "upload">("prepare");
  // Ana Sayfa kartlarından Analiz sayfasına geçerken hangi sekme ve dönemin açılacağı.
  const [analysisFocus, setAnalysisFocus] = useState<{ tab: AnalysisTab; period: string | null; nonce: number }>({ tab: "summary", period: null, nonce: 0 });
  function openAnalysis(tab: AnalysisTab, period: string | null) {
    setAnalysisFocus((f) => ({ tab, period, nonce: f.nonce + 1 }));
    goPage("analysis");
  }
  // Menüden Kasa Kontrol Merkezi'ne her basışta artar: bir kasanın içindeyken de kasa panosuna dönülür
  // (sayfa kimliği aynı kaldığı için goPage tek başına bir şey değiştirmez).
  const [kasaHomeSignal, setKasaHomeSignal] = useState(0);
  function openFromMenu(next: Page) {
    if (next === "cash") {
      setKasaHomeSignal((n) => n + 1);
      if (page === "cash") window.scrollTo({ top: 0 });
    }
    goPage(next);
  }
  function goPage(next: Page) {
    if (next === page) return;
    setPageHistory((h) => [...h.slice(-29), page]);
    setPage(next);
  }
  function goBack() {
    const previous = pageHistory[pageHistory.length - 1];
    if (!previous) return;
    setPageHistory(pageHistory.slice(0, -1));
    setPage(previous);
  }
  const [records, setRecords] = useState<RecordItem[]>([]);
  // İlk veri (kayıtlar + kasalar + çalışma alanları) geldi mi: gelene kadar Kasa Kontrol Merkezi "Gösterilecek kasa yok"
  // yerine "Yükleniyor…" gösterir. Üçü hangi yoldan (açılış paketi /api/bootstrap ya da 5 sn'lik yenileme) önce gelirse
  // yeterlidir: bootstrap arşivi de taşıdığı için yavaş bağlantıda çok daha geç bitebiliyor.
  const [dataReady, setDataReady] = useState(false);
  const firstLoad = useRef({ records: false, cash: false, sections: false });
  function markLoaded(part: "records" | "cash" | "sections") {
    firstLoad.current[part] = true;
    const f = firstLoad.current;
    if (f.records && f.cash && f.sections) setDataReady(true);
  }
  function resetLoaded() {
    firstLoad.current = { records: false, cash: false, sections: false };
    setDataReady(false);
  }
  const [archive, setArchive] = useState<ArchiveItem[]>([]);
  // Arşiv bootstrap'ta gelmez (canlıda yanıtın en büyük parçasıydı): Arşiv sayfası açılınca yüklenir.
  const [archiveLoaded, setArchiveLoaded] = useState(false);
  const [notes, setNotes] = useState<FinanceNote[]>([]);
  const [noteColumns, setNoteColumns] = useState<NoteColumn[]>([]);
  const [exchangeRates, setExchangeRates] = useState<Record<string, number>>({});
  const [rateInfo, setRateInfo] = useState<{ manual: Record<string, number>; auto: Record<string, number>; date: string | null }>({ manual: {}, auto: {}, date: null });
  const [noteDeleteId, setNoteDeleteId] = useState<number | null>(null);
  const [logo, setLogo] = useState("");
  const [company, setCompany] = useState("Maliye-Finans");
  // item: düzenlenen kayıt; copy: "Benzerini kaydet" ile bilgileri yeni kayda kopyalanan kayıt.
  const [modal, setModal] = useState<{ kind: Kind; item?: RecordItem; copy?: RecordItem; cashAccount?: string } | null>(
    null,
  );
  const [recordsSearch, setRecordsSearch] = useState("");
  // Both start at a fixed, SSR-safe default and are corrected from
  // localStorage in an effect after mount (same pattern as uiZoom below) —
  // reading localStorage during the initial render would make the client's
  // first render disagree with the server-rendered HTML and break hydration.
  const [language, setLanguage] = useState<Language>("tr");
  // Gates the first-run LanguageSetup screen — shown once, before the first
  // sign-in, whenever this browser has never had a language chosen.
  const [languageChosen, setLanguageChosen] = useState(true);
  const [profile, setProfile] = useState<Profile>({
    name: "Admin",
    username: "admin",
    role: "Yönetici",
    avatar: "",
    isAdmin: true,
    isSuperAdmin: false,
    permissions: [],
    dashboardIncludedUserIds: [],
  });
  const [users, setUsers] = useState<UserAccount[]>([]);
  const [cashAccounts, setCashAccounts] = useState<CashAccountSummary[]>([]);
  // Ayarlar > Bölümler: yönetici tanımlı kasa/gelir/gider bölümleri (her biri sayfalarda yeni bir kutu ekler).
  const [sections, setSections] = useState<KasaSection[]>([]);
  // Kasa Kontrol Merkezi: çalışma alanlarının elle sıralaması (genel / liste / rj / sec-<id> anahtarları).
  const [workspaceOrder, setWorkspaceOrder] = useState<string[]>([]);
  const [cashTransfers, setCashTransfers] = useState<CashTransfer[]>([]);
  // Düzenleme penceresindeki "Borç" bölümünden açılan borç penceresinin kaydı.
  const [debtMarkFromEdit, setDebtMarkFromEdit] = useState<RecordItem | null>(null);
  // Düzenleme penceresindeki "Kur" bölümünden açılan "Dolara çevir" penceresinin kaydı.
  const [convertFromEdit, setConvertFromEdit] = useState<RecordItem | null>(null);
  // Badge next to "Yorumlar" in the sidebar — comments on records this user
  // can see that they haven't opened yet (see app/api/comments/unread-count
  // and the per-record/read-all "mark read" endpoints Comments.tsx calls).
  const [unreadCommentsCount, setUnreadCommentsCount] = useState(0);
  async function refreshUnreadCommentsCount() {
    try {
      const response = await fetch("/api/comments/unread-count");
      const data = await response.json().catch(() => ({}));
      if (response.ok) setUnreadCommentsCount(data.count ?? 0);
    } catch {
      // Leave the last known count in place.
    }
  }
  useEffect(() => {
    if (!signedIn) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- veri yükleme/periyodik tazeleme; setState fetch sonucunda çalışır
    refreshUnreadCommentsCount();
    const interval = setInterval(refreshUnreadCommentsCount, 45000);
    return () => clearInterval(interval);
  }, [signedIn]);
  // Badge next to "Mali Özel Notlar" — same idea as unreadCommentsCount, but
  // per-note (bkz. app/api/notes/unread-count, app/api/_lib/notes.ts).
  const [unreadNotesCount, setUnreadNotesCount] = useState(0);
  async function refreshUnreadNotesCount() {
    try {
      const response = await fetch("/api/notes/unread-count");
      const data = await response.json().catch(() => ({}));
      if (response.ok) setUnreadNotesCount(data.count ?? 0);
    } catch {
      // Leave the last known count in place.
    }
  }
  useEffect(() => {
    if (!signedIn) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- veri yükleme/periyodik tazeleme; setState fetch sonucunda çalışır
    refreshUnreadNotesCount();
    const interval = setInterval(refreshUnreadNotesCount, 45000);
    return () => clearInterval(interval);
  }, [signedIn]);
  // Kullanıcılar sayfasındaki çevrimiçi noktası — admin için tüm o an aktif
  // kullanıcıları, herkes için sadece kendi id'sini döner (bkz.
  // /api/users/online). Aynı 45s ritmiyle yenilenir, bu istek zaten her
  // oturumun lastSeenAt'ini de güncelliyor (see getSessionUser).
  const [onlineUserIds, setOnlineUserIds] = useState<number[]>([]);
  async function refreshOnlineUsers() {
    try {
      const response = await fetch("/api/users/online");
      const data = await response.json().catch(() => ({}));
      if (response.ok) setOnlineUserIds(data.onlineUserIds ?? []);
    } catch {
      // Leave the last known set in place.
    }
  }
  useEffect(() => {
    if (!signedIn) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- veri yükleme/periyodik tazeleme; setState fetch sonucunda çalışır
    refreshOnlineUsers();
    const interval = setInterval(refreshOnlineUsers, 45000);
    return () => clearInterval(interval);
  }, [signedIn]);
  // Kasa/Gelir/Gider/Ana Sayfa, kullanıcının görebildiği tüm kasaları birlikte gösterir
  // (kullanıcı başına hangi kasaların görüneceği Ayarlar > Kasa Erişimi'nden belirlenir).
  const contextRecords = records;
  const contextCashAccounts = cashAccounts;
  const canEditRecord = useMemo(() => recordEditCheck(cashAccounts), [cashAccounts]);
  const dashboardRecords = records;
  const [profileOpen, setProfileOpen] = useState(false);
  const [profileModal, setProfileModal] = useState(false);
  // Süper admin bir kullanıcının gözüyle salt okunur bakıyorsa dolu (bkz. /api/admin/view-as).
  const [viewAs, setViewAs] = useState<{ viewerName: string | null } | null>(null);
  const [preparedReports, setPreparedReports] = useState<PreparedReport[]>([]);
  const [typography, setTypography] = useState<TypographySettings>(defaultTypography);
  const [uiZoom, setUiZoom] = useState(100);
  const [sidebarCompact, setSidebarCompact] = useState(false);

  useEffect(() => {
    const saved = localStorage.getItem("mf-language");
    if (saved === "en" || saved === "ku" || saved === "tr") {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- localStorage yalnız tarayıcıda okunabilir; ilk render sunucu çıktısıyla aynı kalmalı (hydration)
      setLanguage(saved);
      setLanguageChosen(true);
    } else {
      setLanguageChosen(false);
    }
  }, []);

  // Updates the active language, remembers it as this browser's pre-login
  // default, and — once signed in — persists it to the user's own account
  // so it follows them to any device (see PUT /api/profile below).
  function changeLanguage(next: Language) {
    setLanguage(next);
    setLanguageChosen(true);
    // Salt okunur görünümde dil yalnız bu ekranda değişir: ne kullanıcının hesabına ne tarayıcıya yazılır.
    if (viewAs) return;
    try {
      localStorage.setItem("mf-language", next);
    } catch {}
    if (signedIn) {
      fetch("/api/profile", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: profile.name, avatar: profile.avatar, language: next }),
      }).catch(() => {});
    }
  }

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const response = await fetch("/api/auth/session");
        if (cancelled) return;
        if (response.ok) {
          const data = await response.json();
          setProfile((current) => ({ ...current, ...data.profile }));
          setViewAs(data.viewAs ?? null);
          setSignedIn(true);
          const savedLanguage = data.profile?.language;
          if (savedLanguage === "en" || savedLanguage === "ku" || savedLanguage === "tr") {
            setLanguage(savedLanguage);
            setLanguageChosen(true);
            // Görünüm modunda görüntülenen kullanıcının dili bu tarayıcının tercihine yazılmaz.
            if (!data.viewAs) {
              try {
                localStorage.setItem("mf-language", savedLanguage);
              } catch {}
            }
          }
        } else {
          setSignedIn(false);
        }
      } catch {
        if (!cancelled) setSignedIn(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!signedIn) return;
    let cancelled = false;
    (async () => {
      try {
        const response = await fetch("/api/bootstrap");
        if (cancelled || !response.ok) return;
        const data = await response.json();
        setRecords((data.records ?? []).map(normalizeRecord));
        markLoaded("records");
        setNotes((data.notes ?? []).map((note: FinanceNote | string, index: number) =>
          typeof note === "string"
            ? { id: Date.now() + index, title: "Mali Not", content: note, status: "important" as NoteStatus, relation: "none" as NoteRelation, relationDetail: "", assignedUserIds: [], isArchived: false, archivedAt: null, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() }
            : { ...note, relation: note.relation ?? "none", relationDetail: note.relationDetail ?? "", assignedUserIds: note.assignedUserIds ?? [], isArchived: note.isArchived ?? false, archivedAt: note.archivedAt ?? null },
        ));
        if (Array.isArray(data.preparedReports)) setPreparedReports(data.preparedReports);
        if (Array.isArray(data.users)) setUsers(data.users);
        refreshCashTransfers();
        refreshNotes();
        if (Array.isArray(data.noteColumns)) setNoteColumns(data.noteColumns);
        if (data.settings) {
          setCompany(data.settings.company ?? "Maliye-Finans");
          setLogo(data.settings.logo ?? "");
          // Language is per-user now (applied at sign-in from
          // profile.language) — settings.language is only the pre-login
          // default and is intentionally not applied here.
          setTypography({ ...defaultTypography, ...(data.settings.typography ?? {}) });
        }
        await Promise.all([refreshCashAccounts(), refreshSections()]);
      } catch {
      } finally {
        if (!cancelled) setDataReady(true);
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- yalnız oturum açılınca/kapanınca çalışır; refresh* fonksiyonları her render'da yeniden oluşur
  }, [signedIn]);

  useEffect(() => {
    const savedZoom = Number(localStorage.getItem("mf-ui-zoom") || "100");
    // eslint-disable-next-line react-hooks/set-state-in-effect -- localStorage yalnız tarayıcıda okunabilir; ilk render sunucu çıktısıyla aynı kalmalı (hydration)
    if ([80, 90, 100, 110, 125].includes(savedZoom)) setUiZoom(savedZoom);
  }, []);

  useEffect(() => {
    const syncCompact = () => setSidebarCompact(window.innerWidth <= 1050);
    syncCompact();
    window.addEventListener("resize", syncCompact);
    return () => window.removeEventListener("resize", syncCompact);
  }, []);

  useEffect(() => {
    localStorage.setItem("mf-ui-zoom", String(uiZoom));
    if (uiZoom === 100) {
      document.documentElement.style.removeProperty("zoom");
    } else {
      document.documentElement.style.setProperty("zoom", String(uiZoom / 100));
    }
    return () => {
      document.documentElement.style.removeProperty("zoom");
    };
  }, [uiZoom]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!event.ctrlKey) return;
      const levels = [80, 90, 100, 110, 125];
      if (event.key === "+" || event.key === "=") {
        event.preventDefault();
        setUiZoom((current) => levels.find((level) => level > current) ?? 125);
      } else if (event.key === "-") {
        event.preventDefault();
        setUiZoom((current) => [...levels].reverse().find((level) => level < current) ?? 80);
      } else if (event.key === "0") {
        event.preventDefault();
        setUiZoom(100);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  function canAccess(pageId: Page) {
    if (disabledPages.includes(pageId)) return false;
    if (profile.isAdmin) return true;
    if (pageId === "dashboard") return true;
    // Every signed-in user may open Kullanıcılar to view/edit their own
    // account — Users.tsx itself limits a non-admin to just that.
    if (pageId === "users") return true;
    // Kullanım Kılavuzu is pure static help content, no real data — every
    // signed-in user can open it regardless of their page permissions.
    if (pageId === "guide") return true;
    // Borç Detay: kasalar arası borçlar Gider/Kasa kayıtlarından türetilir; bu sayfalardan birine izni olan görebilir.
    // Analiz: kasa/gelir/gider kayıtlarından türetilir; bu sayfalardan birine izni olan görebilir.
    // Tüm Kasa Hareketleri: kasaların gelir/gider kayıtlarının birleşik listesi; bu sayfalardan birine izni olan görebilir.
    if (pageId === "movements") return profile.permissions.includes("income") || profile.permissions.includes("expense") || profile.permissions.includes("cash");
    if (pageId === "areaDetails") return profile.permissions.includes("income") || profile.permissions.includes("expense") || profile.permissions.includes("cash");
    if (pageId === "analysis") return profile.permissions.includes("income") || profile.permissions.includes("expense") || profile.permissions.includes("cash");
    if (pageId === "debts") return profile.permissions.includes("expense") || profile.permissions.includes("cash");
    if (adminOnlyPages.includes(pageId)) return false;
    return profile.permissions.includes(pageId);
  }

  // Erişimi olmayan bir sayfada kalınmaz (ör. yetkisi değişen kullanıcı). Render sırasında yapılır:
  // yetkisiz sayfa bir kare bile çizilmez, verisini de istemez.
  // Açılış sayfası: Kasa Kontrol Merkezi; izni yoksa menüdeki ilk erişilebilir sayfa (Kullanım Kılavuzu herkese açık).
  const homePage: Page = canAccess("cash") ? "cash" : (nav.find((n) => !["income", "expense", "users"].includes(n.id) && canAccess(n.id))?.id ?? "guide");
  if (signedIn && page !== homePage && !canAccess(page)) setPage(homePage);

  const noRecordRight = tx(language, "Bu kasada kayıt yapma yetkiniz yok. Kasada yetkili biri \"Paylaş\" penceresinden size \"Tam yetki\" verebilir.", "You are not allowed to record in this cash account. Someone with full access can give you \"Full access\" in the \"Share\" window.", "Destûra te ya tomarkirinê di vê qaseyê de tune. Kesek destûrdar dikare di pencereya \"Parve bike\" de \"Destûra tam\" bide te.");
  async function saveRecord(next: Omit<RecordItem, "id">, id?: number) {
    markWrite();
    try {
      const response = await fetch(id ? `/api/records/${id}` : "/api/records", {
        method: id ? "PUT" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(next),
      });
      if (!response.ok) {
        if (response.status === 409) {
          notify(tx(language, "Bu kayıt siz düzenlerken başka bir kullanıcı tarafından değiştirildi. Lütfen sayfayı yenileyip tekrar deneyin.", "This record was changed by another user while you were editing it. Please refresh and try again.", "Dema te ev qeyd sererast dikir, bikarhênerek din ew guherand. Ji kerema xwe rûpelê nûve bike û dîsa biceribîne."));
          return;
        }
        if (response.status === 403) {
          const info = await response.json().catch(() => ({}));
          notify(info.error && info.error !== "Forbidden" ? info.error : noRecordRight);
          return;
        }
        notify(tx(language, "Kayıt kaydedilemedi. Lütfen tekrar deneyin.", "The record could not be saved. Please try again.", "Qeyd nehat tomarkirin. Ji kerema xwe dîsa biceribîne."));
        return;
      }
      const data = await response.json();
      markWrite();
      setRecords((r) => (id ? r.map((x) => (x.id === id ? data.record : x)) : [data.record, ...r]));
      if (data.archiveEntry) setArchive((a) => [data.archiveEntry, ...a]);
      setModal(null);
    } catch {
      notify(tx(language, "Kayıt kaydedilemedi. Lütfen tekrar deneyin.", "The record could not be saved. Please try again.", "Qeyd nehat tomarkirin. Ji kerema xwe dîsa biceribîne."));
    }
  }
  // Arka plan yenilemesi için ortak çekici. İki şeyi engeller:
  //  1) Veri değişmemişse (yanıt metni bir öncekiyle aynı) state'e dokunulmaz → her 5 sn'de tüm uygulamanın
  //     yeniden çizilmesi (Chrome'da yazarken/kaydederken takılma) olmaz.
  //  2) İstek uçuştayken yerelde bir kayıt/güncelleme yapıldıysa (writeEpoch değişti) eski yanıt atılır → kaydedilen
  //     değişiklik eski veriyle ezilmez, ekran geri sıçramaz.
  //  3) Sunucu her GET yanıtına bir ETag koyar; bir önceki ETag gönderilir ve veri değişmediyse sunucu
  //     gövdesiz 304 döner → her 5 sn'de tüm kayıtların (ekleriyle) yeniden indirilmesi önlenir.
  //  4) 401 = oturum sona ermiş: bayat veri göstermek yerine kullanıcı uyarılıp giriş ekranına alınır.
  const lastSig = useRef<Record<string, string>>({});
  const lastEtag = useRef<Record<string, string>>({});
  const writeEpoch = useRef(0);
  const markWrite = () => { writeEpoch.current += 1; };
  const sessionExpiredShown = useRef(false);
  function handleSessionExpired() {
    if (sessionExpiredShown.current) return;
    sessionExpiredShown.current = true;
    lastSig.current = {};
    lastEtag.current = {};
    resetArchive();
    setProfileOpen(false);
    setSignedIn(false);
    resetLoaded();
    notify(tx(language, "Oturumunuz sona erdi. Lütfen yeniden giriş yapın.", "Your session has expired. Please sign in again.", "Danişîna te bi dawî bû. Ji kerema xwe dîsa têkeve."));
  }
  async function fetchChanged(key: string, url: string): Promise<Record<string, unknown> | null> {
    const epoch = writeEpoch.current;
    try {
      const etag = lastEtag.current[key];
      const response = await fetch(url, etag ? { headers: { "If-None-Match": etag } } : undefined);
      if (response.status === 304) return null;
      if (response.status === 401) {
        handleSessionExpired();
        return null;
      }
      if (!response.ok) return null;
      const text = await response.text();
      if (epoch !== writeEpoch.current) return null;
      const nextEtag = response.headers.get("ETag");
      if (nextEtag) lastEtag.current[key] = nextEtag;
      if (lastSig.current[key] === text) return null;
      lastSig.current[key] = text;
      return JSON.parse(text);
    } catch {
      return null;
    }
  }
  async function refreshSections() {
    const data = await fetchChanged("sections", "/api/sections");
    if (data && Array.isArray(data.sections)) setSections(data.sections as KasaSection[]);
    const order = await fetchChanged("cash-order", "/api/cash-order");
    if (order && Array.isArray(order.workspaceOrder)) setWorkspaceOrder(order.workspaceOrder as string[]);
    markLoaded("sections");
  }
  async function refreshCashAccounts() {
    const data = await fetchChanged("cash-accounts", "/api/cash-accounts");
    if (data && Array.isArray(data.cashAccounts)) setCashAccounts(data.cashAccounts as CashAccountSummary[]);
    markLoaded("cash");
  }
  async function refreshRecords() {
    const data = await fetchChanged("records", "/api/records");
    if (data && Array.isArray(data.records)) setRecords((data.records as RecordItem[]).map(normalizeRecord));
    markLoaded("records");
  }
  async function refreshCashTransfers() {
    const data = await fetchChanged("cash-transfers", "/api/cash-transfers");
    if (data && Array.isArray(data.cashTransfers)) setCashTransfers(data.cashTransfers as CashTransfer[]);
  }
  async function refreshAfterCashTransfer() {
    await Promise.all([refreshRecords(), refreshCashAccounts(), refreshCashTransfers()]);
  }
  async function refreshExchangeRates() {
    const data = await fetchChanged("exchange-rates", "/api/exchange-rates") as { rates?: Record<string, number>; manual?: Record<string, number>; auto?: Record<string, number>; date?: string | null } | null;
    if (!data) return;
    if (data.rates) setExchangeRates(data.rates);
    setRateInfo({ manual: data.manual ?? {}, auto: data.auto ?? {}, date: data.date ?? null });
  }
  async function refreshNoteColumns() {
    const data = await fetchChanged("note-columns", "/api/note-columns");
    if (data && Array.isArray(data.columns)) setNoteColumns(data.columns as NoteColumn[]);
  }
  async function refreshNotes() {
    const data = await fetchChanged("notes", "/api/notes");
    if (data && Array.isArray(data.notes)) setNotes(data.notes as FinanceNote[]);
  }
  async function refreshArchive() {
    const data = await fetchChanged("archive", "/api/archive");
    if (data && Array.isArray(data.archive)) {
      setArchive((data.archive as ArchiveItem[]).map((x) => ({ ...x, old: normalizeRecord(x.old) })));
    }
    setArchiveLoaded(true);
  }
  // Oturum kapanınca arşiv unutulur: sonraki girişte (belki başka kullanıcı) Arşiv sayfası yeniden yükler.
  function resetArchive() {
    delete lastSig.current.archive;
    delete lastEtag.current.archive;
    setArchive([]);
    setArchiveLoaded(false);
  }
  // Arka plan döngüsü arşivi yalnız Arşiv sayfası açıkken yeniler; döngü oturum boyunca tek kez kurulduğu için
  // açık sayfa bir ref üzerinden okunur.
  const pageRef = useRef(page);
  useEffect(() => {
    pageRef.current = page;
  }, [page]);
  useEffect(() => {
    if (!signedIn || page !== "archive") return;
    (async () => {
      await refreshArchive();
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- yalnız Arşiv sayfası açılınca çalışır; refreshArchive her render'da yeniden oluşur
  }, [signedIn, page]);
  // Başka bir kullanıcının yaptığı değişikliklerin manuel "yenile" olmadan
  // kendiliğinden görünmesi için: oturum açıkken ana veriler düzenli
  // aralıklarla arka planda yeniden çekilir. Zaten mevcut olan
  // refreshX() yardımcıları burada yeniden kullanılıyor — hepsi tam bir
  // state değişimi yapar, sayfa hiçbir zaman elle yenilenmek zorunda kalmaz.
  useEffect(() => {
    if (!signedIn) return;
    // Chrome aynı sunucuya en fazla 6 eşzamanlı bağlantı açar. Önceden 8 istek aynı anda çıkıp kullanıcının
    // "Kaydet/Güncelle" isteğini kuyruğa sokuyordu (takılma). Şimdi istekler SIRAYLA gider (tek bağlantı), sık değişenler
    // her turda, nadir değişenler (bölümler, sütunlar, kurlar, arşiv) 6 turda bir yenilenir; çakışan turlar atlanır.
    let running = false;
    let tick = 0;
    let lastRun = 0;
    const sync = async (force = false) => {
      if (document.hidden || running) return;
      const now = Date.now();
      // focus + visibilitychange art arda tetiklenir; 2 sn içinde ikinci tur çalıştırılmaz.
      if (!force && now - lastRun < 2000) return;
      running = true;
      lastRun = now;
      try {
        await refreshRecords();
        await refreshCashAccounts();
        await refreshCashTransfers();
        await refreshNotes();
        if (tick % 6 === 0) {
          await refreshSections();
          await refreshNoteColumns();
          await refreshExchangeRates();
          if (pageRef.current === "archive") await refreshArchive();
        }
        tick += 1;
      } finally {
        running = false;
      }
    };
    const interval = setInterval(() => { void sync(true); }, 5000);
    const onWake = () => { void sync(false); };
    document.addEventListener("visibilitychange", onWake);
    window.addEventListener("focus", onWake);
    return () => {
      clearInterval(interval);
      document.removeEventListener("visibilitychange", onWake);
      window.removeEventListener("focus", onWake);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signedIn]);
  async function checkPassword(password: string) {
    try {
      const response = await fetch("/api/auth/verify-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password }),
      });
      if (!response.ok) return false;
      const data = await response.json();
      return Boolean(data.valid);
    } catch {
      return false;
    }
  }
  async function removeRecord(item: RecordItem, reason: string) {
    markWrite();
    try {
      const response = await fetch(`/api/records/${item.id}?reason=${encodeURIComponent(reason)}`, { method: "DELETE" });
      if (!response.ok) {
        // 409: ör. geri ödemesi yapılmış bir borcu silmek — sunucunun açıklaması gösterilir.
        const info = response.status === 409 ? await response.json().catch(() => ({})) : {};
        notify(info.error === "Forbidden" ? noRecordRight : info.error || tx(language, "Kayıt silinemedi. Lütfen tekrar deneyin.", "The record could not be deleted. Please try again.", "Qeyd nehat jêbirin. Ji kerema xwe dîsa biceribîne."));
        return;
      }
      const data = await response.json();
      // Kasa aktarımı ya da borç işlemi silinince iki taraf birlikte silinir (removedRecordIds).
      const removedIds = new Set<number>(Array.isArray(data.removedRecordIds) ? data.removedRecordIds : [item.id]);
      const archived = Array.isArray(data.archiveEntries) ? data.archiveEntries : data.archiveEntry ? [data.archiveEntry] : [];
      if (archived.length) setArchive((a) => [...archived, ...a]);
      setRecords((r) => r.filter((x) => !removedIds.has(x.id)));
      if (Array.isArray(data.removedRecordIds)) void refreshAfterCashTransfer();
    } catch {
      notify(tx(language, "Kayıt silinemedi. Lütfen tekrar deneyin.", "The record could not be deleted. Please try again.", "Qeyd nehat jêbirin. Ji kerema xwe dîsa biceribîne."));
    }
  }
  async function importRecords(items: Omit<RecordItem, "id">[]) {
    try {
      const response = await fetch("/api/records/import", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ items }),
      });
      if (!response.ok) {
        notify(tx(language, "Kayıtlar içe aktarılamadı. Lütfen tekrar deneyin.", "The records could not be imported. Please try again.", "Qeyd nehatin têxistin. Ji kerema xwe dîsa biceribîne."));
        return;
      }
      const data = await response.json();
      setRecords((r) => [...(data.records ?? []), ...r]);
    } catch {
      notify(tx(language, "Kayıtlar içe aktarılamadı. Lütfen tekrar deneyin.", "The records could not be imported. Please try again.", "Qeyd nehatin têxistin. Ji kerema xwe dîsa biceribîne."));
    }
  }
  function uploadLogo(file?: File) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => setLogo(String(reader.result));
    reader.readAsDataURL(file);
  }

  const noteSaveError = tx(language, "Not kaydedilemedi.", "The note could not be saved.", "Nîşe nehat tomarkirin.");
  async function createNote(input: Partial<FinanceNote>) {
    markWrite();
    try {
      const response = await fetch("/api/notes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(input),
      });
      if (!response.ok) return notify(noteSaveError);
      const data = await response.json();
      markWrite();
      setNotes((n) => [data.note, ...n]);
    } catch {
      notify(noteSaveError);
    }
  }
  async function updateNote(note: FinanceNote & { addAttachments?: RecordAttachment[]; removeAttachmentIndexes?: number[] }) {
    markWrite();
    try {
      const response = await fetch(`/api/notes/${note.id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(note),
      });
      if (!response.ok) return notify(noteSaveError);
      const data = await response.json();
      markWrite();
      setNotes((n) => n.map((x) => (x.id === note.id ? data.note : x)));
    } catch {
      notify(noteSaveError);
    }
  }
  async function deleteNote(id: number, reason: string) {
    markWrite();
    try {
      const response = await fetch(`/api/notes/${id}?reason=${encodeURIComponent(reason)}`, { method: "DELETE" });
      if (!response.ok) return notify(noteSaveError);
      setNotes((n) => n.filter((x) => x.id !== id));
    } catch {
      notify(noteSaveError);
    }
  }
  // "Arşivle" (Notes.tsx) / "Geri Al" (Archive.tsx) — aynı not, sadece
  // isArchived bayrağı değişiyor; updateNote'un mevcut PUT+state güncelleme
  // mantığını yeniden kullanıyor.
  async function archiveNote(id: number, archived: boolean) {
    const note = notes.find((x) => x.id === id);
    if (!note) return;
    await updateNote({ ...note, isArchived: archived });
  }
  // Notlar sayfası açılınca çağrılır — tüm (arşivlenmemiş) notları bu
  // kullanıcı için okundu işaretler ve rozeti günceller.
  async function markNotesRead() {
    try {
      const response = await fetch("/api/notes/read-all", { method: "POST" });
      if (response.ok) {
        setNotes((n) => n.map((x) => ({ ...x, isUnread: false })));
        refreshUnreadNotesCount();
      }
    } catch {}
  }

  const reportSaveError = tx(language, "Rapor kaydedilemedi.", "The report could not be saved.", "Rapor nehat tomarkirin.");
  async function createPreparedReport(report: PreparedReport) {
    try {
      const response = await fetch("/api/prepared-reports", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(report),
      });
      if (!response.ok) return notify(reportSaveError);
      const data = await response.json();
      setPreparedReports((current) => [data.preparedReport, ...current]);
    } catch {
      notify(reportSaveError);
    }
  }
  async function updatePreparedReport(report: PreparedReport) {
    try {
      const response = await fetch(`/api/prepared-reports/${report.id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(report),
      });
      if (!response.ok) return notify(reportSaveError);
      const data = await response.json();
      setPreparedReports((current) => current.map((x) => (x.id === report.id ? data.preparedReport : x)));
    } catch {
      notify(reportSaveError);
    }
  }
  async function deletePreparedReport(id: string, reason: string) {
    try {
      const response = await fetch(`/api/prepared-reports/${id}?reason=${encodeURIComponent(reason)}`, { method: "DELETE" });
      if (!response.ok) return notify(reportSaveError);
      setPreparedReports((current) => current.filter((x) => x.id !== id));
    } catch {
      notify(reportSaveError);
    }
  }

  async function signIn(username: string, password: string): Promise<string | null> {
    try {
      const response = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username: username.trim(), password }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        return data.error || tx(language, "Kullanıcı adı veya şifre hatalı.", "Incorrect username or password.", "Navê bikarhêner an şîfre şaş e.");
      }
      setProfile((current) => ({ ...current, ...data.profile }));
      sessionExpiredShown.current = false;
      setSignedIn(true);
      const savedLanguage = data.profile?.language;
      if (savedLanguage === "en" || savedLanguage === "ku" || savedLanguage === "tr") {
        setLanguage(savedLanguage);
        setLanguageChosen(true);
        try {
          localStorage.setItem("mf-language", savedLanguage);
        } catch {}
      }
      return null;
    } catch {
      return tx(language, "Bağlantı hatası. Lütfen tekrar deneyin.", "Connection error. Please try again.", "Xeletiya girêdanê. Ji kerema xwe dîsa biceribîne.");
    }
  }
  async function signOut() {
    try {
      await fetch("/api/auth/logout", { method: "POST" });
    } catch {}
    // Görünüm modunda Çıkış yalnız görünümü kapatır: süper adminin kendi oturumuna dönülür.
    if (viewAs) {
      window.location.reload();
      return;
    }
    resetArchive();
    setProfileOpen(false);
    setSignedIn(false);
    resetLoaded();
  }

  async function exitViewAs() {
    try {
      await fetch("/api/admin/view-as", { method: "DELETE" });
    } catch {}
    window.location.reload();
  }

  if (!signedIn && !languageChosen) {
    return <LanguageSetup onChoose={changeLanguage} />;
  }

  if (!signedIn)
    return (
      <Login language={language} setLanguage={changeLanguage} onSignIn={signIn} />
    );

  return (
    <div className={`appShell ${sidebarCompact ? "sidebarCompact" : ""}`} style={typographyVariables(typography)}>
      <aside className="sidebar">
        <button
          type="button"
          className="sidebarToggle"
          onClick={() => setSidebarCompact((current) => !current)}
          title={tx(language, "Menüyü daralt / genişlet", "Collapse / expand menu", "Menûyê teng / fireh bike")}
          aria-label={tx(language, "Menüyü daralt / genişlet", "Collapse / expand menu", "Menûyê teng / fireh bike")}
        >
          {sidebarCompact ? "»" : "«"}
        </button>
        <div className="brand">
          {logo ? (
            <img src={logo} alt={tx(language, "Logo", "Logo", "Logo")} />
          ) : (
            <img src={kbGroupLogo} alt={tx(language, "KB Group logosu", "KB Group logo", "Logoya KB Group")} />
          )}
          <div>
            <strong>{company}</strong>
            <small>
              {tx(
                language,
                "Finans Yönetimi",
                "Finance Management",
                "Rêveberiya Darayî",
              )}
            </small>
          </div>
        </div>
        <nav aria-label={tx(language, "Bölümler", "Sections", "Beş")}>
          {(() => {
            // Lacivert Prestij: menü Yönetim / Operasyon / Belgeler / Sistem gruplarına ayrılır.
            const groups: { key: string; label: string; ids: string[] }[] = [
              { key: "management", label: tx(language, "Yönetim", "Management", "Rêvebirin"), ids: ["dashboard", "analysis", "cash", "movements", "areaDetails"] },
              { key: "operations", label: tx(language, "Operasyon", "Operations", "Operasyon"), ids: ["income", "expense", "debts"] },
              { key: "documents", label: tx(language, "Belgeler", "Documents", "Belge"), ids: ["reportBuilder", "notes", "comments", "activity", "archive"] },
              { key: "system", label: tx(language, "Sistem", "System", "Pergal"), ids: ["settings", "guide"] },
            ];
            const hidden = ["income", "expense", "users"];
            const visible = nav.filter((n) => !hidden.includes(n.id) && canAccess(n.id));
            const placed = new Set(groups.flatMap((g) => g.ids));
            const rest = visible.filter((n) => !placed.has(n.id)).map((n) => n.id);
            if (rest.length) groups[groups.length - 1].ids.push(...rest);
            return groups.map((g) => {
              const items = g.ids.map((id) => visible.find((n) => n.id === id)).filter((n): n is NonNullable<typeof n> => Boolean(n));
              if (!items.length) return null;
              return (
                <div key={g.key} className="navGroup">
                  <span className="navGroupLabel">{g.label}</span>
                  {items.map((n) => (
                    <div key={n.id}>
                      <button
                        className={page === n.id ? "active" : ""}
                        aria-current={page === n.id ? "page" : undefined}
                        onClick={() => openFromMenu(n.id)}
                      >
                        <i>{n.icon}</i>
                        <span>{n.label[language]}</span>
                        {n.id === "comments" && unreadCommentsCount > 0 && (
                          <b className="navBadge">{unreadCommentsCount}</b>
                        )}
                        {n.id === "notes" && unreadNotesCount > 0 && (
                          <b className="navBadge">{unreadNotesCount}</b>
                        )}
                      </button>
                    </div>
                  ))}
                </div>
              );
            });
          })()}
        </nav>
        <div className="developerCredit">
          <img src={kbGroupLogo} alt={tx(language, "KB Group logosu", "KB Group logo", "Logoya KB Group")} />
          <small>
            {tx(
              language,
              "KB Group Tarafından Geliştirilmiştir.",
              "Developed by KB Group.",
              "Ji hêla KB Group ve hatiye pêşxistin.",
            )}
          </small>
        </div>
      </aside>
      <MoneyLanguage.Provider value={language}>
      <main>
        {viewAs && (
          <div className="viewAsBanner" role="status">
            <span>
              👁{" "}
              {tx(language, "Şu an", "You are viewing as", "Tu niha wek")} <b>{profile.name}</b>{" "}
              {tx(
                language,
                "kullanıcısının gözüyle görüntülüyorsunuz. Salt okunur: hiçbir değişiklik kaydedilmez, kullanıcı bunu görmez.",
                "— read-only: nothing is saved and the user does not see this.",
                "dibînî. Tenê-xwendin: tiştek nayê tomarkirin û bikarhêner vê nabîne.",
              )}
            </span>
            <button type="button" onClick={() => void exitViewAs()}>
              {tx(language, "Görünümden çık", "Exit view", "Ji dîtinê derkeve")}
            </button>
          </div>
        )}
        <header>
          <div className="headerTitleRow">
            {pageHistory.length > 0 && (
              <button
                type="button"
                className="pageBack"
                onClick={goBack}
                title={tx(language, "Önceki sayfaya dön", "Back to the previous page", "Vegere rûpela berê")}
                aria-label={tx(language, "Önceki sayfaya dön", "Back to the previous page", "Vegere rûpela berê")}
              >
                ←
              </button>
            )}
            <h1>
              {nav.find((n) => n.id === page)?.label[language]}
            </h1>
            {page === "cash" && (
              <p className="pageHint">
                {tx(
                  language,
                  "Her kasa bir çalışma alanına bağlıdır; kasanın ⋯ menüsünden başka alana taşıyabilirsiniz.",
                  "Every cash account belongs to a workspace; use the ⋯ menu on a card to move it.",
                  "Di nav qada xebatê de çend qase hene. Her qase girêdayî qada xebatê ye; qaseyê hilbijêre û bi “⇄ Bibe qada xebatê” bibe cihekî din.",
                )}
              </p>
            )}
            {(page === "income" || page === "expense") && (
              <div className="headerSearch">
                <span>⌕</span>
                <input
                  value={recordsSearch}
                  onChange={(e) => setRecordsSearch(e.target.value)}
                  placeholder={tx(
                    language,
                    "Kayıtlarda ara…",
                    "Search records…",
                    "Di qeydan de bigere…",
                  )}
                />
              </div>
            )}
          </div>
          <div className="headerActions">
            {onlineUserIds.length > 0 && (
              <div className="headerOnlineUsers">
                {users
                  .filter((u) => onlineUserIds.includes(u.id))
                  .slice(0, 4)
                  .map((u) => (
                    <span
                      key={u.id}
                      className="headerOnlineAvatar"
                      title={`${u.name} — ${tx(language, "Çevrimiçi", "Online", "Girêdayî")}`}
                    >
                      {u.name.slice(0, 1).toUpperCase()}
                      <i className="headerOnlineDot" />
                    </span>
                  ))}
                {onlineUserIds.length > 4 && (
                  <span className="headerOnlineAvatar headerOnlineMore">+{onlineUserIds.length - 4}</span>
                )}
              </div>
            )}
            <div className="zoomControl" title={tx(language, "Ekran ölçeği (Ctrl + / Ctrl -)", "Interface zoom (Ctrl + / Ctrl -)", "Mezinahiya dîmenderê (Ctrl + / Ctrl -)")}>
              <button type="button" onClick={() => setUiZoom((current) => [125, 110, 100, 90, 80].find((level) => level < current) ?? 80)} aria-label={tx(language, "Küçült", "Zoom out", "Biçûk bike")}>−</button>
              <select value={uiZoom} onChange={(e) => setUiZoom(Number(e.target.value))} aria-label={tx(language, "Ekran ölçeği", "Interface zoom", "Mezinahiya dîmenderê")}>
                {[80, 90, 100, 110, 125].map((level) => <option key={level} value={level}>%{level}</option>)}
              </select>
              <button type="button" onClick={() => setUiZoom((current) => [80, 90, 100, 110, 125].find((level) => level > current) ?? 125)} aria-label={tx(language, "Büyüt", "Zoom in", "Mezin bike")}>+</button>
            </div>
            <label className="language">
              <span>◎</span>
              <select
                aria-label="Dil seçimi"
                value={language}
                onChange={(e) => changeLanguage(e.target.value as Language)}
              >
                <option value="tr">Türkçe</option>
                <option value="en">English</option>
                <option value="ku">Kurdî</option>
              </select>
            </label>
            <div className="profileWrap">
              <button
                className="profile"
                onClick={() => setProfileOpen((x) => !x)}
                aria-expanded={profileOpen}
              >
                {profile.avatar ? (
                  <img
                    className="profilePhoto"
                    src={profile.avatar}
                    alt="Kullanıcı avatarı"
                  />
                ) : (
                  <b>
                    {localizedProfileName(profile.name, language)
                      .slice(0, 1)
                      .toUpperCase()}
                  </b>
                )}
                <div>
                  <strong>
                    {localizedProfileName(profile.name, language)}
                  </strong>
                  <small>{localizedRole(profile.role, language)}</small>
                </div>
                <i>⌄</i>
              </button>
              {profileOpen && (
                <div className="profileMenu">
                  <div>
                    <b>@{profile.username}</b>
                    <small>
                      {language === "tr"
                        ? "Oturum açan kullanıcı"
                        : language === "en"
                          ? "Signed-in user"
                          : "Bikarhênerê têketî"}
                    </small>
                  </div>
                  <button
                    onClick={() => {
                      setProfileModal(true);
                      setProfileOpen(false);
                    }}
                  >
                    ✎{" "}
                    {language === "tr"
                      ? "Bilgilerimi Düzenle"
                      : language === "en"
                        ? "Edit My Profile"
                        : "Profîla Min Biguherîne"}
                  </button>
                  <button className="signOut" onClick={signOut}>
                    ↪{" "}
                    {language === "tr"
                      ? "Oturumu Kapat"
                      : language === "en"
                        ? "Sign Out"
                        : "Derkeve"}
                  </button>
                </div>
              )}
            </div>
          </div>
        </header>
        <section className="content">
          {page === "dashboard" && (
            <Dashboard records={dashboardRecords} language={language} goTo={goPage} onOpenAnalysis={openAnalysis} exchangeRates={exchangeRates} rateInfo={rateInfo} cashTransfers={cashTransfers} myCashAccountIds={cashAccounts.map((a) => a.id)} profileName={profile.name} onTransfersChanged={refreshAfterCashTransfer} />
          )}
          {(["cash", "income", "expense"] as Page[]).includes(page) && (
            <Records
              language={language}
              kind={page as RecordsView}
              homeSignal={kasaHomeSignal}
              // Kasa Kontrol Merkezi tüm gelir/gider kayıtlarını kasalarına göre gösterir; Gelir/Gider sayfaları yalnız kendi türünü.
              records={page === "cash" ? contextRecords : contextRecords.filter((x) => x.kind === page)}
              allRecords={contextRecords}
              onAdd={(addKind, cashAccount) => setModal({ kind: addKind, cashAccount })}
              onEdit={(item) => setModal({ kind: item.kind, item })}
              onCopy={(item) => setModal({ kind: item.kind, copy: item })}
              onDelete={removeRecord}
              onImport={importRecords}
              onRefreshData={() => { refreshRecords(); refreshCashAccounts(); refreshSections(); }}
              sections={sections}
              workspaceOrder={workspaceOrder}
              loading={!dataReady}
              isSuperAdmin={profile.isSuperAdmin}
              onGoUpload={() => { setReportTab("upload"); goPage("reportBuilder"); }}
              checkPassword={checkPassword}
              cashAccounts={contextCashAccounts}
              users={users}
              onCashAccountsChange={setCashAccounts}
              search={recordsSearch}
              setSearch={setRecordsSearch}
              cashTransfers={cashTransfers}
              onTransfersChanged={refreshAfterCashTransfer}
              onCommentsRead={refreshUnreadCommentsCount}
              readOnly={false}
              canEditRecord={canEditRecord}
              notes={notes}
              exchangeRates={exchangeRates}
            />
          )}
          {page === "reportBuilder" && (
            <ReportBuilder
              language={language}
              records={records}
              preparedReports={preparedReports}
              onCreateReport={createPreparedReport}
              onUpdateReport={updatePreparedReport}
              onDeleteReport={deletePreparedReport}
              profile={profile}
              checkPassword={checkPassword}
              cashAccounts={contextCashAccounts}
              sections={sections}
              tab={reportTab}
              onTabChange={setReportTab}
              onDataChanged={() => { refreshRecords(); refreshCashAccounts(); refreshSections(); }}
            />
          )}
          {page === "movements" && (
            <RecentMovements
              language={language}
              records={contextRecords}
              cashAccounts={contextCashAccounts}
              // "Kullanıcı gözüyle gör" salt okunurdur; düzenleme yalnız o türün iznine sahip olana açılır.
              canEditRecord={(x) => !viewAs && (profile.isAdmin || profile.permissions.includes(x.kind)) && canEditRecord(x)}
              onEdit={(item) => setModal({ kind: item.kind, item })}
              onCommentsRead={refreshUnreadCommentsCount}
            />
          )}
          {page === "areaDetails" && (
            <AreaDetails
              records={contextRecords}
              cashAccounts={contextCashAccounts}
              sections={sections}
              workspaceOrder={workspaceOrder}
              language={language}
              exchangeRates={exchangeRates}
              isSuperAdmin={profile.isSuperAdmin}
              goTo={goPage}
              canEditRecord={(x) => !viewAs && (profile.isAdmin || profile.permissions.includes(x.kind)) && canEditRecord(x)}
              onEdit={(item) => setModal({ kind: item.kind, item })}
              canRename={!viewAs && (profile.isAdmin || profile.permissions.includes("expense"))}
              onRecordsChanged={() => { refreshRecords(); if (archiveLoaded) refreshArchive(); }}
            />
          )}
          {page === "analysis" && (
            <Analysis
              key={analysisFocus.nonce}
              records={dashboardRecords}
              language={language}
              exchangeRates={exchangeRates}
              initialTab={analysisFocus.tab}
              initialPeriod={analysisFocus.period}
              goTo={goPage}
              cashTransfers={cashTransfers}
            />
          )}
          {page === "debts" && (
            <DebtDetail
              records={dashboardRecords}
              language={language}
              cashAccounts={contextCashAccounts}
              // "Kullanıcı gözüyle gör" salt okunurdur: borç düğmeleri gizlenir (sunucu da yazmayı reddeder).
              readOnly={Boolean(viewAs)}
              onChanged={refreshAfterCashTransfer}
            />
          )}
          {page === "notes" && (
            <Notes
              language={language}
              notes={notes}
              noteColumns={noteColumns}
              currentUserId={users.find((u) => u.username === profile.username)?.id ?? 0}
              users={users}
              onCreateNote={createNote}
              onUpdateNote={updateNote}
              onDeleteNote={(id) => setNoteDeleteId(id)}
              onArchiveNote={archiveNote}
              onMarkAllRead={markNotesRead}
            />
          )}
          {page === "comments" && <Comments language={language} records={records} onRead={refreshUnreadCommentsCount} />}
          {page === "activity" && <Activity language={language} />}
          {page === "archive" && (
            <Archive language={language} rows={archive} loading={!archiveLoaded} cashAccounts={contextCashAccounts} notes={notes} preparedReports={preparedReports} onUnarchiveNote={(id) => archiveNote(id, false)} />
          )}
          {page === "users" && (
            <Users
              language={language}
              users={users}
              setUsers={setUsers}
              currentUsername={profile.username}
              currentUserIsAdmin={profile.isAdmin}
              currentUserIsSuperAdmin={profile.isSuperAdmin}
              checkPassword={checkPassword}
              onlineUserIds={onlineUserIds}
              sections={sections}
            />
          )}
          {page === "settings" && (
            <Settings
              language={language}
              company={company}
              setCompany={setCompany}
              logo={logo}
              setLogo={setLogo}
              uploadLogo={uploadLogo}
              typography={typography}
              setTypography={setTypography}
              checkPassword={checkPassword}
              isSuperAdmin={profile.isSuperAdmin}
              sections={sections}
              onSectionsChanged={() => { refreshSections(); refreshCashAccounts(); refreshRecords(); }}
              noteColumns={noteColumns}
              onNoteColumnsChanged={refreshNoteColumns}
              rateInfo={rateInfo}
              onExchangeRatesChanged={() => refreshExchangeRates()}
              kasaPermsPanel={<KasaPermissions language={language} users={users} sections={sections} onChanged={() => { refreshCashAccounts(); }} />}
              usersPanel={
                <Users
                  language={language}
                  users={users}
                  setUsers={setUsers}
                  currentUsername={profile.username}
                  currentUserIsAdmin={profile.isAdmin}
                  currentUserIsSuperAdmin={profile.isSuperAdmin}
                  checkPassword={checkPassword}
                  onlineUserIds={onlineUserIds}
                  sections={sections}
                />
              }
            />
          )}
          {page === "guide" && <Guide language={language} />}
        </section>
      </main>
      {modal && (
        <RecordModal
          language={language}
          kind={modal.kind}
          initial={modal.item}
          copyFrom={modal.copy}
          prefillCashAccount={modal.cashAccount}
          records={records}
          onCreateNote={createNote}
          onClose={() => setModal(null)}
          onSave={saveRecord}
          cashAccounts={cashAccounts}
          sections={sections}
          onOpenDebt={
            // Borç bilgisi yalnız kayıtlı, bir kasaya bağlı ve kasa aktarımı olmayan kayıtta açılır; düzenleme penceresi
            // kapanır (kaydedilmemiş değişiklikler bırakılır) ve borç penceresi açılır.
            modal.item && modal.item.cashAccountId != null && !modal.item.fxRole && canEditRecord(modal.item) && !cashTransfers.some((t) => t.fromRecordId === modal.item!.id || t.toRecordId === modal.item!.id)
              ? () => { const item = modal.item!; setModal(null); setDebtMarkFromEdit(item); }
              : undefined
          }
          onOpenConvert={
            // Borç, aktarım ve döviz bozdurma kayıtları çevrilmez (tutarları başka kayıtlara bağlıdır).
            modal.item && !modal.item.debtRole && !modal.item.fxRole && !cashTransfers.some((t) => t.fromRecordId === modal.item!.id || t.toRecordId === modal.item!.id)
              ? () => { const item = modal.item!; setModal(null); setConvertFromEdit(item); }
              : undefined
          }
        />
      )}
      {convertFromEdit && (
        <FxConvertModal
          language={language}
          record={convertFromEdit}
          exchangeRates={exchangeRates}
          onDone={refreshAfterCashTransfer}
          onClose={() => setConvertFromEdit(null)}
        />
      )}
      {debtMarkFromEdit && (
        <DebtMarkModal
          language={language}
          record={debtMarkFromEdit}
          records={records}
          cashAccounts={cashAccounts}
          onDone={refreshAfterCashTransfer}
          onClose={() => setDebtMarkFromEdit(null)}
        />
      )}
      {noteDeleteId !== null && (
        <DeleteConfirmModal
          language={language}
          itemLabel={notes.find((n) => n.id === noteDeleteId)?.title || tx(language, "Not", "Note", "Nîşe")}
          checkPassword={checkPassword}
          onClose={() => setNoteDeleteId(null)}
          onConfirm={(reason) => {
            const id = noteDeleteId;
            setNoteDeleteId(null);
            deleteNote(id, reason);
          }}
        />
      )}
      {profileModal && (
        <ProfileModal
          profile={profile}
          language={language}
          onClose={() => setProfileModal(false)}
          onSave={async (next) => {
            try {
              const response = await fetch("/api/profile", {
                method: "PUT",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ name: next.name, avatar: next.avatar }),
              });
              if (response.ok) {
                const data = await response.json();
                setProfile((current) => ({ ...current, ...data.profile }));
              }
            } catch {}
            setProfileModal(false);
          }}
        />
      )}
      </MoneyLanguage.Provider>
    </div>
  );
}
