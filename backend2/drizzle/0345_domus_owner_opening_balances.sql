-- Domus : soldes d ouverture par proprietaire ET par devise (reste a remettre). Aucune donnee inseree.
-- Remplace l usage de real_estate_owners.opening_balance (colonne conservee, inutilisee).
-- Idempotent : CREATE TABLE IF NOT EXISTS. Une ligne par proprietaire et devise.
CREATE TABLE IF NOT EXISTS `real_estate_owner_opening_balances` (
  `id` bigint unsigned NOT NULL AUTO_INCREMENT,
  `organization_id` bigint NOT NULL DEFAULT 1,
  `owner_id` bigint NOT NULL,
  `currency_id` bigint NOT NULL,
  `amount` decimal(15,2) NOT NULL DEFAULT 0,
  `as_of_date` date NULL,
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_reoob_owner_currency` (`owner_id`, `currency_id`),
  KEY `idx_reoob_org_owner` (`organization_id`, `owner_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
