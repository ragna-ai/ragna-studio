ALTER TABLE "email_drafts" ADD COLUMN "removed_attachments" jsonb DEFAULT '[]' NOT NULL;--> statement-breakpoint
ALTER TABLE "email_drafts" ADD COLUMN "attachments_synced_at" timestamp;--> statement-breakpoint
-- Entries written before this column set existed get an id (and an unknown part id), in order.
UPDATE "email_drafts" SET "attachments" = (
	SELECT jsonb_agg(
		"entry"."value" || jsonb_build_object('id', gen_random_uuid()::text, 'partId', '')
		ORDER BY "entry"."position"
	)
	FROM jsonb_array_elements("email_drafts"."attachments") WITH ORDINALITY AS "entry"("value", "position")
)
WHERE jsonb_array_length("attachments") > 0;
