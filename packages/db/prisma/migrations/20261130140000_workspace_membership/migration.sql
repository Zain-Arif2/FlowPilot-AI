CREATE TYPE "WorkspaceMemberRole" AS ENUM ('admin', 'member', 'reviewer');

CREATE TABLE "WorkspaceMember" (
  "id" UUID NOT NULL,
  "workspaceId" UUID NOT NULL,
  "userId" UUID NOT NULL,
  "role" "WorkspaceMemberRole" NOT NULL,
  "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "WorkspaceMember_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "WorkspaceMember_workspaceId_fkey"
    FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id")
    ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "WorkspaceMember_userId_fkey"
    FOREIGN KEY ("userId") REFERENCES "User"("id")
    ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "WorkspaceMember_workspaceId_userId_key"
    UNIQUE ("workspaceId", "userId"),
  CONSTRAINT "WorkspaceMember_workspaceId_id_key"
    UNIQUE ("workspaceId", "id")
);

CREATE TABLE "WorkspaceInvite" (
  "id" UUID NOT NULL,
  "workspaceId" UUID NOT NULL,
  "email" VARCHAR(254) NOT NULL,
  "role" "WorkspaceMemberRole" NOT NULL,
  "tokenHash" VARCHAR(64) NOT NULL,
  "expiresAt" TIMESTAMPTZ(6) NOT NULL,
  "revokedAt" TIMESTAMPTZ(6),
  "usedAt" TIMESTAMPTZ(6),
  "createdById" UUID NOT NULL,
  "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "WorkspaceInvite_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "WorkspaceInvite_workspaceId_fkey"
    FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id")
    ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "WorkspaceInvite_createdById_fkey"
    FOREIGN KEY ("createdById") REFERENCES "User"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "WorkspaceInvite_tokenHash_key" UNIQUE ("tokenHash"),
  CONSTRAINT "WorkspaceInvite_workspaceId_id_key" UNIQUE ("workspaceId", "id")
);

CREATE INDEX "WorkspaceMember_userId_createdAt_idx"
  ON "WorkspaceMember"("userId", "createdAt");
CREATE INDEX "WorkspaceMember_workspaceId_role_idx"
  ON "WorkspaceMember"("workspaceId", "role");
CREATE INDEX "WorkspaceInvite_workspaceId_createdAt_idx"
  ON "WorkspaceInvite"("workspaceId", "createdAt");
CREATE INDEX "WorkspaceInvite_workspaceId_expiresAt_idx"
  ON "WorkspaceInvite"("workspaceId", "expiresAt");

INSERT INTO "WorkspaceMember" ("id", "workspaceId", "userId", "role", "updatedAt")
SELECT gen_random_uuid(), "id", "ownerId", 'admin', CURRENT_TIMESTAMP
FROM "Workspace"
ON CONFLICT ("workspaceId", "userId") DO NOTHING;

ALTER TABLE "Document"
  ADD COLUMN "uploadedByUserId" UUID;
UPDATE "Document" SET "uploadedByUserId" = "uploadedById";
ALTER TABLE "Document" ALTER COLUMN "uploadedByUserId" SET NOT NULL;
ALTER TABLE "Document"
  ADD CONSTRAINT "Document_uploadedByUserId_fkey"
  FOREIGN KEY ("uploadedByUserId") REFERENCES "User"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE INDEX "Document_uploadedByUserId_idx"
  ON "Document"("uploadedByUserId");

ALTER TABLE "Execution"
  ADD COLUMN "startedById" UUID;
UPDATE "Execution" SET "startedById" = "createdById";
ALTER TABLE "Execution" ALTER COLUMN "startedById" SET NOT NULL;
ALTER TABLE "Execution"
  ADD CONSTRAINT "Execution_startedById_fkey"
  FOREIGN KEY ("startedById") REFERENCES "User"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE INDEX "Execution_workspaceId_startedById_idx"
  ON "Execution"("workspaceId", "startedById");

ALTER TABLE "Approval"
  ADD COLUMN "decidedByUserId" UUID;
UPDATE "Approval" SET "decidedByUserId" = "decidedById"
WHERE "decidedById" IS NOT NULL;
ALTER TABLE "Approval"
  ADD CONSTRAINT "Approval_decidedByUserId_fkey"
  FOREIGN KEY ("decidedByUserId") REFERENCES "User"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE INDEX "Approval_workspaceId_decidedByUserId_idx"
  ON "Approval"("workspaceId", "decidedByUserId");

CREATE FUNCTION "app_workspace_member_role"(target_workspace UUID, target_user UUID)
RETURNS TEXT
LANGUAGE SQL
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
  SELECT CASE
    WHEN target_user = NULLIF(current_setting('app.user_id', true), '')::uuid
    THEN (
      SELECT "role"::TEXT
      FROM public."WorkspaceMember"
      WHERE "workspaceId" = target_workspace AND "userId" = target_user
    )
    ELSE NULL
  END;
$$;

CREATE FUNCTION "app_workspace_member_access"(target_workspace UUID, target_user UUID)
RETURNS BOOLEAN
LANGUAGE SQL
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
  SELECT "app_workspace_member_role"(target_workspace, target_user) IS NOT NULL
