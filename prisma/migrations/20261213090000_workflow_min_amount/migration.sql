-- Workflow Engine round 2 (shared/workflow/engine.js): add-only.
-- Expense / Purchase order chains may apply only from an amount upwards; null = every amount.
ALTER TABLE "WorkflowDefinition" ADD COLUMN "minAmount" DOUBLE PRECISION;
