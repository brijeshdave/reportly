-- Every Snipe-IT name a sync run met and what it matched, for the Matching tab.
ALTER TABLE "device_sync_runs" ADD COLUMN "names" jsonb DEFAULT '[]'::jsonb NOT NULL;
