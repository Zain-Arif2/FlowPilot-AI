CREATE TYPE "AgentExecutionStatus" AS ENUM (
  'queued',
  'running',
  'succeeded',
  'partial',
  'failed',
  'cancelled'
);

CREATE TYPE "AgentTaskStatus" AS ENUM (
  'pending',
  'ready',
  'running',
  'succeeded',
  'failed',
  'blocked',
  'skipped'
);

CREATE TABLE "AgentExecution" (
  "id" UUID NOT NULL,
  "workspaceId" UUID NOT NULL,
  "createdById" UUID NOT NULL,
  "goal" VARCHAR(4000) NOT NULL,
  "plan" JSONB NOT NULL,
  "status" "AgentExecutionStatus" NOT NULL DEFAULT 'queued',
  "errorCode" VARCHAR(80),
  "aiCallCount" INTEGER NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "AgentExecution_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "AgentExecution_aiCallCount_check" CHECK ("aiCallCount" BETWEEN 0 AND 5),
  CONSTRAINT "AgentExecution_workspaceId_fkey"
    FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id")
    ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "AgentExecution_createdById_fkey"
    FOREIGN KEY ("createdById") REFERENCES "User"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "AgentExecution_workspaceId_id_key" UNIQUE ("workspaceId", "id")
);

CREATE TABLE "AgentTask" (
  "id" UUID NOT NULL,
  "workspaceId" UUID NOT NULL,
  "executionId" UUID NOT NULL,
  "agentId" VARCHAR(40) NOT NULL,
  "input" JSONB NOT NULL,
  "status" "AgentTaskStatus" NOT NULL DEFAULT 'pending',
  "output" JSONB,
  "errorCode" VARCHAR(80),
  "retryCount" INTEGER NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "AgentTask_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "AgentTask_retryCount_check" CHECK ("retryCount" BETWEEN 0 AND 1),
  CONSTRAINT "AgentTask_agentId_check"
    CHECK ("agentId" IN ('research', 'response', 'reporting')),
  CONSTRAINT "AgentTask_workspaceId_fkey"
    FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id")
    ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "AgentTask_workspaceId_executionId_fkey"
    FOREIGN KEY ("workspaceId", "executionId")
    REFERENCES "AgentExecution"("workspaceId", "id")
    ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "AgentTask_workspaceId_executionId_id_key"
    UNIQUE ("workspaceId", "executionId", "id")
);

CREATE TABLE "AgentTaskDependency" (
  "workspaceId" UUID NOT NULL,
  "executionId" UUID NOT NULL,
  "taskId" UUID NOT NULL,
  "dependsOnTaskId" UUID NOT NULL,
  CONSTRAINT "AgentTaskDependency_pkey"
    PRIMARY KEY ("workspaceId", "executionId", "taskId", "dependsOnTaskId"),
  CONSTRAINT "AgentTaskDependency_not_self_check" CHECK ("taskId" <> "dependsOnTaskId"),
  CONSTRAINT "AgentTaskDependency_task_fkey"
    FOREIGN KEY ("workspaceId", "executionId", "taskId")
    REFERENCES "AgentTask"("workspaceId", "executionId", "id")
    ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "AgentTaskDependency_dependency_fkey"
    FOREIGN KEY ("workspaceId", "executionId", "dependsOnTaskId")
    REFERENCES "AgentTask"("workspaceId", "executionId", "id")
    ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX "AgentExecution_workspaceId_status_createdAt_idx"
  ON "AgentExecution"("workspaceId", "status", "createdAt");
CREATE INDEX "AgentExecution_workspaceId_createdById_idx"
  ON "AgentExecution"("workspaceId", "createdById");
CREATE INDEX "AgentTask_workspaceId_executionId_status_idx"
  ON "AgentTask"("workspaceId", "executionId", "status");
CREATE INDEX "AgentTaskDependency_workspaceId_executionId_dependsOnTaskId_idx"
  ON "AgentTaskDependency"("workspaceId", "executionId", "dependsOnTaskId");

ALTER TABLE "AgentExecution" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "AgentExecution" FORCE ROW LEVEL SECURITY;
CREATE POLICY "AgentExecution_tenant_owner_access" ON "AgentExecution"
  FOR ALL
  USING (
    "workspaceId" = NULLIF(current_setting('app.workspace_id', true), '')::uuid
    AND EXISTS (
      SELECT 1 FROM "Workspace" AS owner_workspace
      WHERE owner_workspace."id" = "workspaceId"
        AND owner_workspace."ownerId" = NULLIF(current_setting('app.user_id', true), '')::uuid
    )
  )
  WITH CHECK (
    "workspaceId" = NULLIF(current_setting('app.workspace_id', true), '')::uuid
    AND EXISTS (
      SELECT 1 FROM "Workspace" AS owner_workspace
      WHERE owner_workspace."id" = "workspaceId"
        AND owner_workspace."ownerId" = NULLIF(current_setting('app.user_id', true), '')::uuid
    )
  );

ALTER TABLE "AgentTask" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "AgentTask" FORCE ROW LEVEL SECURITY;
CREATE POLICY "AgentTask_tenant_owner_access" ON "AgentTask"
  FOR ALL
  USING (
    "workspaceId" = NULLIF(current_setting('app.workspace_id', true), '')::uuid
    AND EXISTS (
      SELECT 1 FROM "Workspace" AS owner_workspace
      WHERE owner_workspace."id" = "workspaceId"
        AND owner_workspace."ownerId" = NULLIF(current_setting('app.user_id', true), '')::uuid
    )
  )
  WITH CHECK (
    "workspaceId" = NULLIF(current_setting('app.workspace_id', true), '')::uuid
    AND EXISTS (
      SELECT 1 FROM "Workspace" AS owner_workspace
      WHERE owner_workspace."id" = "workspaceId"
        AND owner_workspace."ownerId" = NULLIF(current_setting('app.user_id', true), '')::uuid
    )
  );

ALTER TABLE "AgentTaskDependency" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "AgentTaskDependency" FORCE ROW LEVEL SECURITY;
CREATE POLICY "AgentTaskDependency_tenant_owner_access" ON "AgentTaskDependency"
  FOR ALL
  USING (
    "workspaceId" = NULLIF(current_setting('app.workspace_id', true), '')::uuid
    AND EXISTS (
      SELECT 1 FROM "Workspace" AS owner_workspace
      WHERE owner_workspace."id" = "workspaceId"
        AND owner_workspace."ownerId" = NULLIF(current_setting('app.user_id', true), '')::uuid
    )
  )
  WITH CHECK (
    "workspaceId" = NULLIF(current_setting('app.workspace_id', true), '')::uuid
    AND EXISTS (
      SELECT 1 FROM "Workspace" AS owner_workspace
      WHERE owner_workspace."id" = "workspaceId"
        AND owner_workspace."ownerId" = NULLIF(current_setting('app.user_id', true), '')::uuid
    )
  );
