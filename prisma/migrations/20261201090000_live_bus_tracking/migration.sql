-- AlterTable
ALTER TABLE "InstitutionSettings" ADD COLUMN     "busNearStopM" INTEGER NOT NULL DEFAULT 2000,
ADD COLUMN     "busSpeedLimitKmh" INTEGER NOT NULL DEFAULT 60,
ADD COLUMN     "busTrackEverySec" INTEGER NOT NULL DEFAULT 5,
ADD COLUMN     "campusLat" DOUBLE PRECISION,
ADD COLUMN     "campusLng" DOUBLE PRECISION,
ADD COLUMN     "campusRadiusM" INTEGER NOT NULL DEFAULT 200;

-- AlterTable
ALTER TABLE "StudentTransportMapping" ADD COLUMN     "stopId" TEXT;

-- AlterTable
ALTER TABLE "Vehicle" ADD COLUMN     "driverStaffId" TEXT;

-- CreateTable
CREATE TABLE "RouteStop" (
    "id" TEXT NOT NULL,
    "institutionId" TEXT NOT NULL,
    "routeId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "lat" DOUBLE PRECISION NOT NULL,
    "lng" DOUBLE PRECISION NOT NULL,
    "seq" INTEGER NOT NULL,
    "morningTime" TEXT,
    "eveningTime" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RouteStop_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BusTrip" (
    "id" TEXT NOT NULL,
    "institutionId" TEXT NOT NULL,
    "vehicleId" TEXT NOT NULL,
    "routeId" TEXT,
    "driverStaffId" TEXT,
    "session" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'RUNNING',
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "endedAt" TIMESTAMP(3),
    "endReason" TEXT,
    "lastLat" DOUBLE PRECISION,
    "lastLng" DOUBLE PRECISION,
    "lastSpeedKmh" DOUBLE PRECISION,
    "lastAt" TIMESTAMP(3),
    "distanceM" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "leftCampus" BOOLEAN NOT NULL DEFAULT false,
    "alerted" JSONB,
    "speedAlertAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BusTrip_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BusLocation" (
    "id" TEXT NOT NULL,
    "tripId" TEXT NOT NULL,
    "lat" DOUBLE PRECISION NOT NULL,
    "lng" DOUBLE PRECISION NOT NULL,
    "speedKmh" DOUBLE PRECISION,
    "heading" DOUBLE PRECISION,
    "accuracyM" DOUBLE PRECISION,
    "recordedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BusLocation_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "RouteStop_routeId_seq_idx" ON "RouteStop"("routeId", "seq");

-- CreateIndex
CREATE INDEX "BusTrip_institutionId_status_idx" ON "BusTrip"("institutionId", "status");

-- CreateIndex
CREATE INDEX "BusTrip_vehicleId_startedAt_idx" ON "BusTrip"("vehicleId", "startedAt");

-- CreateIndex
CREATE INDEX "BusLocation_tripId_recordedAt_idx" ON "BusLocation"("tripId", "recordedAt");

-- AddForeignKey
ALTER TABLE "RouteStop" ADD CONSTRAINT "RouteStop_routeId_fkey" FOREIGN KEY ("routeId") REFERENCES "TransportRoute"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BusTrip" ADD CONSTRAINT "BusTrip_vehicleId_fkey" FOREIGN KEY ("vehicleId") REFERENCES "Vehicle"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BusLocation" ADD CONSTRAINT "BusLocation_tripId_fkey" FOREIGN KEY ("tripId") REFERENCES "BusTrip"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StudentTransportMapping" ADD CONSTRAINT "StudentTransportMapping_stopId_fkey" FOREIGN KEY ("stopId") REFERENCES "RouteStop"("id") ON DELETE SET NULL ON UPDATE CASCADE;

