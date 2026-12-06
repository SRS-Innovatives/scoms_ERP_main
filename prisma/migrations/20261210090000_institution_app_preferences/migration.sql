-- CreateTable
CREATE TABLE "InstitutionAppPreference" (
    "id" TEXT NOT NULL,
    "institutionId" TEXT NOT NULL,
    "app" TEXT NOT NULL,
    "role" TEXT NOT NULL,
    "hidden" JSONB,
    "shown" JSONB,
    "tabs" JSONB,
    "updatedById" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "InstitutionAppPreference_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "InstitutionAppPreference_institutionId_app_role_key" ON "InstitutionAppPreference"("institutionId", "app", "role");

-- AddForeignKey
ALTER TABLE "InstitutionAppPreference" ADD CONSTRAINT "InstitutionAppPreference_institutionId_fkey" FOREIGN KEY ("institutionId") REFERENCES "Institution"("id") ON DELETE CASCADE ON UPDATE CASCADE;

