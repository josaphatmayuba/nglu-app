-- Domus : compte source d un versement de maintenance (fonds debite). NULL = tresorerie classique (caisse/banque).
-- Idempotent (INFORMATION_SCHEMA + PREPARE). Aucune donnee inseree.
SET @col_exists = (SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'real_estate_maintenance_cost_payments' AND COLUMN_NAME = 'source_fund_id');
--> statement-breakpoint
SET @ddl = IF(@col_exists = 0, 'ALTER TABLE `real_estate_maintenance_cost_payments` ADD COLUMN `source_fund_id` BIGINT NULL', 'SELECT 1');
--> statement-breakpoint
PREPARE stmt FROM @ddl;
--> statement-breakpoint
EXECUTE stmt;
--> statement-breakpoint
DEALLOCATE PREPARE stmt;
