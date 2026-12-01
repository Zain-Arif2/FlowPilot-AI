BEGIN;

ALTER TABLE "AgentExecution"
  DROP CONSTRAINT "AgentExecution_aiCallCount_check";

ALTER TABLE "AgentExecution"
  ADD CONSTRAINT "AgentExecution_aiCallCount_check"
  CHECK ("aiCallCount" BETWEEN 0 AND 12);

COMMIT;
