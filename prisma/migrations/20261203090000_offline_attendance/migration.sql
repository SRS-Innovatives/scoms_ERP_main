-- AlterTable
ALTER TABLE "AttendanceSession" ADD COLUMN     "clientRef" TEXT,
ADD COLUMN     "offlineTakenAt" TIMESTAMP(3);

-- CreateIndex
CREATE UNIQUE INDEX "AttendanceSession_clientRef_key" ON "AttendanceSession"("clientRef");

