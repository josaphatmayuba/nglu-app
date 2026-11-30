-- Domus : charges communes payees par un fonds syndic (fund_id, periode, modele source). Idempotent, aucune donnee.
SET @col := (SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'real_estate_property_expenses' AND COLUMN_NAME = 'fund_id');
--> statement-breakpoint
SET @ddl := IF(@col = 0, 'ALTER TABLE real_estate_property_expenses ADD COLUMN fund_id BIGINT NULL', 'SELECT 1');
--> statement-breakpoint
PREPARE stmt FROM @ddl;
--> statement-breakpoint
EXECUTE stmt;
--> statement-breakpoint
DEALLOCATE PREPARE stmt;
--> statement-breakpoint
SET @col := (SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'real_estate_property_expenses' AND COLUMN_NAME = 'charge_period');
--> statement-breakpoint
SET @ddl := IF(@col = 0, 'ALTER TABLE real_estate_property_expenses ADD COLUMN charge_period VARCHAR(7) NULL', 'SELECT 1');
--> statement-breakpoint
PREPARE stmt FROM @ddl;
--> statement-breakpoint
EXECUTE stmt;
--> statement-breakpoint
DEALLOCATE PREPARE stmt;
--> statement-breakpoint
SET @col := (SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'real_estate_property_expenses' AND COLUMN_NAME = 'template_id');
--> statement-breakpoint
SET @ddl := IF(@col = 0, 'ALTER TABLE real_estate_property_expenses ADD COLUMN template_id BIGINT NULL', 'SELECT 1');
--> statement-breakpoint
PREPARE stmt FROM @ddl;
--> statement-breakpoint
EXECUTE stmt;
--> statement-breakpoint
DEALLOCATE PREPARE stmt;
--> statement-breakpoint
SET @idx := (SELECT COUNT(*) FROM INFORMATION_SCHEMA.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'real_estate_property_expenses' AND INDEX_NAME = 'uq_repe_template_period');
--> statement-breakpoint
SET @ddl := IF(@idx = 0, 'ALTER TABLE real_estate_property_expenses ADD UNIQUE INDEX uq_repe_template_period (template_id, charge_period)', 'SELECT 1');
--> statement-breakpoint
PREPARE stmt FROM @ddl;
--> statement-breakpoint
EXECUTE stmt;
--> statement-breakpoint
DEALLOCATE PREPARE stmt;
--> statement-breakpoint
SET @idx := (SELECT COUNT(*) FROM INFORMATION_SCHEMA.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'real_estate_property_expenses' AND INDEX_NAME = 'idx_repe_fund');
--> statement-breakpoint
SET @ddl := IF(@idx = 0, 'ALTER TABLE real_estate_property_expenses ADD INDEX idx_repe_fund (organization_id, fund_id)', 'SELECT 1');
--> statement-breakpoint
PREPARE stmt FROM @ddl;
--> statement-breakpoint
EXECUTE stmt;
--> statement-breakpoint
DEALLOCATE PREPARE stmt;
