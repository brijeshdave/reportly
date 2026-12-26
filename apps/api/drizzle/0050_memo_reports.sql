-- The two memo reports. They only ever hold memos the reader could open anyway.
INSERT INTO "permissions" ("key", "description")
VALUES
	('reports:view:memo_register', 'Run the memo register'),
	('reports:view:memo_people', 'Run the memos by person report')
ON CONFLICT ("key") DO NOTHING;
--> statement-breakpoint
INSERT INTO "role_permissions" ("role_id", "permission_id")
SELECT r."id", p."id"
  FROM "roles" r
  CROSS JOIN "permissions" p
 WHERE r."name" IN ('Superadmin', 'Admin') AND p."key" LIKE 'reports:view:memo_%'
ON CONFLICT DO NOTHING;
