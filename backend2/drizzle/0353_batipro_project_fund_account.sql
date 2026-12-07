-- BatiPro : compte reserve par chantier (sous-compte Asset Caisse chantier ...). Lien nullable, cree a la demande par le service.
-- Idempotent (INFORMATION_SCHEMA + PREPARE). Aucune donnee inseree ni modifiee.
SET @col_exists = (SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'batipro_projects' AND COLUMN_NAME = 'fund_account_id');
--> statement-breakpoint
SET @ddl = IF(@col_exists = 0, 'ALTER TABLE `batipro_projects` ADD COLUMN `fund_account_id` BIGINT NULL', 'SELECT 1');
--> statement-breakpoint
PREPARE stmt FROM @ddl;
--> statement-breakpoint
EXECUTE stmt;
--> statement-breakpoint
DEALLOCATE PREPARE stmt;
