-- Domus P1 schema : remise au proprietaire + autres frais du bail + fonds par bien.
-- Idempotent (CREATE TABLE IF NOT EXISTS, colonnes via INFORMATION_SCHEMA + PREPARE). Aucune donnee inseree.
-- FK logiques sans contrainte physique. Remise : suppression logique via status true/false.
CREATE TABLE IF NOT EXISTS `real_estate_owner_remittances` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `organization_id` bigint NOT NULL DEFAULT 1,
  `owner_id` bigint NOT NULL,
  `remittance_date` date NOT NULL,
  `currency_id` bigint NULL,
  `amount` decimal(15,2) NOT NULL,
  `kept_amount` decimal(15,2) NOT NULL DEFAULT 0,
  `payment_method` varchar(50) NOT NULL DEFAULT 'cash',
  `treasury_sub_account_id` bigint NULL,
  `journal_entry_id` bigint NULL,
  `note` text NULL,
  `status` varchar(10) NOT NULL DEFAULT 'true',
  `created_by` bigint NULL,
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_rer_org_owner` (`organization_id`, `owner_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
--> statement-breakpoint
-- Ventilation par bien : une remise peut couvrir plusieurs maisons.
CREATE TABLE IF NOT EXISTS `real_estate_owner_remittance_properties` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `remittance_id` bigint NOT NULL,
  `property_id` bigint NOT NULL,
  `amount` decimal(15,2) NOT NULL,
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_rerp_remittance` (`remittance_id`),
  KEY `idx_rerp_property` (`property_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
--> statement-breakpoint
-- Fonds (cagnotte) par bien. type = syndic | owner | other.
CREATE TABLE IF NOT EXISTS `real_estate_property_funds` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `organization_id` bigint NOT NULL DEFAULT 1,
  `property_id` bigint NOT NULL,
  `name` varchar(255) NOT NULL,
  `type` varchar(20) NOT NULL DEFAULT 'syndic',
  `is_active` tinyint NOT NULL DEFAULT 1,
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_repf_org_property` (`organization_id`, `property_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
--> statement-breakpoint
-- Autres frais du bail, librement nommes, payes a part du loyer.
-- frequency = monthly | quarterly | semiannual | annual | one_time (varchar, pas de enum).
CREATE TABLE IF NOT EXISTS `real_estate_lease_fees` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `organization_id` bigint NOT NULL DEFAULT 1,
  `lease_id` bigint NOT NULL,
  `name` varchar(255) NOT NULL,
  `amount` decimal(15,2) NOT NULL,
  `currency_id` bigint NULL,
  `frequency` varchar(20) NOT NULL DEFAULT 'monthly',
  `start_date` date NOT NULL,
  `end_date` date NULL,
  `fund_id` bigint NULL,
  `is_active` tinyint NOT NULL DEFAULT 1,
  `created_by` bigint NULL,
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_relf_org_lease` (`organization_id`, `lease_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
--> statement-breakpoint
-- Echeances et paiements des frais du bail (paiement anticipe sur plusieurs echeances).
-- status = pending | partially_paid | paid | voided (voided = suppression logique).
CREATE TABLE IF NOT EXISTS `real_estate_lease_fee_payments` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `organization_id` bigint NOT NULL DEFAULT 1,
  `lease_fee_id` bigint NOT NULL,
  `due_date` date NOT NULL,
  `period_label` varchar(100) NULL,
  `amount_due` decimal(15,2) NOT NULL,
  `amount_paid` decimal(15,2) NOT NULL DEFAULT 0,
  `paid_at` date NULL,
  `payment_method` varchar(50) NULL,
  `journal_entry_id` bigint NULL,
  `status` varchar(20) NOT NULL DEFAULT 'pending',
  `created_by` bigint NULL,
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_relfp_fee_due` (`lease_fee_id`, `due_date`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
--> statement-breakpoint
-- Fiche proprietaire : biens du gestionnaire lui-meme (1 = pas de remise).
SET @col_is_self_owned := (SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'real_estate_owners' AND COLUMN_NAME = 'is_self_owned');
--> statement-breakpoint
SET @sql := IF(@col_is_self_owned = 0, 'ALTER TABLE `real_estate_owners` ADD COLUMN `is_self_owned` tinyint NOT NULL DEFAULT 0', 'SELECT 1');
--> statement-breakpoint
PREPARE stmt FROM @sql;
--> statement-breakpoint
EXECUTE stmt;
--> statement-breakpoint
DEALLOCATE PREPARE stmt;
--> statement-breakpoint
-- Debut du mandat : point de depart du calcul du reste a remettre (NULL = date activation).
SET @col_mandate_start_date := (SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'real_estate_owners' AND COLUMN_NAME = 'mandate_start_date');
--> statement-breakpoint
SET @sql := IF(@col_mandate_start_date = 0, 'ALTER TABLE `real_estate_owners` ADD COLUMN `mandate_start_date` date NULL', 'SELECT 1');
--> statement-breakpoint
PREPARE stmt FROM @sql;
--> statement-breakpoint
EXECUTE stmt;
--> statement-breakpoint
DEALLOCATE PREPARE stmt;
--> statement-breakpoint
-- Solde ouverture optionnel du compte proprietaire.
SET @col_opening_balance := (SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'real_estate_owners' AND COLUMN_NAME = 'opening_balance');
--> statement-breakpoint
SET @sql := IF(@col_opening_balance = 0, 'ALTER TABLE `real_estate_owners` ADD COLUMN `opening_balance` decimal(15,2) NULL DEFAULT 0', 'SELECT 1');
--> statement-breakpoint
PREPARE stmt FROM @sql;
--> statement-breakpoint
EXECUTE stmt;
--> statement-breakpoint
DEALLOCATE PREPARE stmt;
--> statement-breakpoint
-- Maintenance : qui paie. paid_by = syndic | owner_kept | owner_fund | manager.
SET @col_paid_by := (SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'real_estate_maintenance_costs' AND COLUMN_NAME = 'paid_by');
--> statement-breakpoint
SET @sql := IF(@col_paid_by = 0, 'ALTER TABLE `real_estate_maintenance_costs` ADD COLUMN `paid_by` varchar(20) NOT NULL DEFAULT ''owner_kept''', 'SELECT 1');
--> statement-breakpoint
PREPARE stmt FROM @sql;
--> statement-breakpoint
EXECUTE stmt;
--> statement-breakpoint
DEALLOCATE PREPARE stmt;
--> statement-breakpoint
-- Maintenance : fonds du bien debite quand paid_by = syndic ou owner_fund.
SET @col_fund_id := (SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'real_estate_maintenance_costs' AND COLUMN_NAME = 'fund_id');
--> statement-breakpoint
SET @sql := IF(@col_fund_id = 0, 'ALTER TABLE `real_estate_maintenance_costs` ADD COLUMN `fund_id` bigint NULL', 'SELECT 1');
--> statement-breakpoint
PREPARE stmt FROM @sql;
--> statement-breakpoint
EXECUTE stmt;
--> statement-breakpoint
DEALLOCATE PREPARE stmt;
