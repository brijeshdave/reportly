-- Memos to several people, templates, notes to rest one on, and what happens after it.

ALTER TABLE "memos"
	ADD COLUMN "batch_id" uuid,
	ADD COLUMN "reply_by" date,
	ADD COLUMN "reply_reminded_at" timestamp with time zone,
	ADD COLUMN "no_reply_told_at" timestamp with time zone,
	ADD COLUMN "follow_up_on" date,
	ADD COLUMN "follow_up_told_at" timestamp with time zone,
	ADD COLUMN "outcome" text,
	ADD COLUMN "follows_id" uuid REFERENCES "memos"("id") ON DELETE set null,
	ADD COLUMN "notes" jsonb,
	ADD CONSTRAINT "memos_outcome_check" CHECK ("outcome" IN ('improved','not_improved'));
--> statement-breakpoint
CREATE INDEX "memos_batch_idx" ON "memos" ("batch_id");
--> statement-breakpoint
CREATE TABLE "memo_notes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL REFERENCES "companies"("id") ON DELETE cascade,
	"person_id" text NOT NULL REFERENCES "users"("id") ON DELETE cascade,
	"author_id" text REFERENCES "users"("id") ON DELETE set null,
	"author_name" text NOT NULL,
	"type" text NOT NULL,
	"day" date NOT NULL,
	"text" text NOT NULL,
	"memo_id" uuid REFERENCES "memos"("id") ON DELETE set null,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "memo_notes_person_idx" ON "memo_notes" ("company_id","person_id");
--> statement-breakpoint
CREATE INDEX "memo_notes_memo_idx" ON "memo_notes" ("memo_id");
--> statement-breakpoint
CREATE TABLE "memo_templates" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL REFERENCES "companies"("id") ON DELETE cascade,
	"ready_id" text,
	"name" text NOT NULL,
	"type" text NOT NULL,
	"level" text NOT NULL,
	"subject" text NOT NULL,
	"body" text NOT NULL,
	"evidence_kinds" jsonb NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "memo_templates_name_unique" UNIQUE("company_id","name"),
	CONSTRAINT "memo_templates_ready_unique" UNIQUE("company_id","ready_id"),
	CONSTRAINT "memo_templates_level_check" CHECK ("level" IN ('reminder','warning','final'))
);
--> statement-breakpoint
INSERT INTO "permissions" ("key", "description")
VALUES ('memos:templates', 'Create, change and switch off the memo templates')
ON CONFLICT ("key") DO NOTHING;
--> statement-breakpoint
INSERT INTO "role_permissions" ("role_id", "permission_id")
SELECT r."id", p."id"
  FROM "roles" r
  CROSS JOIN "permissions" p
 WHERE r."name" IN ('Superadmin', 'Admin') AND p."key" = 'memos:templates'
ON CONFLICT DO NOTHING;
