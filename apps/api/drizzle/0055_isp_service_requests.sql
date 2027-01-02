-- A service request is a record of its own: it can cover several outages of a link, and keeps
-- every update, closing and reopening. An outage says how it was resolved and by whom.
CREATE TABLE "isp_srs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL REFERENCES "companies"("id") ON DELETE cascade,
	"link_id" uuid NOT NULL REFERENCES "isp_links"("id") ON DELETE cascade,
	"number" text,
	"status" text DEFAULT 'open' NOT NULL,
	"contact" text,
	"raised_at" timestamp with time zone NOT NULL,
	"raised_by" text REFERENCES "users"("id") ON DELETE set null,
	"closed_at" timestamp with time zone,
	"closed_by" text REFERENCES "users"("id") ON DELETE set null,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"came_from" text
);
--> statement-breakpoint
CREATE UNIQUE INDEX "isp_srs_number_unique" ON "isp_srs" ("link_id", lower("number"));
--> statement-breakpoint
CREATE INDEX "isp_srs_company_idx" ON "isp_srs" ("company_id", "raised_at");
--> statement-breakpoint
CREATE TABLE "isp_sr_updates" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"sr_id" uuid NOT NULL REFERENCES "isp_srs"("id") ON DELETE cascade,
	"kind" text NOT NULL,
	"body" text,
	"contact" text,
	"at" timestamp with time zone DEFAULT now() NOT NULL,
	"by_user" text REFERENCES "users"("id") ON DELETE set null,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "isp_sr_updates_sr_idx" ON "isp_sr_updates" ("sr_id", "at");
--> statement-breakpoint
ALTER TABLE "isp_outages" ADD COLUMN "sr_id" uuid REFERENCES "isp_srs"("id") ON DELETE set null;
--> statement-breakpoint
ALTER TABLE "isp_outages" ADD COLUMN "sr_not_needed" boolean DEFAULT false NOT NULL;
--> statement-breakpoint
ALTER TABLE "isp_outages" ADD COLUMN "resolved_how" text;
--> statement-breakpoint
ALTER TABLE "isp_outages" ADD COLUMN "resolved_at" timestamp with time zone;
--> statement-breakpoint
ALTER TABLE "isp_outages" ADD COLUMN "resolved_by" text REFERENCES "users"("id") ON DELETE set null;
--> statement-breakpoint
ALTER TABLE "isp_outages" ADD COLUMN "reopened_at" timestamp with time zone;
--> statement-breakpoint
ALTER TABLE "isp_outages" ADD COLUMN "down_told_at" timestamp with time zone;
--> statement-breakpoint
CREATE INDEX "isp_outages_sr_idx" ON "isp_outages" ("sr_id");
--> statement-breakpoint
-- The same number typed on several outages of a link was one request. "came_from" is what
-- ties each to its outages here, and goes again below.
INSERT INTO "isp_srs" ("company_id", "link_id", "number", "contact", "raised_at", "raised_by", "came_from")
SELECT DISTINCT ON ("link_id", COALESCE(lower(NULLIF(trim("sr_number"), '')), "id"::text))
       "company_id", "link_id", NULLIF(trim("sr_number"), ''), "provider_contact",
       COALESCE("sr_raised_at", "started_at"), "sr_raised_by",
       COALESCE(lower(NULLIF(trim("sr_number"), '')), "id"::text)
  FROM "isp_outages"
 WHERE "sr_status" = 'raised'
 ORDER BY "link_id", COALESCE(lower(NULLIF(trim("sr_number"), '')), "id"::text),
          COALESCE("sr_raised_at", "started_at");
--> statement-breakpoint
UPDATE "isp_outages" o SET "sr_id" = s."id"
  FROM "isp_srs" s
 WHERE o."sr_status" = 'raised' AND s."link_id" = o."link_id"
   AND s."came_from" = COALESCE(lower(NULLIF(trim(o."sr_number"), '')), o."id"::text);
--> statement-breakpoint
ALTER TABLE "isp_srs" DROP COLUMN "came_from";
--> statement-breakpoint
INSERT INTO "isp_sr_updates" ("sr_id", "kind", "contact", "at", "by_user")
SELECT "id", 'raised', "contact", "raised_at", "raised_by" FROM "isp_srs";
--> statement-breakpoint
INSERT INTO "isp_sr_updates" ("sr_id", "kind", "body", "contact", "at")
SELECT "sr_id", 'update', "provider_response", "provider_contact", greatest("updated_at", "sr_raised_at")
  FROM "isp_outages" WHERE "sr_id" IS NOT NULL AND "provider_response" IS NOT NULL;
--> statement-breakpoint
-- What was noted about the provider where no request was raised stays with the outage.
UPDATE "isp_outages"
   SET "remarks" = concat_ws(E'\n', "remarks", 'Spoke to: ' || "provider_contact",
                             'Provider said: ' || "provider_response")
 WHERE "sr_id" IS NULL AND ("provider_contact" IS NOT NULL OR "provider_response" IS NOT NULL);
--> statement-breakpoint
UPDATE "isp_outages" SET "sr_not_needed" = true WHERE "sr_status" = 'not-needed';
--> statement-breakpoint
-- Over, and somebody had already said what fixed it or that there was nothing to raise.
UPDATE "isp_outages" SET "resolved_how" = 'manual', "resolved_at" = greatest("updated_at", "ended_at")
 WHERE "ended_at" IS NOT NULL AND ("sr_status" = 'not-needed' OR "resolution" IS NOT NULL);
--> statement-breakpoint
UPDATE "isp_outages" SET "down_told_at" = "started_at";
--> statement-breakpoint
ALTER TABLE "isp_outages" DROP COLUMN "sr_status", DROP COLUMN "sr_number", DROP COLUMN "sr_raised_at",
  DROP COLUMN "sr_raised_by", DROP COLUMN "provider_contact", DROP COLUMN "provider_response";
