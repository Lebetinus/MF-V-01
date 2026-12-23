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

const target = localTarget();
const pgDir = process.env.LOCAL_PG_DIR || join(homedir(), "pgsql");
const pgCtl = join(pgDir, "bin", process.platform === "win32" ? "pg_ctl.exe" : "pg_ctl");

if (target && existsSync(pgCtl) && !(await isListening(target))) {
  console.log("[veritabanı] Yerel PostgreSQL kapalı, başlatılıyor…");
  const log = join(pgDir, "postgres.log");
  // stdio "ignore": Windows'ta sunucu açık kalan çıktı kanallarını devralır ve komut hiç bitmez.
  spawnSync(pgCtl, ["-D", join(pgDir, "data"), "-l", log, "-o", `-p ${target.port}`, "-w", "-t", "60", "start"], {
    stdio: "ignore",
    windowsHide: true,
    timeout: 70_000,
  });
  if (await isListening(target)) console.log("[veritabanı] Hazır.");
  else console.error(`[veritabanı] Başlatılamadı; giriş çalışmaz. Nedeni şu dosyanın sonunda yazar: ${log}`);
}
