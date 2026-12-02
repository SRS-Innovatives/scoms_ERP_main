-- CreateTable
CREATE TABLE "AutomationSchedule" (
    "id" TEXT NOT NULL,
    "institutionId" TEXT NOT NULL,
    "jobKey" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "mode" TEXT NOT NULL DEFAULT 'DAILY',
    "times" JSONB,
    "daysOfWeek" JSONB,
    "cron" TEXT,
    "timezone" TEXT NOT NULL DEFAULT 'Asia/Kolkata',
    "pausedByPlatform" BOOLEAN NOT NULL DEFAULT false,
    "nextRunAt" TIMESTAMP(3),
    "lastRunAt" TIMESTAMP(3),
    "lastStatus" TEXT,
    "updatedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AutomationSchedule_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AutomationRun" (
    "id" TEXT NOT NULL,
    "institutionId" TEXT NOT NULL,
    "jobKey" TEXT NOT NULL,
    "trigger" TEXT NOT NULL DEFAULT 'SCHEDULE',
    "scheduledFor" TIMESTAMP(3),
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finishedAt" TIMESTAMP(3),
    "status" TEXT NOT NULL DEFAULT 'RUNNING',
    "sentCount" INTEGER NOT NULL DEFAULT 0,
    "message" TEXT,

    CONSTRAINT "AutomationRun_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AttendanceAlertLog" (
    "id" TEXT NOT NULL,
    "institutionId" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "channel" TEXT NOT NULL DEFAULT 'SMS',
    "trigger" TEXT NOT NULL DEFAULT 'IMMEDIATE',
    "sentAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AttendanceAlertLog_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "AutomationSchedule_nextRunAt_idx" ON "AutomationSchedule"("nextRunAt");

-- CreateIndex
CREATE UNIQUE INDEX "AutomationSchedule_institutionId_jobKey_key" ON "AutomationSchedule"("institutionId", "jobKey");

-- CreateIndex
CREATE INDEX "AutomationRun_institutionId_jobKey_startedAt_idx" ON "AutomationRun"("institutionId", "jobKey", "startedAt");

-- CreateIndex
CREATE INDEX "AttendanceAlertLog_institutionId_date_idx" ON "AttendanceAlertLog"("institutionId", "date");

-- CreateIndex
CREATE UNIQUE INDEX "AttendanceAlertLog_studentId_date_key" ON "AttendanceAlertLog"("studentId", "date");

-- AddForeignKey
ALTER TABLE "AutomationSchedule" ADD CONSTRAINT "AutomationSchedule_institutionId_fkey" FOREIGN KEY ("institutionId") REFERENCES "Institution"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AutomationRun" ADD CONSTRAINT "AutomationRun_institutionId_fkey" FOREIGN KEY ("institutionId") REFERENCES "Institution"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AttendanceAlertLog" ADD CONSTRAINT "AttendanceAlertLog_institutionId_fkey" FOREIGN KEY ("institutionId") REFERENCES "Institution"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AttendanceAlertLog" ADD CONSTRAINT "AttendanceAlertLog_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "Student"("id") ON DELETE CASCADE ON UPDATE CASCADE;

