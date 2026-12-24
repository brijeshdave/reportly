-- Taking the management pack's data out as a file. Apart from insights:view, because
-- looking at a month and carrying it away to another tool are different trusts.
INSERT INTO "permissions" ("key", "description")
VALUES ('pack:export', 'Export the management pack''s figures as a data file')
ON CONFLICT ("key") DO NOTHING;
--> statement-breakpoint
INSERT INTO "role_permissions" ("role_id", "permission_id")
SELECT r."id", p."id"
  FROM "roles" r
  CROSS JOIN "permissions" p
 WHERE r."name" IN ('Superadmin', 'Admin')
   AND p."key" = 'pack:export'
ON CONFLICT DO NOTHING;
