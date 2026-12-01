-- Domus : compte syndic commun a plusieurs biens, multi-devises, journal des mouvements.
-- Idempotent (CREATE TABLE IF NOT EXISTS, colonnes via INFORMATION_SCHEMA + PREPARE). Aucune donnee inseree.
-- Solde = SUM(credit) - SUM(debit) par currency_id, mouvements status true. Pas de suppression physique.
-- Fonds : property_id devient optionnel (fonds commun scope shared). Type bigint conserve, donnees intactes.
SET @col := (SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'real_estate_property_funds' AND COLUMN_NAME = 'property_id' AND IS_NULLABLE = 'NO');
--> statement-breakpoint
SET @ddl := IF(@col = 1, 'ALTER TABLE `real_estate_property_funds` MODIFY COLUMN `property_id` bigint NULL', 'SELECT 1');
--> statement-breakpoint
PREPARE stmt FROM @ddl;
--> statement-breakpoint
EXECUTE stmt;
--> statement-breakpoint
DEALLOCATE PREPARE stmt;
--> statement-breakpoint
-- Fonds : portee. scope = property | shared.
SET @col := (SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'real_estate_property_funds' AND COLUMN_NAME = 'scope');
--> statement-breakpoint
SET @ddl := IF(@col = 0, 'ALTER TABLE `real_estate_property_funds` ADD COLUMN `scope` varchar(20) NOT NULL DEFAULT ''property''', 'SELECT 1');
--> statement-breakpoint
PREPARE stmt FROM @ddl;
--> statement-breakpoint
EXECUTE stmt;
--> statement-breakpoint
DEALLOCATE PREPARE stmt;
--> statement-breakpoint
-- Fonds : sous-compte de tresorerie du fonds.
SET @col := (SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'real_estate_property_funds' AND COLUMN_NAME = 'treasury_sub_account_id');
--> statement-breakpoint
SET @ddl := IF(@col = 0, 'ALTER TABLE `real_estate_property_funds` ADD COLUMN `treasury_sub_account_id` bigint NULL', 'SELECT 1');
--> statement-breakpoint
PREPARE stmt FROM @ddl;
--> statement-breakpoint
EXECUTE stmt;
--> statement-breakpoint
DEALLOCATE PREPARE stmt;
--> statement-breakpoint
-- Fonds : sous-compte de contrepartie (dette envers les coproprietaires).
SET @col := (SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'real_estate_property_funds' AND COLUMN_NAME = 'counterpart_sub_account_id');
--> statement-breakpoint
SET @ddl := IF(@col = 0, 'ALTER TABLE `real_estate_property_funds` ADD COLUMN `counterpart_sub_account_id` bigint NULL', 'SELECT 1');
--> statement-breakpoint
PREPARE stmt FROM @ddl;
--> statement-breakpoint
EXECUTE stmt;
--> statement-breakpoint
DEALLOCATE PREPARE stmt;
--> statement-breakpoint
-- Fonds : solde negatif autorise (0 = bloque par defaut).
SET @col := (SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'real_estate_property_funds' AND COLUMN_NAME = 'allow_negative');
--> statement-breakpoint
SET @ddl := IF(@col = 0, 'ALTER TABLE `real_estate_property_funds` ADD COLUMN `allow_negative` tinyint NOT NULL DEFAULT 0', 'SELECT 1');
--> statement-breakpoint
PREPARE stmt FROM @ddl;
--> statement-breakpoint
EXECUTE stmt;
--> statement-breakpoint
DEALLOCATE PREPARE stmt;
--> statement-breakpoint
-- Biens rattaches a un fonds commun. Desactivation logique via is_active.
CREATE TABLE IF NOT EXISTS `real_estate_fund_properties` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `organization_id` bigint NOT NULL DEFAULT 1,
  `fund_id` bigint NOT NULL,
  `property_id` bigint NOT NULL,
  `is_active` tinyint NOT NULL DEFAULT 1,
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_refp_fund_property` (`fund_id`, `property_id`),
  KEY `idx_refp_org_fund` (`organization_id`, `fund_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
--> statement-breakpoint
-- Mouvements du fonds. direction = credit | debit. status true | false (annulation logique, voided_*).
-- source_type = lease_fee_payment | property_expense | maintenance_payment | payroll | opening | owner_deposit | adjustment.
CREATE TABLE IF NOT EXISTS `real_estate_fund_movements` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `organization_id` bigint NOT NULL DEFAULT 1,
  `fund_id` bigint NOT NULL,
  `property_id` bigint NULL,
  `movement_date` date NOT NULL,
  `direction` varchar(10) NOT NULL,
  `amount` decimal(15,2) NOT NULL,
  `currency_id` bigint NOT NULL,
  `payment_method` varchar(30) NULL,
  `source_type` varchar(40) NOT NULL,
  `source_id` bigint NULL,
  `journal_entry_id` bigint NULL,
  `note` text NULL,
  `status` varchar(10) NOT NULL DEFAULT 'true',
  `voided_at` timestamp NULL,
  `void_reason` varchar(255) NULL,
  `voided_by` bigint NULL,
  `created_by` bigint NULL,
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_refm_source` (`source_type`, `source_id`, `status`),
  KEY `idx_refm_fund_currency_status` (`fund_id`, `currency_id`, `status`),
  KEY `idx_refm_org_fund_date` (`organization_id`, `fund_id`, `movement_date`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
