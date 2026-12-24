-- One counter entry a day wherever it is typed, who typed and corrected it, and who is
-- told when nobody did.

ALTER TABLE "device_meter_readings" ADD COLUMN "corrected_by" text REFERENCES "users"("id") ON DELETE set null;
--> statement-breakpoint
ALTER TABLE "device_meter_readings" ADD COLUMN "corrected_at" timestamp with time zone;
--> statement-breakpoint
-- The reading behind each end of a tour. One reading can now serve the daily log, a
-- cartridge coming out and the next going in, so correcting it corrects them all.
ALTER TABLE "part_placements" ADD COLUMN "start_reading_id" uuid REFERENCES "device_meter_readings"("id") ON DELETE set null;
--> statement-breakpoint
ALTER TABLE "part_placements" ADD COLUMN "end_reading_id" uuid REFERENCES "device_meter_readings"("id") ON DELETE set null;
--> statement-breakpoint
CREATE INDEX "part_placements_start_reading_idx" ON "part_placements" ("start_reading_id");
--> statement-breakpoint
CREATE INDEX "part_placements_end_reading_idx" ON "part_placements" ("end_reading_id");
--> statement-breakpoint
UPDATE "part_placements" p SET "start_reading_id" = (
	SELECT r."id" FROM "device_meter_readings" r
	 WHERE r."placement_id" = p."id" AND r."pages" = p."meter_start" AND r."source" IN ('install', 'reset')
	 ORDER BY r."read_at", r."created_at" LIMIT 1);
--> statement-breakpoint
UPDATE "part_placements" p SET "end_reading_id" = (
	SELECT r."id" FROM "device_meter_readings" r
	 WHERE r."placement_id" = p."id" AND r."pages" = p."meter_end" AND r."source" IN ('removal', 'reset')
	   AND r."id" IS DISTINCT FROM p."start_reading_id"
	 ORDER BY r."read_at" DESC, r."created_at" DESC LIMIT 1);
--> statement-breakpoint
-- A reading is the printer's fact. Deleting a cartridge must not take a day's counter with it.
DO $$
DECLARE c text;
BEGIN
	FOR c IN SELECT conname FROM pg_constraint
		WHERE conrelid = 'device_meter_readings'::regclass AND confrelid = 'part_placements'::regclass AND contype = 'f'
	LOOP
		EXECUTE format('ALTER TABLE "device_meter_readings" DROP CONSTRAINT %I', c);
	END LOOP;
END $$;
--> statement-breakpoint
ALTER TABLE "device_meter_readings" ADD CONSTRAINT "device_meter_readings_placement_id_part_placements_id_fk"
	FOREIGN KEY ("placement_id") REFERENCES "part_placements"("id") ON DELETE set null;
--> statement-breakpoint
CREATE TABLE "location_managers" (
	"location_id" uuid NOT NULL REFERENCES "locations"("id") ON DELETE cascade,
	"user_id" text NOT NULL REFERENCES "users"("id") ON DELETE cascade,
	CONSTRAINT "location_managers_pk" PRIMARY KEY("location_id","user_id")
);
--> statement-breakpoint
ALTER TABLE "daily_log_settings" ADD COLUMN "manager_told_on" date;
--> statement-breakpoint
ALTER TABLE "daily_log_settings" ADD COLUMN "head_told_on" date;
--> statement-breakpoint
INSERT INTO "permissions" ("key", "description")
VALUES
	('device-meter:reset', 'Say that a printer''s counter was reset, wherever a counter is typed'),
	('reports:view:print_log_entries', 'Run the report of every printer counter entry'),
	('reports:view:print_log_days', 'Run the print log totals by day report'),
	('reports:view:print_log_weekly', 'Run the weekly pages report'),
	('reports:view:print_log_people', 'Run the counter entries by person report')
ON CONFLICT ("key") DO NOTHING;
--> statement-breakpoint
INSERT INTO "role_permissions" ("role_id", "permission_id")
SELECT r."id", p."id"
  FROM "roles" r
  CROSS JOIN "permissions" p
 WHERE r."name" IN ('Superadmin', 'Admin')
   AND p."key" IN ('device-meter:reset', 'reports:view:print_log_entries', 'reports:view:print_log_days',
                   'reports:view:print_log_weekly', 'reports:view:print_log_people')
ON CONFLICT DO NOTHING;
