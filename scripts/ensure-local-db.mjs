// "npm run dev" öncesinde (package.json "predev") yerel PostgreSQL'i kontrol eder, kapalıysa başlatır.
// Yalnız geliştirme içindir: canlı ortam "node server.mjs" ile açılır ve bu betiği hiç çalıştırmaz.
// DATABASE_URL bu bilgisayarı göstermiyorsa ya da taşınabilir PostgreSQL klasörü (LOCAL_PG_DIR, varsayılan
// ~/pgsql) yoksa hiçbir şey yapmaz. Başarısız olsa da uygulamanın açılmasını engellemez.
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { connect } from "node:net";
import { homedir } from "node:os";
import { join } from "node:path";

function localTarget() {
  try {
    const url = new URL(process.env.DATABASE_URL ?? "");
    const host = url.hostname.replace(/^\[|\]$/g, "");
    return ["localhost", "127.0.0.1", "::1"].includes(host) ? { host, port: Number(url.port) || 5432 } : null;
  } catch {
    return null;
  }
}

function isListening({ host, port }) {
  return new Promise((resolve) => {
    const socket = connect({ host, port });
    const done = (ok) => {
      socket.destroy();
      resolve(ok);
    };
    socket.setTimeout(2000, () => done(false));
    socket.once("connect", () => done(true));
    socket.once("error", () => done(false));
  });
}

async function waitListening(target, seconds) {
  for (let i = 0; i < seconds * 2; i++) {
    if (await isListening(target)) return true;
    await new Promise((r) => setTimeout(r, 500));
  }
  return false;
}

// Windows'ta sunucu, onu başlatan programdan (Claude uygulaması, terminal, geliştirme sunucusu) bağımsız açılmalı:
// doğrudan açılırsa o programın "iş nesnesine" (job object) girer, program kapanınca ya da güncellenince veritabanı
// da kayıt bırakmadan kapatılır. Öncelik, oturum açılışında da kullanılan Başlangıç kısayolu: Windows Gezgini onu
// kendi programı olarak açar (bu yolla açılan sunucu günlerce sorunsuz çalıştı). Kısayol yoksa WMI denenir;
// WMI ile açılan sunucu bir kez birkaç dakika sonra Ctrl+C sinyaliyle kapandı, bu yüzden yalnız yedek yoldur.
const STARTUP_SHORTCUT = join(
  process.env.APPDATA ?? join(homedir(), "AppData", "Roaming"),
  "Microsoft", "Windows", "Start Menu", "Programs", "Startup", "MF-V-01 PostgreSQL.lnk",
);
function startViaExplorer() {
  if (!existsSync(STARTUP_SHORTCUT)) return false;
  // explorer.exe işi açık Gezgin'e devredip hemen çıkar; çıkış kodu başarıyı göstermez, sonucu bağlantı denemesi söyler.
  spawnSync("explorer.exe", [STARTUP_SHORTCUT], { stdio: "ignore", windowsHide: true, timeout: 15_000 });
  return true;
}
// Başlatma isteği iletilemezse false.
function startDetachedWindows(pgCtl, args) {
  const quote = (a) => (/[\s"]/.test(a) ? `"${a.replace(/"/g, '\\"')}"` : a);
  const result = spawnSync(
    "powershell.exe",
    [
      "-NoProfile",
      "-NonInteractive",
      "-Command",
      "$r = Invoke-CimMethod -ClassName Win32_Process -MethodName Create -Arguments @{ CommandLine = $env:MFV_PG_CMD }; exit [int]$r.ReturnValue",
    ],
    { stdio: "ignore", windowsHide: true, timeout: 30_000, env: { ...process.env, MFV_PG_CMD: [pgCtl, ...args].map(quote).join(" ") } },
  );
  return result.status === 0;
}

const target = localTarget();
const pgDir = process.env.LOCAL_PG_DIR || join(homedir(), "pgsql");
const pgCtl = join(pgDir, "bin", process.platform === "win32" ? "pg_ctl.exe" : "pg_ctl");

if (target && existsSync(pgCtl) && !(await isListening(target))) {
  console.log("[veritabanı] Yerel PostgreSQL kapalı, başlatılıyor…");
  const log = join(pgDir, "postgres.log");
  const args = ["-D", join(pgDir, "data"), "-l", log, "-o", `-p ${target.port}`, "start"];
  const viaShortcut = process.platform === "win32" && startViaExplorer() && (await waitListening(target, 30));
  if (!viaShortcut && (process.platform !== "win32" || !startDetachedWindows(pgCtl, args))) {
    // stdio "ignore": Windows'ta sunucu açık kalan çıktı kanallarını devralır ve komut hiç bitmez.
    spawnSync(pgCtl, [...args.slice(0, -1), "-w", "-t", "60", "start"], { stdio: "ignore", windowsHide: true, timeout: 70_000 });
  }
  if (await waitListening(target, 60)) console.log("[veritabanı] Hazır.");
  else console.error(`[veritabanı] Başlatılamadı; giriş çalışmaz. Nedeni şu dosyanın sonunda yazar: ${log}`);
}
