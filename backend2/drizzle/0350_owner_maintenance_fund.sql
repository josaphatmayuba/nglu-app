-- Domus : compte maintenance par proprietaire (fonds de type maintenance dans real_estate_property_funds).
-- Idempotent (INFORMATION_SCHEMA + PREPARE). Aucune donnee inseree : les fonds sont crees a la premiere utilisation.
SET @col_exists = (SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'real_estate_property_funds' AND COLUMN_NAME = 'owner_id');
--> statement-breakpoint
SET @ddl = IF(@col_exists = 0, 'ALTER TABLE `real_estate_property_funds` ADD COLUMN `owner_id` BIGINT NULL', 'SELECT 1');
--> statement-breakpoint
PREPARE stmt FROM @ddl;
--> statement-breakpoint
EXECUTE stmt;
--> statement-breakpoint
DEALLOCATE PREPARE stmt;
--> statement-breakpoint
SET @idx_exists = (SELECT COUNT(*) FROM INFORMATION_SCHEMA.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'real_estate_property_funds' AND INDEX_NAME = 'idx_repf_owner');
--> statement-breakpoint
SET @ddl = IF(@idx_exists = 0, 'CREATE INDEX `idx_repf_owner` ON `real_estate_property_funds` (`organization_id`, `owner_id`)', 'SELECT 1');
--> statement-breakpoint
PREPARE stmt FROM @ddl;
--> statement-breakpoint
EXECUTE stmt;
--> statement-breakpoint
DEALLOCATE PREPARE stmt;
