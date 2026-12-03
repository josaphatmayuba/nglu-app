-- Domus : permissions du gestionnaire de fonds syndic et role Gestionnaire syndic par organisation.
-- Idempotent (INSERT IGNORE / NOT EXISTS). Aucune donnee metier inseree : catalogue de droits uniquement.
INSERT IGNORE INTO `permission` (`name`, `type`, `created_at`, `updated_at`) VALUES
  ('readAll-syndicFund', 'syndicFund', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('create-syndicFund', 'syndicFund', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('approve-syndicFund', 'syndicFund', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('update-syndicFund', 'syndicFund', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP);
--> statement-breakpoint
-- Role Gestionnaire syndic dans chaque organisation (sans aucune permission propertyManagement).
INSERT INTO `role` (`organization_id`, `name`, `status`, `is_system`, `created_at`, `updated_at`)
SELECT o.`organization_id`, 'Gestionnaire syndic', 'true', 0, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
FROM (SELECT DISTINCT `organization_id` FROM `role`) o
WHERE NOT EXISTS (
  SELECT 1 FROM `role` r2 WHERE r2.`organization_id` = o.`organization_id` AND r2.`name` = 'Gestionnaire syndic'
);
--> statement-breakpoint
-- Gestionnaire : lecture + declarations seulement.
INSERT INTO `rolePermission` (`organization_id`, `roleId`, `permissionId`, `created_at`, `updated_at`)
SELECT r.`organization_id`, r.`id`, p.`id`, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
FROM `role` r
JOIN `permission` p ON p.`name` IN ('readAll-syndicFund', 'create-syndicFund')
WHERE r.`name` = 'Gestionnaire syndic'
  AND NOT EXISTS (SELECT 1 FROM `rolePermission` rp WHERE rp.`roleId` = r.`id` AND rp.`permissionId` = p.`id`);
--> statement-breakpoint
-- Admin et super-admin : les quatre droits (approbation + reglages).
INSERT INTO `rolePermission` (`organization_id`, `roleId`, `permissionId`, `created_at`, `updated_at`)
SELECT r.`organization_id`, r.`id`, p.`id`, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
FROM `role` r
JOIN `permission` p ON p.`name` IN ('readAll-syndicFund', 'create-syndicFund', 'approve-syndicFund', 'update-syndicFund')
WHERE r.`name` IN ('super-admin', 'admin')
  AND NOT EXISTS (SELECT 1 FROM `rolePermission` rp WHERE rp.`roleId` = r.`id` AND rp.`permissionId` = p.`id`);
