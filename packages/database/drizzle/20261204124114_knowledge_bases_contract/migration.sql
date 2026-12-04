ALTER TABLE "knowledge_files" DROP CONSTRAINT "agent_context_documents_agent_id_agents_id_fkey";--> statement-breakpoint
DROP INDEX "agentContextDocument_agentId_idx";--> statement-breakpoint
ALTER TABLE "knowledge_files" DROP COLUMN "agent_id";--> statement-breakpoint
ALTER TABLE "knowledge_files" ALTER COLUMN "workspace_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "knowledge_files" ALTER COLUMN "knowledge_base_id" SET NOT NULL;