-- Plans & packages: Basic / Standard / Premium + custom plans + add-ons, applied to institutions
-- (modules + sub-modules), with prices for plan-based invoices. Add-only: existing rows keep working.
-- AlterTable
ALTER TABLE "Institution" ADD COLUMN     "pendingPlanChange" JSONB,
ADD COLUMN     "planAddOns" JSONB,
ADD COLUMN     "planCustomised" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "planId" TEXT;

-- AlterTable
ALTER TABLE "Invoice" ADD COLUMN     "lineItems" JSONB,
ADD COLUMN     "studentCount" INTEGER;

-- AlterTable
ALTER TABLE "Subscription" ADD COLUMN     "addOns" JSONB,
ADD COLUMN     "billingCycle" TEXT,
ADD COLUMN     "endedAt" TIMESTAMP(3),
ADD COLUMN     "minAnnualAmount" DOUBLE PRECISION,
ADD COLUMN     "pricePerStudent" DOUBLE PRECISION;

-- AlterTable
ALTER TABLE "SubscriptionPlan" ADD COLUMN     "billingCycle" TEXT NOT NULL DEFAULT 'YEARLY',
ADD COLUMN     "code" TEXT,
ADD COLUMN     "description" TEXT,
ADD COLUMN     "disabledFeatures" JSONB,
ADD COLUMN     "forInstitutionId" TEXT,
ADD COLUMN     "isActive" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "kind" TEXT NOT NULL DEFAULT 'MAIN',
ADD COLUMN     "minAnnualAmount" DOUBLE PRECISION NOT NULL DEFAULT 0,
ADD COLUMN     "modules" JSONB,
ADD COLUMN     "notes" TEXT,
ADD COLUMN     "priceByType" JSONB,
ADD COLUMN     "pricePerStudent" DOUBLE PRECISION NOT NULL DEFAULT 0,
ADD COLUMN     "setupFee" DOUBLE PRECISION NOT NULL DEFAULT 0,
ADD COLUMN     "showUpsell" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "smsCreditsIncluded" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "sortOrder" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

-- CreateTable
CREATE TABLE "PlanAddOn" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "modules" JSONB,
    "pricePerStudent" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "flatPrice" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PlanAddOn_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "PlanAddOn_code_key" ON "PlanAddOn"("code");

-- CreateIndex
CREATE UNIQUE INDEX "SubscriptionPlan_code_key" ON "SubscriptionPlan"("code");

-- AddForeignKey
ALTER TABLE "Institution" ADD CONSTRAINT "Institution_planId_fkey" FOREIGN KEY ("planId") REFERENCES "SubscriptionPlan"("id") ON DELETE SET NULL ON UPDATE CASCADE;

