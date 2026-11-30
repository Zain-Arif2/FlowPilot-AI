CREATE TYPE "SupportAnalysisStatus" AS ENUM (
  'queued',
  'running',
  'succeeded',
  'partial',
  'failed'
);

CREATE TYPE "AnalysisSourceRole" AS ENUM ('complaint', 'faq');
CREATE TYPE "ReplyDraftStatus" AS ENUM ('draft', 'approved', 'rejected');
CREATE TYPE "ReplyDecisionValue" AS ENUM ('approved', 'rejected');

CREATE TABLE "SupportAnalysis" (
  "id" UUID NOT NULL,
  "workspaceId" UUID NOT NULL,
  "createdById" UUID NOT NULL,
  "agentExecutionId" UUID NOT NULL,
  "goal" VARCHAR(4000) NOT NULL,
  "status" "SupportAnalysisStatus" NOT NULL DEFAULT 'queued',
  "errorCode" VARCHAR(80),
  "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "SupportAnalysis_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "SupportAnalysis_workspaceId_fkey"
    FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id")
    ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "SupportAnalysis_createdById_fkey"
    FOREIGN KEY ("createdById") REFERENCES "User"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "SupportAnalysis_workspaceId_agentExecutionId_fkey"
    FOREIGN KEY ("workspaceId", "agentExecutionId")
    REFERENCES "AgentExecution"("workspaceId", "id")
    ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "SupportAnalysis_agentExecutionId_key" UNIQUE ("agentExecutionId"),
  CONSTRAINT "SupportAnalysis_workspaceId_id_key" UNIQUE ("workspaceId", "id"),
  CONSTRAINT "SupportAnalysis_workspaceId_agentExecutionId_key"
    UNIQUE ("workspaceId", "agentExecutionId")
);

CREATE TABLE "AnalysisSource" (
  "id" UUID NOT NULL,
  "workspaceId" UUID NOT NULL,
  "analysisId" UUID NOT NULL,
  "documentId" UUID NOT NULL,
  "role" "AnalysisSourceRole" NOT NULL,
  "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AnalysisSource_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "AnalysisSource_workspaceId_fkey"
    FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id")
    ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "AnalysisSource_workspaceId_analysisId_fkey"
    FOREIGN KEY ("workspaceId", "analysisId")
    REFERENCES "SupportAnalysis"("workspaceId", "id")
    ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "AnalysisSource_workspaceId_documentId_fkey"
    FOREIGN KEY ("workspaceId", "documentId")
    REFERENCES "Document"("workspaceId", "id")
    ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "AnalysisSource_workspaceId_id_key" UNIQUE ("workspaceId", "id"),
  CONSTRAINT "AnalysisSource_workspaceId_analysisId_id_key"
    UNIQUE ("workspaceId", "analysisId", "id"),
  CONSTRAINT "AnalysisSource_workspaceId_analysisId_role_documentId_key"
    UNIQUE ("workspaceId", "analysisId", "role", "documentId")
);

CREATE TABLE "SupportReport" (
  "id" UUID NOT NULL,
  "workspaceId" UUID NOT NULL,
  "analysisId" UUID NOT NULL,
  "summary" VARCHAR(2000) NOT NULL,
  "findings" JSONB NOT NULL,
  "incompleteTasks" JSONB NOT NULL,
  "failedTasks" JSONB NOT NULL,
  "missingKnowledge" BOOLEAN NOT NULL DEFAULT FALSE,
  "warnings" JSONB NOT NULL DEFAULT '[]',
  "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "SupportReport_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "SupportReport_workspaceId_fkey"
    FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id")
    ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "SupportReport_workspaceId_analysisId_fkey"
    FOREIGN KEY ("workspaceId", "analysisId")
    REFERENCES "SupportAnalysis"("workspaceId", "id")
    ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "SupportReport_workspaceId_analysisId_key"
    UNIQUE ("workspaceId", "analysisId")
);

