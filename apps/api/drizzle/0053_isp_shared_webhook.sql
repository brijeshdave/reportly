-- One address for a whole company's links, so a monitoring tool needs one notification. Each
-- message goes to the link with its monitor number; those no link has wait to be matched.
CREATE TABLE "isp_shared_webhooks" (
	"company_id" uuid PRIMARY KEY NOT NULL REFERENCES "companies"("id") ON DELETE cascade,
	"hash" text NOT NULL,
	"set_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_heard_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "isp_waiting_monitors" (
	"company_id" uuid NOT NULL REFERENCES "companies"("id") ON DELETE cascade,
	"monitor_id" text NOT NULL,
	"name" text,
	"state" text NOT NULL,
	"at" timestamp with time zone NOT NULL,
	"message" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "isp_waiting_monitors_pk" PRIMARY KEY("company_id","monitor_id")
);
