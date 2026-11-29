-- AlterTable
ALTER TABLE "InstitutionSettings" ADD COLUMN     "earlyWarning" JSONB;

-- CreateTable
CREATE TABLE "StudentRisk" (
    "id" TEXT NOT NULL,
    "institutionId" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "level" TEXT NOT NULL DEFAULT 'OK',
    "score" INTEGER NOT NULL DEFAULT 0,
    "staffLevel" TEXT NOT NULL DEFAULT 'OK',
    "staffScore" INTEGER NOT NULL DEFAULT 0,
    "reasons" JSONB NOT NULL,
    "levelSince" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "followUpAt" TIMESTAMP(3),
    "history" JSONB,
    "computedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StudentRisk_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StudentRiskNote" (
    "id" TEXT NOT NULL,
    "institutionId" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "authorUserId" TEXT NOT NULL,
    "authorName" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "note" TEXT,
    "followUpAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StudentRiskNote_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "StudentRisk_studentId_key" ON "StudentRisk"("studentId");

-- CreateIndex
CREATE INDEX "StudentRisk_institutionId_level_idx" ON "StudentRisk"("institutionId", "level");

-- CreateIndex
CREATE INDEX "StudentRisk_institutionId_staffLevel_idx" ON "StudentRisk"("institutionId", "staffLevel");

-- CreateIndex
CREATE INDEX "StudentRiskNote_institutionId_studentId_idx" ON "StudentRiskNote"("institutionId", "studentId");

-- AddForeignKey
ALTER TABLE "StudentRisk" ADD CONSTRAINT "StudentRisk_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "Student"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StudentRiskNote" ADD CONSTRAINT "StudentRiskNote_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "Student"("id") ON DELETE CASCADE ON UPDATE CASCADE;

