-- Memos: a written reminder or warning from a manager to one person.
--
-- Both names are copied in. A memo is a record of what one person told another, and it
-- must still say who after either has left.
CREATE TABLE "memos" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL REFERENCES "companies"("id") ON DELETE cascade,
	"number" integer,
	"status" text DEFAULT 'draft' NOT NULL,
	"type" text NOT NULL,
	"level" text NOT NULL,
	"subject" text NOT NULL,
	"body" text NOT NULL,
	"recipient_id" text REFERENCES "users"("id") ON DELETE set null,
	"recipient_name" text NOT NULL,
	"recipient_designation" text,
	"issuer_id" text REFERENCES "users"("id") ON DELETE set null,
	"issuer_name" text NOT NULL,
	"issuer_designation" text,
	"evidence_wanted" jsonb,
	"evidence" jsonb,
	"issued_at" timestamp with time zone,
	"acknowledged_at" timestamp with time zone,
	"reply" text,
	"replied_at" timestamp with time zone,
	"closed_at" timestamp with time zone,
	"closed_note" text,
	"withdrawn_at" timestamp with time zone,
	"withdrawn_reason" text,
	"reminded_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "memos_number_unique" UNIQUE("company_id","number"),
	CONSTRAINT "memos_status_check" CHECK ("status" IN ('draft','issued','acknowledged','closed','withdrawn')),
	CONSTRAINT "memos_level_check" CHECK ("level" IN ('reminder','warning','final')),
	CONSTRAINT "memos_issued_check" CHECK ("status" = 'draft' OR ("number" IS NOT NULL AND "issued_at" IS NOT NULL))
);
--> statement-breakpoint
CREATE INDEX "memos_recipient_idx" ON "memos" ("company_id","recipient_id");
--> statement-breakpoint
CREATE INDEX "memos_issuer_idx" ON "memos" ("company_id","issuer_id");
--> statement-breakpoint
INSERT INTO "permissions" ("key", "description")
VALUES
	('memos:issue', 'Write and issue memos to people in your own reporting line'),
	('memos:issue-any', 'Issue memos to anybody in the company'),
	('memos:read-all', 'Read every memo in the company'),
	('memos:manage', 'Set the memo types and the reminder, and close or withdraw any memo you can read')
ON CONFLICT ("key") DO NOTHING;
--> statement-breakpoint
-- Not read-all for an administrator: what a manager wrote to one of their people is not
-- system administration. A superadmin can grant it.
INSERT INTO "role_permissions" ("role_id", "permission_id")
SELECT r."id", p."id"
  FROM "roles" r
  CROSS JOIN "permissions" p
 WHERE (r."name" = 'Superadmin' AND p."key" LIKE 'memos:%')
    OR (r."name" = 'Admin' AND p."key" IN ('memos:issue', 'memos:issue-any', 'memos:manage'))
ON CONFLICT DO NOTHING;
