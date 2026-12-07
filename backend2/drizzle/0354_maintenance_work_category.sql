-- Domus : poste de travaux (work_category) par ligne de cout de maintenance + poste par defaut du ticket.
-- Colonnes nullables, aucune donnee inseree ni modifiee (la reprise des lignes existantes est un script a part).
-- Idempotent (INFORMATION_SCHEMA + PREPARE).
SET @col_exists = (SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'real_estate_maintenance_costs' AND COLUMN_NAME = 'work_category');
--> statement-breakpoint
SET @ddl = IF(@col_exists = 0, 'ALTER TABLE `real_estate_maintenance_costs` ADD COLUMN `work_category` VARCHAR(40) NULL', 'SELECT 1');
--> statement-breakpoint
PREPARE stmt FROM @ddl;
--> statement-breakpoint
EXECUTE stmt;
--> statement-breakpoint
DEALLOCATE PREPARE stmt;
--> statement-breakpoint
SET @col_exists2 = (SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'real_estate_maintenance_requests' AND COLUMN_NAME = 'default_work_category');
--> statement-breakpoint
SET @ddl2 = IF(@col_exists2 = 0, 'ALTER TABLE `real_estate_maintenance_requests` ADD COLUMN `default_work_category` VARCHAR(40) NULL', 'SELECT 1');
--> statement-breakpoint
PREPARE stmt2 FROM @ddl2;
--> statement-breakpoint
EXECUTE stmt2;
--> statement-breakpoint
DEALLOCATE PREPARE stmt2;
