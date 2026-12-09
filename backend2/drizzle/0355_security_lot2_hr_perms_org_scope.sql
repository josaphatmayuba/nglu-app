-- Securite lot 2 : permissions RH + audit, organization_id sur journal entreprise et salons de chat.
-- Idempotent (INFORMATION_SCHEMA + PREPARE, NOT EXISTS). Aucune donnee metier inseree : catalogue de droits + backfill.
INSERT INTO `permission` (`name`, `type`, `created_at`, `updated_at`)
SELECT 'readAll-hr', 'hr', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM `permission` x WHERE x.`name` = 'readAll-hr');
--> statement-breakpoint
INSERT INTO `permission` (`name`, `type`, `created_at`, `updated_at`)
SELECT 'create-hr', 'hr', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM `permission` x WHERE x.`name` = 'create-hr');
--> statement-breakpoint
INSERT INTO `permission` (`name`, `type`, `created_at`, `updated_at`)
SELECT 'update-hr', 'hr', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM `permission` x WHERE x.`name` = 'update-hr');
--> statement-breakpoint
INSERT INTO `permission` (`name`, `type`, `created_at`, `updated_at`)
SELECT 'delete-hr', 'hr', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM `permission` x WHERE x.`name` = 'delete-hr');
--> statement-breakpoint
INSERT INTO `permission` (`name`, `type`, `created_at`, `updated_at`)
SELECT 'approve-hr', 'hr', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM `permission` x WHERE x.`name` = 'approve-hr');
--> statement-breakpoint
INSERT INTO `permission` (`name`, `type`, `created_at`, `updated_at`)
SELECT 'readAll-auditLog', 'settings', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM `permission` x WHERE x.`name` = 'readAll-auditLog');
--> statement-breakpoint
-- Droits RH : admin, super-admin, manager et tout role ayant deja un droit RH historique (aucun acces coupe).
INSERT INTO `rolePermission` (`organization_id`, `roleId`, `permissionId`, `created_at`, `updated_at`)
SELECT r.`organization_id`, r.`id`, p.`id`, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
FROM `role` r
JOIN `permission` p ON p.`name` IN ('readAll-hr', 'create-hr', 'update-hr', 'delete-hr', 'approve-hr')
WHERE (
  r.`name` IN ('super-admin', 'admin', 'manager', 'owner')
  OR r.`id` IN (
    SELECT rp0.`roleId` FROM `rolePermission` rp0 JOIN `permission` p0 ON p0.`id` = rp0.`permissionId`
    WHERE p0.`name` IN ('readAll-designation', 'readAll-shift', 'readAll-award', 'readAll-salaryHistory', 'readAll-department', 'readAll-designationHistory', 'readAll-awardHistory', 'create-designation', 'update-designation', 'create-salaryHistory', 'update-salaryHistory')
  )
)
AND NOT EXISTS (SELECT 1 FROM `rolePermission` rp WHERE rp.`roleId` = r.`id` AND rp.`permissionId` = p.`id`);
--> statement-breakpoint
-- Journal d audit : admin et super-admin.
INSERT INTO `rolePermission` (`organization_id`, `roleId`, `permissionId`, `created_at`, `updated_at`)
SELECT r.`organization_id`, r.`id`, p.`id`, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
FROM `role` r
JOIN `permission` p ON p.`name` = 'readAll-auditLog'
WHERE r.`name` IN ('super-admin', 'admin')
AND NOT EXISTS (SELECT 1 FROM `rolePermission` rp WHERE rp.`roleId` = r.`id` AND rp.`permissionId` = p.`id`);
--> statement-breakpoint
SET @c1 = (SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'journal_events' AND COLUMN_NAME = 'organization_id');
--> statement-breakpoint
SET @d1 = IF(@c1 = 0, 'ALTER TABLE `journal_events` ADD COLUMN `organization_id` INT NULL', 'SELECT 1');
--> statement-breakpoint
PREPARE s1 FROM @d1;
--> statement-breakpoint
EXECUTE s1;
--> statement-breakpoint
DEALLOCATE PREPARE s1;
--> statement-breakpoint
SET @c2 = (SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'journal_tasks' AND COLUMN_NAME = 'organization_id');
--> statement-breakpoint
SET @d2 = IF(@c2 = 0, 'ALTER TABLE `journal_tasks` ADD COLUMN `organization_id` INT NULL', 'SELECT 1');
--> statement-breakpoint
PREPARE s2 FROM @d2;
--> statement-breakpoint
EXECUTE s2;
--> statement-breakpoint
DEALLOCATE PREPARE s2;
--> statement-breakpoint
SET @c3 = (SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'journal_attachments' AND COLUMN_NAME = 'organization_id');
--> statement-breakpoint
SET @d3 = IF(@c3 = 0, 'ALTER TABLE `journal_attachments` ADD COLUMN `organization_id` INT NULL', 'SELECT 1');
--> statement-breakpoint
PREPARE s3 FROM @d3;
--> statement-breakpoint
EXECUTE s3;
--> statement-breakpoint
DEALLOCATE PREPARE s3;
--> statement-breakpoint
SET @c4 = (SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'journal_audit_log' AND COLUMN_NAME = 'organization_id');
--> statement-breakpoint
SET @d4 = IF(@c4 = 0, 'ALTER TABLE `journal_audit_log` ADD COLUMN `organization_id` INT NULL', 'SELECT 1');
--> statement-breakpoint
PREPARE s4 FROM @d4;
--> statement-breakpoint
EXECUTE s4;
--> statement-breakpoint
DEALLOCATE PREPARE s4;
--> statement-breakpoint
SET @c5 = (SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'journal_settings' AND COLUMN_NAME = 'organization_id');
--> statement-breakpoint
SET @d5 = IF(@c5 = 0, 'ALTER TABLE `journal_settings` ADD COLUMN `organization_id` INT NULL', 'SELECT 1');
--> statement-breakpoint
PREPARE s5 FROM @d5;
--> statement-breakpoint
EXECUTE s5;
--> statement-breakpoint
DEALLOCATE PREPARE s5;
--> statement-breakpoint
SET @c6 = (SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'chat_channels' AND COLUMN_NAME = 'organization_id');
--> statement-breakpoint
SET @d6 = IF(@c6 = 0, 'ALTER TABLE `chat_channels` ADD COLUMN `organization_id` INT NULL', 'SELECT 1');
--> statement-breakpoint
PREPARE s6 FROM @d6;
--> statement-breakpoint
EXECUTE s6;
--> statement-breakpoint
DEALLOCATE PREPARE s6;
--> statement-breakpoint
SET @c7 = (SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'journal_attachments' AND COLUMN_NAME = 'status');
--> statement-breakpoint
SET @d7 = IF(@c7 = 0, 'ALTER TABLE `journal_attachments` ADD COLUMN `status` TINYINT(1) NOT NULL DEFAULT 1', 'SELECT 1');
--> statement-breakpoint
PREPARE s7 FROM @d7;
--> statement-breakpoint
EXECUTE s7;
--> statement-breakpoint
DEALLOCATE PREPARE s7;
--> statement-breakpoint
-- Backfill : organisation de l auteur, sinon organisation 1 (historique).
UPDATE `journal_events` e LEFT JOIN `users` u ON u.`id` = e.`created_by` SET e.`organization_id` = COALESCE(u.`organization_id`, 1) WHERE e.`organization_id` IS NULL;
--> statement-breakpoint
UPDATE `journal_tasks` t LEFT JOIN `users` u ON u.`id` = t.`created_by` SET t.`organization_id` = COALESCE(u.`organization_id`, 1) WHERE t.`organization_id` IS NULL;
--> statement-breakpoint
UPDATE `journal_attachments` a LEFT JOIN `journal_events` e ON e.`id` = a.`event_id` SET a.`organization_id` = COALESCE(e.`organization_id`, 1) WHERE a.`organization_id` IS NULL;
--> statement-breakpoint
UPDATE `journal_audit_log` l LEFT JOIN `users` u ON u.`id` = l.`user_id` SET l.`organization_id` = COALESCE(u.`organization_id`, 1) WHERE l.`organization_id` IS NULL;
--> statement-breakpoint
UPDATE `journal_settings` SET `organization_id` = 1 WHERE `organization_id` IS NULL;
--> statement-breakpoint
UPDATE `chat_channels` c LEFT JOIN `users` u ON u.`id` = c.`created_by` SET c.`organization_id` = COALESCE(u.`organization_id`, 1) WHERE c.`organization_id` IS NULL;
