-- Workflow Engine connected to real requests (shared/workflow/engine.js): add-only.
-- A request withdrawn while its chain runs ends as CANCELLED.
ALTER TYPE "WorkflowInstanceStatus" ADD VALUE IF NOT EXISTS 'CANCELLED';

-- The steps a request started with, so editing a chain never moves a running request.
ALTER TABLE "WorkflowInstance" ADD COLUMN "steps" JSONB;
