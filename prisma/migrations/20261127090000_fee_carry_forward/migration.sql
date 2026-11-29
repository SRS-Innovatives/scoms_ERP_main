-- Fee Policy "carry forward unpaid fees" (MOVE): what was moved into a later year's arrears fee,
-- kept apart from discounts so concession / scholarship figures stay honest.
ALTER TABLE "StudentFeeAssignment" ADD COLUMN "carriedForwardAmount" DOUBLE PRECISION NOT NULL DEFAULT 0;
ALTER TABLE "StudentFeeAssignment" ADD COLUMN "carriedForwardToId" TEXT;
ALTER TABLE "StudentFeeAssignment" ADD COLUMN "carriedForwardAt" TIMESTAMP(3);
ALTER TABLE "StudentFeeItem" ADD COLUMN "carriedForwardAmount" DOUBLE PRECISION NOT NULL DEFAULT 0;
