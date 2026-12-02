-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "IntegrationChannel" ADD VALUE 'AI_ASSISTANT';
ALTER TYPE "IntegrationChannel" ADD VALUE 'PUSH_NOTIFICATIONS';

-- AlterTable
ALTER TABLE "IntegrationProvider" ADD COLUMN     "statusSetManually" BOOLEAN NOT NULL DEFAULT false;

