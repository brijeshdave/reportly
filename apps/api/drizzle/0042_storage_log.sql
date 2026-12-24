-- The daily storage log: the volumes on a device, and how full each was on a day.
CREATE TABLE "storage_volumes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL REFERENCES "companies"("id") ON DELETE cascade,
	"device_id" uuid NOT NULL REFERENCES "devices"("id") ON DELETE cascade,
	"name" text NOT NULL,
	"capacity_gb" double precision NOT NULL,
	"unit" text NOT NULL,
	"warn_percent" integer DEFAULT 80 NOT NULL,
	"critical_percent" integer DEFAULT 90 NOT NULL,
	"since" date NOT NULL,
	"removed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "storage_volumes_company_idx" ON "storage_volumes" ("company_id");
--> statement-breakpoint
CREATE UNIQUE INDEX "storage_volumes_name_unique" ON "storage_volumes" ("device_id", lower("name"));
--> statement-breakpoint
CREATE TABLE "storage_readings" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL REFERENCES "companies"("id") ON DELETE cascade,
	"volume_id" uuid NOT NULL REFERENCES "storage_volumes"("id") ON DELETE cascade,
	"log_day" date NOT NULL,
	"used_gb" double precision NOT NULL,
	"capacity_gb" double precision NOT NULL,
	"note" text,
	"read_by" text REFERENCES "users"("id") ON DELETE set null,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "storage_readings_day_unique" UNIQUE("volume_id","log_day")
);
--> statement-breakpoint
CREATE INDEX "storage_readings_company_day_idx" ON "storage_readings" ("company_id","log_day");
--> statement-breakpoint
INSERT INTO "permissions" ("key", "description")
VALUES
	('storage-log:view', 'See how full each storage volume is, and the graphs'),
	('storage-log:log', 'Record the daily storage figures'),
	('storage-log:correct', 'Correct or remove a recorded storage figure'),
	('storage-log:manage', 'Choose which volumes are logged, their sizes and limits'),
	('reports:view:storage_log_daily', 'Run the daily storage log report'),
	('reports:view:storage_log_usage', 'Run the storage usage report'),
	('reports:view:storage_log_growth', 'Run the storage growth report'),
	('reports:view:storage_log_forecast', 'Run the storage forecast report'),
	('reports:view:storage_log_missed', 'Run the missed storage readings report')
ON CONFLICT ("key") DO NOTHING;
--> statement-breakpoint
INSERT INTO "role_permissions" ("role_id", "permission_id")
SELECT r."id", p."id"
  FROM "roles" r
  CROSS JOIN "permissions" p
 WHERE r."name" IN ('Superadmin', 'Admin')
   AND (p."key" LIKE 'storage-log:%' OR p."key" LIKE 'reports:view:storage_log_%')
ON CONFLICT DO NOTHING;
