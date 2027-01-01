-- What model a device is, and what a printer's counter said before somebody set it.
ALTER TABLE "devices" ADD COLUMN "model" text;
--> statement-breakpoint
ALTER TABLE "device_meter_readings" ADD COLUMN "set_from" integer;
