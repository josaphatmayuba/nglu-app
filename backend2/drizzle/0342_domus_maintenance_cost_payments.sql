-- Domus bug 98 : versements sur les couts de maintenance. amount = montant paye, planned_amount = montant prevu.
-- Idempotent (CREATE TABLE IF NOT EXISTS, colonne via INFORMATION_SCHEMA + PREPARE). Aucune ecriture comptable.
CREATE TABLE IF NOT EXISTS `real_estate_maintenance_cost_payments` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `organization_id` bigint NOT NULL DEFAULT 1,
  `cost_id` bigint NOT NULL,
  `ticket_id` bigint NOT NULL,
  `amount` decimal(15,2) NOT NULL DEFAULT 0,
  `currency_id` bigint NULL,
  `paid_date` date NULL,
  `payment_method` varchar(50) NOT NULL DEFAULT 'cash',
  `receipt_url` varchar(500) NULL,
  `notes` text NULL,
  `ledger_related_id` varchar(64) NULL,
  `idempotency_key` varchar(100) NULL,
  `journal_entry_id` bigint NULL,
  `is_active` tinyint NOT NULL DEFAULT 1,
  `created_by` bigint NULL,
  `created_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` timestamp NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `idx_remcp_org_cost` (`organization_id`, `cost_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
--> statement-breakpoint
SET @col := (SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'real_estate_maintenance_costs' AND COLUMN_NAME = 'planned_amount');
--> statement-breakpoint
SET @ddl := IF(@col = 0, 'ALTER TABLE real_estate_maintenance_costs ADD COLUMN planned_amount DECIMAL(15,2) NULL AFTER amount', 'SELECT 1');
--> statement-breakpoint
PREPARE stmt FROM @ddl;
--> statement-breakpoint
EXECUTE stmt;
--> statement-breakpoint
DEALLOCATE PREPARE stmt;
--> statement-breakpoint
-- Reprise multi-org : l organisation du cout suit celle de son ticket (bug 97, insert sans organization_id). Idempotent.
UPDATE real_estate_maintenance_costs c JOIN real_estate_maintenance_requests m ON m.id = c.ticket_id SET c.organization_id = m.organization_id WHERE c.organization_id <> m.organization_id;
--> statement-breakpoint
-- Reprise : le prevu des lignes existantes = ce qui etait deja saisi (donc deja paye).
UPDATE real_estate_maintenance_costs SET planned_amount = amount WHERE planned_amount IS NULL;
--> statement-breakpoint
-- Reprise : 1 versement par cout existant, relatedId inchange pour que approbation et annulation retrouvent les ecritures.
INSERT INTO real_estate_maintenance_cost_payments (organization_id, cost_id, ticket_id, amount, currency_id, paid_date, payment_method, receipt_url, notes, ledger_related_id, idempotency_key, is_active, created_at, updated_at)
SELECT COALESCE(m.organization_id, c.organization_id), c.id, c.ticket_id, c.amount, c.currency_id, c.payment_date, c.payment_method, c.receipt_url, c.notes, CAST(c.id AS CHAR), CONCAT('maintenance-cost:', c.id), c.is_active, c.created_at, c.updated_at
FROM real_estate_maintenance_costs c
LEFT JOIN real_estate_maintenance_requests m ON m.id = c.ticket_id
WHERE c.amount > 0
  AND NOT EXISTS (SELECT 1 FROM real_estate_maintenance_cost_payments p WHERE p.cost_id = c.id);
