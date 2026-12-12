-- Super Admin → Integrations → Video meeting server: free meet.jit.si or the platform's own Jitsi server
-- (token secret encrypted). Add-only: no row → meet.jit.si, as before. shared/meetings/videoProvider.js
-- CreateTable
CREATE TABLE "PlatformVideoSettings" (
    "id" TEXT NOT NULL DEFAULT 'singleton',
    "provider" TEXT NOT NULL DEFAULT 'JITSI_PUBLIC',
    "serverUrl" TEXT,
    "appId" TEXT,
    "appSecret" TEXT,
    "updatedBy" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PlatformVideoSettings_pkey" PRIMARY KEY ("id")
);

