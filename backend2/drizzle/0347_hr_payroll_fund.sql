-- RH : fonds payeur (compte syndic) par defaut sur le contrat, copie sur la paie. Idempotent, aucune donnee.
SET @col := (SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'hr_contracts' AND COLUMN_NAME = 'fund_id');
--> statement-breakpoint
SET @ddl := IF(@col = 0, 'ALTER TABLE hr_contracts ADD COLUMN fund_id BIGINT NULL', 'SELECT 1');
--> statement-breakpoint
PREPARE stmt FROM @ddl;
--> statement-breakpoint
EXECUTE stmt;
--> statement-breakpoint
DEALLOCATE PREPARE stmt;
--> statement-breakpoint
SET @col := (SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'hr_payrolls' AND COLUMN_NAME = 'fund_id');
--> statement-breakpoint
SET @ddl := IF(@col = 0, 'ALTER TABLE hr_payrolls ADD COLUMN fund_id BIGINT NULL', 'SELECT 1');
--> statement-breakpoint
PREPARE stmt FROM @ddl;
--> statement-breakpoint
EXECUTE stmt;
--> statement-breakpoint
DEALLOCATE PREPARE stmt;
