-- AlterTable
ALTER TABLE "InstitutionSettings" ADD COLUMN     "smsLanguage" TEXT NOT NULL DEFAULT 'EN';

-- AlterTable
ALTER TABLE "Student" ADD COLUMN     "smsLanguage" TEXT;

