-- "Konu" alanı kaldırıldı; detay aynı ihtiyacı karşılıyor. Girilmiş konular kaybolmasın diye önce detaya taşınır:
-- detay boşsa konu detay olur, doluysa (konu zaten içinde geçmiyorsa) konu detayın başına ayrı satır olarak eklenir.
UPDATE "records" SET "detail" = CASE
    WHEN btrim("detail") = '' THEN "subject"
    ELSE "subject" || E'\n' || "detail"
  END
  WHERE btrim("subject") <> '' AND strpos("detail", "subject") = 0;--> statement-breakpoint
ALTER TABLE "records" DROP COLUMN "subject";