$$;

CREATE FUNCTION "app_workspace_admin_access"(target_workspace UUID, target_user UUID)
RETURNS BOOLEAN
LANGUAGE SQL
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
  SELECT "app_workspace_member_role"(target_workspace, target_user) = 'admin'
$$;

CREATE FUNCTION "app_guard_workspace_invite_update"()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  current_user_id UUID := NULLIF(current_setting('app.user_id', true), '')::uuid;
BEGIN
  IF "app_workspace_admin_access"(OLD."workspaceId", current_user_id) THEN
    RETURN NEW;
  END IF;
  IF current_user_id IS NULL
    OR lower(OLD."email") <> (
      SELECT lower("email") FROM public."User" WHERE "id" = current_user_id
    )
    OR OLD."usedAt" IS NOT NULL
    OR OLD."revokedAt" IS NOT NULL
    OR OLD."expiresAt" <= CURRENT_TIMESTAMP
    OR NEW."usedAt" IS NULL
    OR NEW."id" IS DISTINCT FROM OLD."id"
    OR NEW."workspaceId" IS DISTINCT FROM OLD."workspaceId"
    OR NEW."email" IS DISTINCT FROM OLD."email"
    OR NEW."role" IS DISTINCT FROM OLD."role"
    OR NEW."tokenHash" IS DISTINCT FROM OLD."tokenHash"
    OR NEW."expiresAt" IS DISTINCT FROM OLD."expiresAt"
    OR NEW."revokedAt" IS DISTINCT FROM OLD."revokedAt"
    OR NEW."createdById" IS DISTINCT FROM OLD."createdById"
    OR NEW."createdAt" IS DISTINCT FROM OLD."createdAt"
  THEN
    RAISE EXCEPTION 'Workspace invite updates require administrator authorization or valid invite consumption';
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER "WorkspaceInvite_guard_update"
  BEFORE UPDATE ON "WorkspaceInvite"
  FOR EACH ROW
  EXECUTE FUNCTION "app_guard_workspace_invite_update"();

ALTER TABLE "Workspace" NO FORCE ROW LEVEL SECURITY;

CREATE FUNCTION "app_workspace_owner_access"(target_workspace UUID, target_user UUID)
RETURNS BOOLEAN
LANGUAGE SQL
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
  SELECT target_user = NULLIF(current_setting('app.user_id', true), '')::uuid
    AND target_workspace = NULLIF(current_setting('app.workspace_id', true), '')::uuid
    AND current_setting('app.workspace_owner_setup', true) = 'true'
$$;

ALTER TABLE "WorkspaceMember" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "WorkspaceMember_read_workspace_members" ON "WorkspaceMember"
  FOR SELECT
  USING (
    "userId" = NULLIF(current_setting('app.user_id', true), '')::uuid
    OR (
      "workspaceId" = NULLIF(current_setting('app.workspace_id', true), '')::uuid
      AND "app_workspace_member_access"(
        "workspaceId",
        NULLIF(current_setting('app.user_id', true), '')::uuid
      )
    )
  );
CREATE POLICY "WorkspaceMember_insert_owner_or_invitee" ON "WorkspaceMember"
  FOR INSERT
  WITH CHECK (
    (
      "role" = 'admin'
      AND "app_workspace_owner_access"(
        "workspaceId",
        NULLIF(current_setting('app.user_id', true), '')::uuid
      )
    )
    OR (
      "workspaceId" = NULLIF(current_setting('app.workspace_id', true), '')::uuid
      AND "userId" = NULLIF(current_setting('app.user_id', true), '')::uuid
      AND EXISTS (
        SELECT 1
        FROM public."WorkspaceInvite" AS accepted_invite
        JOIN public."User" AS invitee ON invitee."id" = "userId"
        WHERE accepted_invite."workspaceId" = "WorkspaceMember"."workspaceId"
          AND lower(accepted_invite."email") = lower(invitee."email")
          AND accepted_invite."role" = "WorkspaceMember"."role"
          AND accepted_invite."usedAt" IS NOT NULL
          AND accepted_invite."revokedAt" IS NULL
          AND accepted_invite."expiresAt" > CURRENT_TIMESTAMP
      )
    )
  );
CREATE POLICY "WorkspaceMember_update_admin" ON "WorkspaceMember"
  FOR UPDATE
  USING (
    "workspaceId" = NULLIF(current_setting('app.workspace_id', true), '')::uuid
    AND "app_workspace_admin_access"(
      "workspaceId",
      NULLIF(current_setting('app.user_id', true), '')::uuid
    )
  )
  WITH CHECK (
    "workspaceId" = NULLIF(current_setting('app.workspace_id', true), '')::uuid
    AND "app_workspace_admin_access"(
      "workspaceId",
      NULLIF(current_setting('app.user_id', true), '')::uuid
    )
  );