CREATE TABLE "ReplyDraft" (
  "id" UUID NOT NULL,
  "workspaceId" UUID NOT NULL,
  "analysisId" UUID NOT NULL,
  "complaintSourceId" UUID NOT NULL,
  "content" TEXT NOT NULL,
  "evidence" JSONB NOT NULL,
  "unsupportedClaims" JSONB NOT NULL,
  "revision" INTEGER NOT NULL DEFAULT 1,
  "status" "ReplyDraftStatus" NOT NULL DEFAULT 'draft',
  "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "ReplyDraft_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "ReplyDraft_workspaceId_fkey"
    FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id")
    ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "ReplyDraft_workspaceId_analysisId_fkey"
    FOREIGN KEY ("workspaceId", "analysisId")
    REFERENCES "SupportAnalysis"("workspaceId", "id")
    ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "ReplyDraft_complaintSource_fkey"
    FOREIGN KEY ("workspaceId", "analysisId", "complaintSourceId")
    REFERENCES "AnalysisSource"("workspaceId", "analysisId", "id")
    ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "ReplyDraft_workspaceId_id_key" UNIQUE ("workspaceId", "id"),
  CONSTRAINT "ReplyDraft_workspaceId_analysisId_complaintSourceId_key"
    UNIQUE ("workspaceId", "analysisId", "complaintSourceId")
);

CREATE TABLE "ReplyDecision" (
  "id" UUID NOT NULL,
  "workspaceId" UUID NOT NULL,
  "replyDraftId" UUID NOT NULL,
  "revision" INTEGER NOT NULL,
  "decision" "ReplyDecisionValue" NOT NULL,
  "decidedById" UUID NOT NULL,
  "decidedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ReplyDecision_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "ReplyDecision_workspaceId_fkey"
    FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id")
    ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "ReplyDecision_workspaceId_replyDraftId_fkey"
    FOREIGN KEY ("workspaceId", "replyDraftId")
    REFERENCES "ReplyDraft"("workspaceId", "id")
    ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "ReplyDecision_decidedById_fkey"
    FOREIGN KEY ("decidedById") REFERENCES "User"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "ReplyDecision_workspaceId_replyDraftId_revision_key"
    UNIQUE ("workspaceId", "replyDraftId", "revision")
);

CREATE INDEX "SupportAnalysis_workspaceId_status_createdAt_idx"
  ON "SupportAnalysis"("workspaceId", "status", "createdAt");
CREATE INDEX "AnalysisSource_workspaceId_analysisId_role_idx"
  ON "AnalysisSource"("workspaceId", "analysisId", "role");
CREATE INDEX "SupportReport_workspaceId_createdAt_idx"
  ON "SupportReport"("workspaceId", "createdAt");
CREATE INDEX "ReplyDraft_workspaceId_analysisId_status_idx"
  ON "ReplyDraft"("workspaceId", "analysisId", "status");
CREATE INDEX "ReplyDecision_workspaceId_decidedById_decidedAt_idx"
  ON "ReplyDecision"("workspaceId", "decidedById", "decidedAt");

DO $$
DECLARE
  table_name TEXT;
BEGIN
  FOREACH table_name IN ARRAY ARRAY[
    'SupportAnalysis',
    'AnalysisSource',
    'SupportReport',
    'ReplyDraft',
    'ReplyDecision'
  ]
  LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', table_name);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', table_name);
    EXECUTE format(
      'CREATE POLICY %I ON %I FOR ALL USING (
        "workspaceId" = NULLIF(current_setting(''app.workspace_id'', true), '''')::uuid
        AND EXISTS (
          SELECT 1 FROM "Workspace" AS owner_workspace
          WHERE owner_workspace."id" = "workspaceId"
            AND owner_workspace."ownerId" = NULLIF(current_setting(''app.user_id'', true), '''')::uuid
        )
      ) WITH CHECK (
        "workspaceId" = NULLIF(current_setting(''app.workspace_id'', true), '''')::uuid
        AND EXISTS (
          SELECT 1 FROM "Workspace" AS owner_workspace
          WHERE owner_workspace."id" = "workspaceId"
            AND owner_workspace."ownerId" = NULLIF(current_setting(''app.user_id'', true), '''')::uuid
        )
      )',
      table_name || '_tenant_owner_access',
      table_name
    );
  END LOOP;
END
$$;
