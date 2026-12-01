ALTER TABLE "AgentTask"
  ADD COLUMN "checkpoint" JSONB,
  ADD COLUMN "failureReason" VARCHAR(240),
  ADD COLUMN "failureDetails" JSONB;

ALTER TABLE "ReplyDraft"
  ADD COLUMN "complaintItemId" VARCHAR(80);
