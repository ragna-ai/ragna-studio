CREATE TABLE "job_outbox" (
	"id" text PRIMARY KEY,
	"queue" text NOT NULL,
	"job_name" text NOT NULL,
	"data" jsonb NOT NULL,
	"opts" jsonb DEFAULT '{}' NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"last_error" text,
	"available_at" timestamp(3) DEFAULT now() NOT NULL,
	"sent_at" timestamp(3),
	"created_at" timestamp(3) DEFAULT now() NOT NULL
);
--> statement-breakpoint
DROP TABLE "knowledge_outbox";--> statement-breakpoint
CREATE INDEX "jobOutbox_unsent_idx" ON "job_outbox" ("id") WHERE "sent_at" is null;