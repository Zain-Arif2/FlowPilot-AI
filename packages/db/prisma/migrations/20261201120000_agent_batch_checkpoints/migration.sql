ALTER TABLE "AgentTask"
  ADD COLUMN "checkpoint" JSONB,
  ADD COLUMN "failureReason" VARCHAR(240),
  ADD COLUMN "failureDetails" JSONB;
