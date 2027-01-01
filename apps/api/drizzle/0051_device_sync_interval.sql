-- Syncing every few hours: when it last ran, whether one is going on now, and why the
-- automatic ones have stopped. Checks that change nothing are not kept as runs.
ALTER TABLE "device_sync_connections" ADD COLUMN "running_since" timestamp with time zone;
--> statement-breakpoint
ALTER TABLE "device_sync_connections" ADD COLUMN "last_checked_at" timestamp with time zone;
--> statement-breakpoint
ALTER TABLE "device_sync_connections" ADD COLUMN "last_auto_at" timestamp with time zone;
--> statement-breakpoint
ALTER TABLE "device_sync_connections" ADD COLUMN "last_error" text;
--> statement-breakpoint
ALTER TABLE "device_sync_connections" ADD COLUMN "paused_at" timestamp with time zone;
