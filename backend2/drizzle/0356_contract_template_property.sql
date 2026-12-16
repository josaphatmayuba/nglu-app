-- Modele de contrat reserve a un bien : property_id NULL = modele general. Idempotent (INFORMATION_SCHEMA + PREPARE). Aucune donnee inseree.
SET @c1 = (SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'real_estate_contract_templates' AND COLUMN_NAME = 'property_id');
--> statement-breakpoint
SET @d1 = IF(@c1 = 0, 'ALTER TABLE `real_estate_contract_templates` ADD COLUMN `property_id` BIGINT NULL', 'SELECT 1');
--> statement-breakpoint
PREPARE s1 FROM @d1;
--> statement-breakpoint
EXECUTE s1;
--> statement-breakpoint
DEALLOCATE PREPARE s1;
--> statement-breakpoint
SET @c2 = (SELECT COUNT(*) FROM INFORMATION_SCHEMA.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'real_estate_contract_templates' AND INDEX_NAME = 'idx_ret_org_property');
--> statement-breakpoint
SET @d2 = IF(@c2 = 0, 'CREATE INDEX `idx_ret_org_property` ON `real_estate_contract_templates` (`organization_id`, `property_id`)', 'SELECT 1');
--> statement-breakpoint
PREPARE s2 FROM @d2;
--> statement-breakpoint
EXECUTE s2;
--> statement-breakpoint
DEALLOCATE PREPARE s2;
