-- Domus : marqueur explicite de la source d un versement de maintenance (fund | treasury).
-- NULL = historique sans source : un versement owner_kept sans fonds ni marqueur compte comme debit du compte maintenance du proprietaire.
-- Idempotent (INFORMATION_SCHEMA + PREPARE). Aucune donnee inseree ni modifiee.
SET @col_exists = (SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'real_estate_maintenance_cost_payments' AND COLUMN_NAME = 'source_kind');
--> statement-breakpoint
SET @ddl = IF(@col_exists = 0, 'ALTER TABLE `real_estate_maintenance_cost_payments` ADD COLUMN `source_kind` VARCHAR(20) NULL', 'SELECT 1');
--> statement-breakpoint
PREPARE stmt FROM @ddl;
--> statement-breakpoint
EXECUTE stmt;
--> statement-breakpoint
DEALLOCATE PREPARE stmt;
