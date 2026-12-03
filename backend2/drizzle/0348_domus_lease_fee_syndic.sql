-- Domus : frais de bail types (syndic mensuel), lien paiement de loyer vers part syndic, gestionnaire de fonds.
-- Idempotent (INFORMATION_SCHEMA + PREPARE, CREATE TABLE IF NOT EXISTS). Aucune donnee inseree, rien de supprime.
-- Frais de bail : nature (syndic | other).
SET @col := (SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'real_estate_lease_fees' AND COLUMN_NAME = 'kind');
--> statement-breakpoint
SET @ddl := IF(@col = 0, 'ALTER TABLE `real_estate_lease_fees` ADD COLUMN `kind` varchar(20) NOT NULL DEFAULT ''other''', 'SELECT 1');
--> statement-breakpoint
PREPARE stmt FROM @ddl;
--> statement-breakpoint
EXECUTE stmt;
--> statement-breakpoint
DEALLOCATE PREPARE stmt;
--> statement-breakpoint
-- Part syndic encaissee avec un paiement de loyer (real_estate_rent_payments.id).
SET @col := (SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'real_estate_lease_fee_payments' AND COLUMN_NAME = 'rent_payment_id');
--> statement-breakpoint
SET @ddl := IF(@col = 0, 'ALTER TABLE `real_estate_lease_fee_payments` ADD COLUMN `rent_payment_id` bigint NULL', 'SELECT 1');
--> statement-breakpoint
PREPARE stmt FROM @ddl;
--> statement-breakpoint
EXECUTE stmt;
--> statement-breakpoint
DEALLOCATE PREPARE stmt;
--> statement-breakpoint
SET @idx := (SELECT COUNT(*) FROM INFORMATION_SCHEMA.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'real_estate_lease_fee_payments' AND INDEX_NAME = 'idx_relfp_rent_payment');
--> statement-breakpoint
SET @ddl := IF(@idx = 0, 'CREATE INDEX `idx_relfp_rent_payment` ON `real_estate_lease_fee_payments` (`rent_payment_id`)', 'SELECT 1');
--> statement-breakpoint
PREPARE stmt FROM @ddl;
--> statement-breakpoint
EXECUTE stmt;
--> statement-breakpoint
DEALLOCATE PREPARE stmt;
--> statement-breakpoint
-- Mouvement du fonds syndic correspondant.
SET @col := (SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'real_estate_lease_fee_payments' AND COLUMN_NAME = 'fund_movement_id');
--> statement-breakpoint
SET @ddl := IF(@col = 0, 'ALTER TABLE `real_estate_lease_fee_payments` ADD COLUMN `fund_movement_id` bigint NULL', 'SELECT 1');
--> statement-breakpoint
PREPARE stmt FROM @ddl;
--> statement-breakpoint
EXECUTE stmt;
--> statement-breakpoint
DEALLOCATE PREPARE stmt;
--> statement-breakpoint
-- Fonds : gestionnaire syndic (un par fonds, une personne peut en gerer plusieurs).
SET @col := (SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'real_estate_property_funds' AND COLUMN_NAME = 'manager_user_id');
--> statement-breakpoint
SET @ddl := IF(@col = 0, 'ALTER TABLE `real_estate_property_funds` ADD COLUMN `manager_user_id` bigint NULL', 'SELECT 1');
--> statement-breakpoint
PREPARE stmt FROM @ddl;
--> statement-breakpoint
EXECUTE stmt;
--> statement-breakpoint
DEALLOCATE PREPARE stmt;
--> statement-breakpoint
SET @idx := (SELECT COUNT(*) FROM INFORMATION_SCHEMA.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'real_estate_property_funds' AND INDEX_NAME = 'idx_repf_manager');
--> statement-breakpoint
SET @ddl := IF(@idx = 0, 'CREATE INDEX `idx_repf_manager` ON `real_estate_property_funds` (`manager_user_id`)', 'SELECT 1');
--> statement-breakpoint
PREPARE stmt FROM @ddl;
--> statement-breakpoint
EXECUTE stmt;
--> statement-breakpoint
DEALLOCATE PREPARE stmt;
--> statement-breakpoint
-- Fonds : declarations du gestionnaire soumises a approbation.
SET @col := (SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'real_estate_property_funds' AND COLUMN_NAME = 'require_approval');
--> statement-breakpoint
SET @ddl := IF(@col = 0, 'ALTER TABLE `real_estate_property_funds` ADD COLUMN `require_approval` tinyint NOT NULL DEFAULT 1', 'SELECT 1');
--> statement-breakpoint
PREPARE stmt FROM @ddl;
--> statement-breakpoint
EXECUTE stmt;
--> statement-breakpoint
DEALLOCATE PREPARE stmt;
--> statement-breakpoint
-- Mouvements : approbation.
SET @col := (SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'real_estate_fund_movements' AND COLUMN_NAME = 'approved_by');
--> statement-breakpoint
SET @ddl := IF(@col = 0, 'ALTER TABLE `real_estate_fund_movements` ADD COLUMN `approved_by` bigint NULL', 'SELECT 1');
--> statement-breakpoint
PREPARE stmt FROM @ddl;
--> statement-breakpoint
EXECUTE stmt;
--> statement-breakpoint
DEALLOCATE PREPARE stmt;
--> statement-breakpoint
SET @col := (SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'real_estate_fund_movements' AND COLUMN_NAME = 'approved_at');
--> statement-breakpoint
SET @ddl := IF(@col = 0, 'ALTER TABLE `real_estate_fund_movements` ADD COLUMN `approved_at` datetime NULL', 'SELECT 1');
--> statement-breakpoint
PREPARE stmt FROM @ddl;
--> statement-breakpoint
EXECUTE stmt;
--> statement-breakpoint
DEALLOCATE PREPARE stmt;
--> statement-breakpoint
-- Declarations du gestionnaire syndic. kind = tenant_syndic | expense | staff_payment. status = pending | approved | rejected | voided.
CREATE TABLE IF NOT EXISTS `real_estate_fund_declarations` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `organization_id` bigint NOT NULL DEFAULT 1,
  `fund_id` bigint NOT NULL,
  `property_id` bigint NULL,
  `kind` varchar(20) NOT NULL,
  `payload_json` json NULL,
  `amount` decimal(18,2) NOT NULL,
  `currency_id` bigint NOT NULL,
  `declared_date` date NOT NULL,
  `proof_url` varchar(500) NULL,
  `status` varchar(20) NOT NULL DEFAULT 'pending',
  `created_by` bigint NULL,
  `reviewed_by` bigint NULL,
  `reviewed_at` datetime NULL,
  `review_reason` varchar(500) NULL,
  `result_source_type` varchar(40) NULL,
  `result_source_id` bigint NULL,
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_refd_org_fund_status` (`organization_id`, `fund_id`, `status`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
