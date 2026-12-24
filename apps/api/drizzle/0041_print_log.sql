-- The daily printer counter log: which printers are read each day, when it is
-- expected, and the day a reading stands for.
CREATE TABLE "print_log_printers" (
	"device_id" uuid PRIMARY KEY NOT NULL REFERENCES "devices"("id") ON DELETE cascade,
	"company_id" uuid NOT NULL REFERENCES "companies"("id") ON DELETE cascade,
	"since" date NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "print_log_printers_company_idx" ON "print_log_printers" ("company_id");
--> statement-breakpoint
CREATE TABLE "daily_log_settings" (
	"company_id" uuid NOT NULL REFERENCES "companies"("id") ON DELETE cascade,
	"log" text NOT NULL,
	"config" jsonb NOT NULL,
	"reminded_on" date,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "daily_log_settings_pk" PRIMARY KEY("company_id","log")
);
--> statement-breakpoint
ALTER TABLE "device_meter_readings" ADD COLUMN "log_day" date;
--> statement-breakpoint
CREATE UNIQUE INDEX "device_meter_readings_day_unique" ON "device_meter_readings" ("device_id","log_day") WHERE "log_day" IS NOT NULL;
--> statement-breakpoint
INSERT INTO "permissions" ("key", "description")
VALUES
	('print-log:view', 'See the daily printer counters and their graphs'),
	('print-log:log', 'Record the daily printer counters'),
	('print-log:correct', 'Correct or remove a recorded printer counter'),
	('print-log:manage', 'Choose which printers are logged, and when'),
	('reports:view:print_log_daily', 'Run the daily print log report'),
	('reports:view:print_log_printers', 'Run the pages by printer report'),
	('reports:view:print_log_places', 'Run the pages by site and department report'),
	('reports:view:print_log_monthly', 'Run the monthly pages report'),
	('reports:view:print_log_missed', 'Run the missed printer readings report')
ON CONFLICT ("key") DO NOTHING;
--> statement-breakpoint
INSERT INTO "role_permissions" ("role_id", "permission_id")
SELECT r."id", p."id"
  FROM "roles" r
  CROSS JOIN "permissions" p
 WHERE r."name" IN ('Superadmin', 'Admin')
   AND (p."key" LIKE 'print-log:%' OR p."key" LIKE 'reports:view:print_log_%')
ON CONFLICT DO NOTHING;