CREATE POLICY "WorkspaceMember_delete_admin" ON "WorkspaceMember"
  FOR DELETE
  USING (
    "workspaceId" = NULLIF(current_setting('app.workspace_id', true), '')::uuid
    AND "app_workspace_admin_access"(
      "workspaceId",
      NULLIF(current_setting('app.user_id', true), '')::uuid
    )
  );

ALTER TABLE "WorkspaceInvite" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "WorkspaceInvite" FORCE ROW LEVEL SECURITY;
CREATE POLICY "WorkspaceInvite_read_admin_or_invitee" ON "WorkspaceInvite"
  FOR SELECT
  USING (
    (
      "workspaceId" = NULLIF(current_setting('app.workspace_id', true), '')::uuid
      AND "app_workspace_admin_access"(
        "workspaceId",
        NULLIF(current_setting('app.user_id', true), '')::uuid
      )
    )
    OR lower("email") = (
      SELECT lower("email") FROM public."User"
      WHERE "id" = NULLIF(current_setting('app.user_id', true), '')::uuid
    )
  );
CREATE POLICY "WorkspaceInvite_insert_admin" ON "WorkspaceInvite"
  FOR INSERT
  WITH CHECK (
    "workspaceId" = NULLIF(current_setting('app.workspace_id', true), '')::uuid
    AND "app_workspace_admin_access"(
      "workspaceId",
      NULLIF(current_setting('app.user_id', true), '')::uuid
    )
  );
CREATE POLICY "WorkspaceInvite_update_admin_or_invitee" ON "WorkspaceInvite"
  FOR UPDATE
  USING (
    (
      "workspaceId" = NULLIF(current_setting('app.workspace_id', true), '')::uuid
      AND "app_workspace_admin_access"(
        "workspaceId",
        NULLIF(current_setting('app.user_id', true), '')::uuid
      )
    )
    OR lower("email") = (
      SELECT lower("email") FROM public."User"
      WHERE "id" = NULLIF(current_setting('app.user_id', true), '')::uuid
    )
  )
  WITH CHECK (
    (
      "workspaceId" = NULLIF(current_setting('app.workspace_id', true), '')::uuid
      AND "app_workspace_admin_access"(
        "workspaceId",
        NULLIF(current_setting('app.user_id', true), '')::uuid
      )
    )
    OR lower("email") = (
      SELECT lower("email") FROM public."User"
      WHERE "id" = NULLIF(current_setting('app.user_id', true), '')::uuid
    )
  );
CREATE POLICY "WorkspaceInvite_delete_admin" ON "WorkspaceInvite"
  FOR DELETE
  USING (
    "workspaceId" = NULLIF(current_setting('app.workspace_id', true), '')::uuid
    AND "app_workspace_admin_access"(
      "workspaceId",
      NULLIF(current_setting('app.user_id', true), '')::uuid
    )
  );

ALTER TABLE "Workspace" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Workspace" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Workspace_owner_access" ON "Workspace";
CREATE POLICY "Workspace_member_access" ON "Workspace"
  FOR ALL
  USING (
    (
      "app_workspace_member_access"(
        "id",
        NULLIF(current_setting('app.user_id', true), '')::uuid
      )
      OR (
        "ownerId" = NULLIF(current_setting('app.user_id', true), '')::uuid
        AND current_setting('app.workspace_owner_setup', true) = 'true'
      )
    )
  )
  WITH CHECK (
    "ownerId" = NULLIF(current_setting('app.user_id', true), '')::uuid
    OR "app_workspace_admin_access"(
      "id",
      NULLIF(current_setting('app.user_id', true), '')::uuid
    )
  );

DO $$
DECLARE
  table_name TEXT;
BEGIN
  FOREACH table_name IN ARRAY ARRAY[
    'Document',
    'Workflow',
    'Execution',
    'ExecutionStep',
    'StepAttempt',
    'ExecutionEvent',
    'Report',
    'Approval',
    'PendingReport',
    'ExecutionArtifact',
    'AgentExecution',
    'AgentTask',
    'AgentTaskDependency',
    'SupportAnalysis',
    'AnalysisSource',
    'SupportReport',
    'ReplyDraft',
    'ReplyDecision'
  ]
  LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', table_name);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', table_name);
    EXECUTE format('DROP POLICY IF EXISTS %I ON %I',
      table_name || '_tenant_owner_access', table_name);
    EXECUTE format('DROP POLICY IF EXISTS %I ON %I',
      table_name || '_tenant_access', table_name);
    EXECUTE format(
      'CREATE POLICY %I ON %I FOR ALL USING (
        "workspaceId" = NULLIF(current_setting(''app.workspace_id'', true), '''')::uuid
        AND "app_workspace_member_access"(
          "workspaceId",
          NULLIF(current_setting(''app.user_id'', true), '''')::uuid
        )
      ) WITH CHECK (
        "workspaceId" = NULLIF(current_setting(''app.workspace_id'', true), '''')::uuid
        AND "app_workspace_member_access"(
          "workspaceId",
          NULLIF(current_setting(''app.user_id'', true), '''')::uuid
        )
      )',
      table_name || '_tenant_access',
      table_name
    );
  END LOOP;
END
$$;
