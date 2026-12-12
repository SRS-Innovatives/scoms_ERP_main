-- Super Admin → SMS Administration → SMS Gateway: which gateway sends every SMS (Fast2SMS, textbee or off)
-- and its keys, encrypted (shared/sms/smsGateway.js). Add-only: no row → the server's SMS_API_KEY, as before.
CREATE TABLE IF NOT EXISTS "PlatformSmsSettings" (
    "id" TEXT NOT NULL DEFAULT 'singleton',
    "provider" TEXT NOT NULL DEFAULT 'FAST2SMS',
    "credentials" TEXT,
    "updatedBy" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PlatformSmsSettings_pkey" PRIMARY KEY ("id")
);
