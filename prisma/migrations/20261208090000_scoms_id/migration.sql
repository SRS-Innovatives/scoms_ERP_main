-- SCOMS ID: a 6-digit number, unique across every school, for students and staff (shared/identity/scomsId.js).
-- Existing students and staff are given theirs by the server at start-up (ensureScomsIds), not here:
-- the numbers are random, and the server checks each one is free.
ALTER TABLE "User" ADD COLUMN "scomsId" VARCHAR(6);
CREATE UNIQUE INDEX "User_scomsId_key" ON "User"("scomsId");
