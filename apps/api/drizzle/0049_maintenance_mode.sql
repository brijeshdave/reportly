-- Maintenance mode: who may switch it, and who may work while it is on. The switch itself
-- is not kept here, because restoring this database would undo it.
INSERT INTO "permissions" ("key", "description")
VALUES
  ('maintenance:manage', 'Start, change and end maintenance mode'),
  ('maintenance:work', 'Go on working while the app is in maintenance mode')
ON CONFLICT ("key") DO NOTHING;
--> statement-breakpoint
INSERT INTO "role_permissions" ("role_id", "permission_id")
SELECT r."id", p."id"
  FROM "roles" r
  CROSS JOIN "permissions" p
 WHERE r."name" = 'Superadmin' AND p."key" IN ('maintenance:manage', 'maintenance:work')
ON CONFLICT DO NOTHING;
