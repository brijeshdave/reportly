-- Filling the device register from Snipe-IT: the connection, which asset each device
-- is, and every run with what it changed.
CREATE TABLE "device_sync_connections" (
	"company_id" uuid PRIMARY KEY NOT NULL REFERENCES "companies"("id") ON DELETE cascade,
	"base_url" text NOT NULL,
	"token_sealed" text NOT NULL,
	"config" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "device_sync_links" (
	"device_id" uuid PRIMARY KEY NOT NULL REFERENCES "devices"("id") ON DELETE cascade,
	"company_id" uuid NOT NULL REFERENCES "companies"("id") ON DELETE cascade,
	"external_id" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "device_sync_links_company_external_unique" UNIQUE("company_id","external_id")
);
--> statement-breakpoint
CREATE TABLE "device_sync_runs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL REFERENCES "companies"("id") ON DELETE cascade,
	"status" text NOT NULL,
	"trigger" text NOT NULL,
	"started_by" text REFERENCES "users"("id") ON DELETE set null,
	"counts" jsonb NOT NULL,
	"items" jsonb NOT NULL,
	"error" text,
	"applied_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "device_sync_runs_company_idx" ON "device_sync_runs" ("company_id","created_at");
--> statement-breakpoint
INSERT INTO "permissions" ("key", "description")
VALUES
	('device-sync:view', 'See Snipe-IT sync runs'),
	('device-sync:run', 'Preview, apply and undo a Snipe-IT sync'),
	('device-sync:manage', 'Set up the Snipe-IT connection and field mapping')
ON CONFLICT ("key") DO NOTHING;
--> statement-breakpoint
INSERT INTO "role_permissions" ("role_id", "permission_id")
SELECT r."id", p."id"
  FROM "roles" r
  CROSS JOIN "permissions" p
 WHERE r."name" IN ('Superadmin', 'Admin')
   AND p."key" LIKE 'device-sync:%'
ON CONFLICT DO NOTHING;
