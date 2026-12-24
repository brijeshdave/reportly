-- Switching a feature on or off for a company, for installs already running.
--
-- The seed reconciles shipped roles, so this exists for the deploy that only runs
-- migrations. Granted to the Superadmin role alone: an administrator could switch
-- the cartridges module until now, and that is deliberately taken away.
INSERT INTO "permissions" ("key", "description")
VALUES ('features:manage', 'Switch features on or off for a company')
ON CONFLICT ("key") DO NOTHING;
--> statement-breakpoint

INSERT INTO "role_permissions" ("role_id", "permission_id")
SELECT r."id", p."id"
  FROM "roles" r
  CROSS JOIN "permissions" p
 WHERE r."name" = 'Superadmin'
   AND p."key" = 'features:manage'
ON CONFLICT DO NOTHING;
