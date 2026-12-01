-- Domus : montant d origine et taux de change sur les couts de maintenance. Idempotent, aucune donnee.
SET @col := (SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'real_estate_maintenance_costs' AND COLUMN_NAME = 'original_amount');
--> statement-breakpoint
SET @ddl := IF(@col = 0, 'ALTER TABLE real_estate_maintenance_costs ADD COLUMN original_amount DECIMAL(15,2) NULL', 'SELECT 1');
--> statement-breakpoint
PREPARE stmt FROM @ddl;
--> statement-breakpoint
EXECUTE stmt;
--> statement-breakpoint
DEALLOCATE PREPARE stmt;
--> statement-breakpoint
SET @col := (SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'real_estate_maintenance_costs' AND COLUMN_NAME = 'original_currency_id');
--> statement-breakpoint
SET @ddl := IF(@col = 0, 'ALTER TABLE real_estate_maintenance_costs ADD COLUMN original_currency_id BIGINT NULL', 'SELECT 1');
--> statement-breakpoint
PREPARE stmt FROM @ddl;
--> statement-breakpoint
EXECUTE stmt;
--> statement-breakpoint
DEALLOCATE PREPARE stmt;
--> statement-breakpoint
SET @col := (SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'real_estate_maintenance_costs' AND COLUMN_NAME = 'exchange_rate');
--> statement-breakpoint
SET @ddl := IF(@col = 0, 'ALTER TABLE real_estate_maintenance_costs ADD COLUMN exchange_rate DECIMAL(20,10) NULL', 'SELECT 1');
--> statement-breakpoint
PREPARE stmt FROM @ddl;
--> statement-breakpoint
EXECUTE stmt;
--> statement-breakpoint
DEALLOCATE PREPARE stmt;
--> statement-breakpoint
SET @col := (SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'real_estate_maintenance_costs' AND COLUMN_NAME = 'exchange_rate_date');
--> statement-breakpoint
SET @ddl := IF(@col = 0, 'ALTER TABLE real_estate_maintenance_costs ADD COLUMN exchange_rate_date DATE NULL', 'SELECT 1');
--> statement-breakpoint
PREPARE stmt FROM @ddl;
--> statement-breakpoint
EXECUTE stmt;
--> statement-breakpoint
DEALLOCATE PREPARE stmt;
