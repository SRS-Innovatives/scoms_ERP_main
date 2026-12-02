-- CreateEnum
CREATE TYPE "PaymentProvider" AS ENUM ('RAZORPAY', 'PHONEPE', 'PAYTM', 'SIMULATED');

-- CreateEnum
CREATE TYPE "PaymentGatewayEnvironment" AS ENUM ('TEST', 'LIVE');

-- CreateEnum
CREATE TYPE "PaymentOrderPurpose" AS ENUM ('STUDENT_FEE', 'PRE_ADMISSION');

-- CreateEnum
CREATE TYPE "PaymentOrderStatus" AS ENUM ('CREATED', 'PAID', 'FAILED', 'EXPIRED');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "PaymentMode" ADD VALUE 'PHONEPE';
ALTER TYPE "PaymentMode" ADD VALUE 'PAYTM';

-- CreateTable
CREATE TABLE "InstitutionPaymentGateway" (
    "id" TEXT NOT NULL,
    "institutionId" TEXT NOT NULL,
    "provider" "PaymentProvider" NOT NULL,
    "environment" "PaymentGatewayEnvironment" NOT NULL DEFAULT 'TEST',
    "isActive" BOOLEAN NOT NULL DEFAULT false,
    "merchantId" TEXT NOT NULL,
    "secret" TEXT NOT NULL,
    "config" JSONB,
    "lastTestAt" TIMESTAMP(3),
    "lastTestOk" BOOLEAN,
    "lastTestMessage" TEXT,
    "updatedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "InstitutionPaymentGateway_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PaymentOrder" (
    "id" TEXT NOT NULL,
    "institutionId" TEXT NOT NULL,
    "provider" "PaymentProvider" NOT NULL,
    "environment" "PaymentGatewayEnvironment" NOT NULL DEFAULT 'TEST',
    "purpose" "PaymentOrderPurpose" NOT NULL,
    "studentId" TEXT,
    "studentFeeAssignmentId" TEXT,
    "preAdmissionApplicationId" TEXT,
    "amount" DOUBLE PRECISION NOT NULL,
    "merchantOrderId" TEXT NOT NULL,
    "gatewayOrderId" TEXT,
    "gatewayPaymentId" TEXT,
    "checkoutData" JSONB,
    "paymentMethod" TEXT,
    "status" "PaymentOrderStatus" NOT NULL DEFAULT 'CREATED',
    "failureReason" TEXT,
    "client" TEXT,
    "returnUrl" TEXT,
    "createdById" TEXT,
    "feePaymentId" TEXT,
    "receiptNumber" TEXT,
    "paidAt" TIMESTAMP(3),
    "lastCheckedAt" TIMESTAMP(3),
    "checkCount" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PaymentOrder_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "InstitutionCounter" (
    "institutionId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "value" INTEGER NOT NULL DEFAULT 0,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "InstitutionCounter_pkey" PRIMARY KEY ("institutionId","name")
);

-- CreateIndex
CREATE INDEX "InstitutionPaymentGateway_institutionId_isActive_idx" ON "InstitutionPaymentGateway"("institutionId", "isActive");

-- CreateIndex
CREATE UNIQUE INDEX "InstitutionPaymentGateway_institutionId_provider_key" ON "InstitutionPaymentGateway"("institutionId", "provider");

-- CreateIndex
CREATE UNIQUE INDEX "PaymentOrder_merchantOrderId_key" ON "PaymentOrder"("merchantOrderId");

-- CreateIndex
CREATE INDEX "PaymentOrder_institutionId_createdAt_idx" ON "PaymentOrder"("institutionId", "createdAt");

-- CreateIndex
CREATE INDEX "PaymentOrder_institutionId_status_idx" ON "PaymentOrder"("institutionId", "status");

-- CreateIndex
CREATE INDEX "PaymentOrder_status_createdAt_idx" ON "PaymentOrder"("status", "createdAt");

-- CreateIndex
CREATE INDEX "PaymentOrder_gatewayOrderId_idx" ON "PaymentOrder"("gatewayOrderId");

-- CreateIndex
CREATE INDEX "PaymentOrder_studentId_idx" ON "PaymentOrder"("studentId");

-- AddForeignKey
ALTER TABLE "InstitutionPaymentGateway" ADD CONSTRAINT "InstitutionPaymentGateway_institutionId_fkey" FOREIGN KEY ("institutionId") REFERENCES "Institution"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PaymentOrder" ADD CONSTRAINT "PaymentOrder_institutionId_fkey" FOREIGN KEY ("institutionId") REFERENCES "Institution"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

