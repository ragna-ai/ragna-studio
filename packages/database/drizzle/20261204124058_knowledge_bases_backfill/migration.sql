DO $$
DECLARE
  created_knowledge_bases integer;
  linked_files integer;
  copied_chunks integer;
BEGIN
  CREATE TEMP TABLE "agent_knowledge_base_backfill" ON COMMIT DROP AS
    SELECT a."id" AS "agent_id", a."workspace_id", a."name", uuidv7()::text AS "knowledge_base_id"
    FROM "agents" a
    WHERE NOT EXISTS (SELECT 1 FROM "agent_knowledge_bases" l WHERE l."agent_id" = a."id");

  INSERT INTO "knowledge_bases" ("id", "workspace_id", "name", "created_at", "updated_at")
    SELECT "knowledge_base_id", "workspace_id", "name", now(), now()
    FROM "agent_knowledge_base_backfill";
  GET DIAGNOSTICS created_knowledge_bases = ROW_COUNT;

  INSERT INTO "agent_knowledge_bases" ("id", "workspace_id", "agent_id", "knowledge_base_id", "created_at", "updated_at")
    SELECT uuidv7()::text, "workspace_id", "agent_id", "knowledge_base_id", now(), now()
    FROM "agent_knowledge_base_backfill";

  UPDATE "knowledge_files" f
    SET "knowledge_base_id" = l."knowledge_base_id", "workspace_id" = l."workspace_id"
    FROM "agent_knowledge_bases" l
    WHERE l."agent_id" = f."agent_id" AND f."knowledge_base_id" IS NULL;
  GET DIAGNOSTICS linked_files = ROW_COUNT;

  INSERT INTO "knowledge_index_versions" ("id", "state", "created_at", "updated_at")
    VALUES ('legacy', 'active', now(), now())
    ON CONFLICT ("id") DO NOTHING;

  INSERT INTO "knowledge_chunks" ("id", "knowledge_base_id", "file_id", "chunk_index", "heading_path", "content", "embedding", "index_version", "created_at", "updated_at")
    SELECT c."id", f."knowledge_base_id", c."document_id", c."chunk_index", '{}', c."content", c."embedding", 'legacy', c."created_at", c."updated_at"
    FROM "agent_context_document_chunks" c
    JOIN "knowledge_files" f ON f."id" = c."document_id"
    ON CONFLICT ("id") DO NOTHING;
  GET DIAGNOSTICS copied_chunks = ROW_COUNT;

  RAISE NOTICE 'knowledge_bases_backfill: created % knowledge bases, linked % files, copied % chunks',
    created_knowledge_bases, linked_files, copied_chunks;
END $$;
