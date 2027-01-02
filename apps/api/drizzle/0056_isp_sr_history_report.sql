-- The report that lists every update made to a service request.
INSERT INTO "permissions" ("key", "description") VALUES
	('reports:view:isp_sr_history', 'Run the service request history report')
ON CONFLICT ("key") DO NOTHING;
--> statement-breakpoint
-- Whoever may run the service request report may run its history.
INSERT INTO "role_permissions" ("role_id", "permission_id")
SELECT rp."role_id", h."id"
  FROM "role_permissions" rp
  JOIN "permissions" p ON p."id" = rp."permission_id" AND p."key" = 'reports:view:isp_sr'
  CROSS JOIN "permissions" h
 WHERE h."key" = 'reports:view:isp_sr_history'
ON CONFLICT DO NOTHING;
