CREATE TABLE "agent_knowledge_bases" (
	"id" text PRIMARY KEY,
	"workspace_id" text NOT NULL,
	"agent_id" text NOT NULL CONSTRAINT "agent_knowledge_bases_agent_id_unique" UNIQUE,
	"knowledge_base_id" text NOT NULL CONSTRAINT "agent_knowledge_bases_knowledge_base_id_unique" UNIQUE,
	"created_at" timestamp(3) DEFAULT now() NOT NULL,
	"updated_at" timestamp(3) NOT NULL,
	"deleted_at" timestamp(3)
);
--> statement-breakpoint
CREATE TABLE "knowledge_bases" (
	"id" text PRIMARY KEY,
	"workspace_id" text NOT NULL,
	"name" text NOT NULL,
	"created_at" timestamp(3) DEFAULT now() NOT NULL,
	"updated_at" timestamp(3) NOT NULL,
	"deleted_at" timestamp(3),
	CONSTRAINT "knowledge_bases_workspace_id_unique" UNIQUE("workspace_id","id")
);
--> statement-breakpoint
CREATE TABLE "knowledge_chunks" (
	"id" text PRIMARY KEY,
	"knowledge_base_id" text NOT NULL,
	"file_id" text NOT NULL,
	"chunk_index" integer NOT NULL,
	"heading_path" text[] DEFAULT '{}'::text[] NOT NULL,
	"content" text NOT NULL,
	"embedding" vector NOT NULL,
	"index_version" text NOT NULL,
	"search" tsvector GENERATED ALWAYS AS (to_tsvector('simple', content)) STORED,
	"created_at" timestamp(3) DEFAULT now() NOT NULL,
	"updated_at" timestamp(3) NOT NULL,
	"deleted_at" timestamp(3)
);
--> statement-breakpoint
CREATE TABLE "knowledge_index_versions" (
	"id" text PRIMARY KEY,
	"state" text NOT NULL,
	"created_at" timestamp(3) DEFAULT now() NOT NULL,
	"updated_at" timestamp(3) NOT NULL
);
--> statement-breakpoint
CREATE TABLE "knowledge_outbox" (
	"id" text PRIMARY KEY,
	"kind" text NOT NULL,
	"file_id" text NOT NULL,
	"knowledge_base_id" text NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"processed_at" timestamp(3),
	"created_at" timestamp(3) DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "agent_context_documents" RENAME TO "knowledge_files";--> statement-breakpoint
ALTER TABLE "knowledge_files" ADD COLUMN "workspace_id" text;--> statement-breakpoint
ALTER TABLE "knowledge_files" ADD COLUMN "knowledge_base_id" text;--> statement-breakpoint
ALTER TABLE "knowledge_files" ADD COLUMN "content_hash" text;--> statement-breakpoint
ALTER TABLE "knowledge_files" ADD COLUMN "engine" text;--> statement-breakpoint
ALTER TABLE "knowledge_files" ADD COLUMN "engine_ref" text;--> statement-breakpoint
CREATE INDEX "knowledgeBase_workspaceId_idx" ON "knowledge_bases" ("workspace_id");--> statement-breakpoint
CREATE INDEX "knowledgeFile_knowledgeBaseId_idx" ON "knowledge_files" ("knowledge_base_id");--> statement-breakpoint
CREATE INDEX "knowledgeChunk_knowledgeBaseId_indexVersion_idx" ON "knowledge_chunks" ("knowledge_base_id","index_version");--> statement-breakpoint
CREATE INDEX "knowledgeChunk_fileId_idx" ON "knowledge_chunks" ("file_id");--> statement-breakpoint
CREATE INDEX "knowledgeChunk_search_idx" ON "knowledge_chunks" USING gin ("search");--> statement-breakpoint
CREATE UNIQUE INDEX "knowledgeIndexVersion_active_idx" ON "knowledge_index_versions" ("state") WHERE "state" = 'active';--> statement-breakpoint
CREATE UNIQUE INDEX "knowledgeIndexVersion_target_idx" ON "knowledge_index_versions" ("state") WHERE "state" = 'target';--> statement-breakpoint
CREATE INDEX "knowledgeOutbox_processedAt_idx" ON "knowledge_outbox" ("processed_at");--> statement-breakpoint
ALTER TABLE "agent_knowledge_bases" ADD CONSTRAINT "agent_knowledge_bases_workspace_id_workspaces_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "agent_knowledge_bases" ADD CONSTRAINT "agent_knowledge_bases_agent_workspace_fk" FOREIGN KEY ("workspace_id","agent_id") REFERENCES "agents"("workspace_id","id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "agent_knowledge_bases" ADD CONSTRAINT "agent_knowledge_bases_knowledge_base_workspace_fk" FOREIGN KEY ("workspace_id","knowledge_base_id") REFERENCES "knowledge_bases"("workspace_id","id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "knowledge_bases" ADD CONSTRAINT "knowledge_bases_workspace_id_workspaces_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "knowledge_files" ADD CONSTRAINT "knowledge_files_knowledge_base_workspace_fk" FOREIGN KEY ("workspace_id","knowledge_base_id") REFERENCES "knowledge_bases"("workspace_id","id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "knowledge_chunks" ADD CONSTRAINT "knowledge_chunks_knowledge_base_id_knowledge_bases_id_fkey" FOREIGN KEY ("knowledge_base_id") REFERENCES "knowledge_bases"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "knowledge_chunks" ADD CONSTRAINT "knowledge_chunks_file_id_knowledge_files_id_fkey" FOREIGN KEY ("file_id") REFERENCES "knowledge_files"("id") ON DELETE CASCADE;