-- A company can have several shared webhooks, each with a name and a secret, and a link says
-- which one watches it. The one a company already has keeps its address and secret.
ALTER TABLE "isp_shared_webhooks" DROP CONSTRAINT "isp_shared_webhooks_pkey";
--> statement-breakpoint
ALTER TABLE "isp_shared_webhooks" ADD COLUMN "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL;
--> statement-breakpoint
ALTER TABLE "isp_shared_webhooks" ADD COLUMN "name" text DEFAULT 'Shared webhook' NOT NULL;
--> statement-breakpoint
ALTER TABLE "isp_shared_webhooks" ALTER COLUMN "name" DROP DEFAULT;
--> statement-breakpoint
CREATE UNIQUE INDEX "isp_shared_webhooks_name_unique" ON "isp_shared_webhooks" ("company_id", lower("name"));
--> statement-breakpoint
ALTER TABLE "isp_waiting_monitors" ADD COLUMN "webhook_id" uuid REFERENCES "isp_shared_webhooks"("id") ON DELETE cascade;
--> statement-breakpoint
UPDATE "isp_waiting_monitors" m SET "webhook_id" = w."id"
  FROM "isp_shared_webhooks" w WHERE w."company_id" = m."company_id";
--> statement-breakpoint
-- One whose webhook was revoked as it arrived has nothing to belong to.
DELETE FROM "isp_waiting_monitors" WHERE "webhook_id" IS NULL;
--> statement-breakpoint
ALTER TABLE "isp_waiting_monitors" DROP CONSTRAINT "isp_waiting_monitors_pk";
--> statement-breakpoint
ALTER TABLE "isp_waiting_monitors" ALTER COLUMN "webhook_id" SET NOT NULL;
--> statement-breakpoint
ALTER TABLE "isp_waiting_monitors" ADD CONSTRAINT "isp_waiting_monitors_pk" PRIMARY KEY("webhook_id","monitor_id");
--> statement-breakpoint
ALTER TABLE "isp_waiting_monitors" DROP COLUMN "company_id";
--> statement-breakpoint
ALTER TABLE "isp_links" ADD COLUMN "shared_webhook_id" uuid REFERENCES "isp_shared_webhooks"("id") ON DELETE set null;
--> statement-breakpoint
UPDATE "isp_links" l SET "shared_webhook_id" = w."id"
  FROM "isp_shared_webhooks" w WHERE w."company_id" = l."company_id" AND l."monitor_id" IS NOT NULL;
