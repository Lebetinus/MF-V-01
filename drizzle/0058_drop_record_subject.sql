-- "Konu" alanı kaldırıldı; detay aynı ihtiyacı karşılıyor. Girilmiş konular bir yere taşınmadan silinir.
ALTER TABLE "records" DROP COLUMN "subject";
