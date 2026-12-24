-- Internet links, what a monitoring tool said about each, the outages that makes, and
-- one row per link for every day that has finished.
CREATE TABLE "isp_links" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL REFERENCES "companies"("id") ON DELETE cascade,
	"location_id" uuid REFERENCES "locations"("id") ON DELETE set null,
	"name" text NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"provider" text NOT NULL,
	"link_type" text,
	"priority" text,
	"bandwidth_mbps" double precision,
	"connection_code" text,
	"service_id" text,
	"circuit_id" text,
	"account_id" text,
	"plan_expiry" date,
	"expiry_told_for" date,
	"sla_percent" double precision,
	"monthly_cost" double precision,
	"monitor_id" text,
	"details" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"credentials_sealed" text,
	"webhook_hash" text,
	"webhook_set_at" timestamp with time zone,
	"state" text DEFAULT 'unknown' NOT NULL,
	"state_since" timestamp with time zone,
	"last_signal_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX "isp_links_name_unique" ON "isp_links" ("company_id", lower("name"));
--> statement-breakpoint
CREATE TABLE "isp_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL REFERENCES "companies"("id") ON DELETE cascade,
	"link_id" uuid NOT NULL REFERENCES "isp_links"("id") ON DELETE cascade,
	"state" text NOT NULL,
	"at" timestamp with time zone NOT NULL,
	"source" text NOT NULL,
	"message" text,
	"repeats" integer DEFAULT 0 NOT NULL,
	"recorded_by" text REFERENCES "users"("id") ON DELETE set null,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "isp_events_link_idx" ON "isp_events" ("link_id","at");
--> statement-breakpoint
CREATE TABLE "isp_outages" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL REFERENCES "companies"("id") ON DELETE cascade,
	"link_id" uuid NOT NULL REFERENCES "isp_links"("id") ON DELETE cascade,
	"started_at" timestamp with time zone NOT NULL,
	"ended_at" timestamp with time zone,
	"cause" text,
	"sr_status" text,
	"sr_number" text,
	"sr_raised_at" timestamp with time zone,
	"sr_raised_by" text REFERENCES "users"("id") ON DELETE set null,
	"provider_contact" text,
	"provider_response" text,
	"resolution" text,
	"remarks" text,
	"sr_told_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "isp_outages_link_idx" ON "isp_outages" ("link_id","started_at");
--> statement-breakpoint
CREATE INDEX "isp_outages_company_idx" ON "isp_outages" ("company_id","started_at");
--> statement-breakpoint
CREATE TABLE "isp_daily" (
	"link_id" uuid NOT NULL REFERENCES "isp_links"("id") ON DELETE cascade,
	"day" date NOT NULL,
	"company_id" uuid NOT NULL REFERENCES "companies"("id") ON DELETE cascade,
	"up_seconds" integer NOT NULL,
	"down_seconds" integer NOT NULL,
	"unknown_seconds" integer NOT NULL,
	"outages" integer NOT NULL,
	"longest_seconds" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "isp_daily_pk" PRIMARY KEY("link_id","day")
);
--> statement-breakpoint
CREATE INDEX "isp_daily_company_idx" ON "isp_daily" ("company_id","day");
--> statement-breakpoint
INSERT INTO "permissions" ("key", "description")
VALUES
	('isp:view', 'See the internet links, their outages and graphs'),
	('isp:log', 'Record an outage by hand, and what was done about it'),
	('isp:manage', 'Add, change and import internet links'),
	('isp:webhooks', 'Create and revoke the webhook a monitoring tool calls'),
	('isp:secrets', 'See the login details and notes of an internet link'),
	('reports:view:isp_uptime', 'Run the uptime by link report'),
	('reports:view:isp_daily', 'Run the daily uptime report'),
	('reports:view:isp_outages', 'Run the outage log report'),
	('reports:view:isp_sr', 'Run the service request report'),
	('reports:view:isp_providers', 'Run the provider comparison report'),
	('reports:view:isp_sla', 'Run the SLA report'),
	('reports:view:isp_sites', 'Run the site availability report')
ON CONFLICT ("key") DO NOTHING;
--> statement-breakpoint
INSERT INTO "role_permissions" ("role_id", "permission_id")
SELECT r."id", p."id"
  FROM "roles" r
  CROSS JOIN "permissions" p
 WHERE r."name" IN ('Superadmin', 'Admin')
   AND (p."key" LIKE 'isp:%' OR p."key" LIKE 'reports:view:isp_%')
ON CONFLICT DO NOTHING;
