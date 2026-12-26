-- A link may be reported on by several tools, each with its own secret, and one that is
-- expected to call regularly is noticed when it stops. Existing secrets keep working.
CREATE TABLE "isp_webhooks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"link_id" uuid NOT NULL REFERENCES "isp_links"("id") ON DELETE cascade,
	"name" text NOT NULL,
	"hash" text NOT NULL,
	"set_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_heard_at" timestamp with time zone,
	"expect_minutes" integer,
	"expect_since" timestamp with time zone DEFAULT now() NOT NULL,
	"silent_told_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX "isp_webhooks_name_unique" ON "isp_webhooks" ("link_id", lower("name"));
--> statement-breakpoint
INSERT INTO "isp_webhooks" ("link_id", "name", "hash", "set_at", "last_heard_at")
SELECT "id", 'Webhook', "webhook_hash", COALESCE("webhook_set_at", now()), "last_signal_at"
  FROM "isp_links"
 WHERE "webhook_hash" IS NOT NULL;
--> statement-breakpoint
ALTER TABLE "isp_links" DROP COLUMN "webhook_hash";
--> statement-breakpoint
ALTER TABLE "isp_links" DROP COLUMN "webhook_set_at";
--> statement-breakpoint
ALTER TABLE "isp_events" ADD COLUMN "webhook_name" text;
