-- AlterTable
ALTER TABLE "AssetMaintenanceRecord" ADD COLUMN     "institutionId" TEXT;

-- AlterTable
ALTER TABLE "AssignmentSubmission" ADD COLUMN     "institutionId" TEXT;

-- AlterTable
ALTER TABLE "AttendanceRecord" ADD COLUMN     "institutionId" TEXT;

-- AlterTable
ALTER TABLE "BookIssue" ADD COLUMN     "institutionId" TEXT;

-- AlterTable
ALTER TABLE "BusLocation" ADD COLUMN     "institutionId" TEXT;

-- AlterTable
ALTER TABLE "CandidateApplication" ADD COLUMN     "institutionId" TEXT;

-- AlterTable
ALTER TABLE "CertificateRequest" ADD COLUMN     "institutionId" TEXT;

-- AlterTable
ALTER TABLE "ClubMember" ADD COLUMN     "institutionId" TEXT;

-- AlterTable
ALTER TABLE "CourseFeedback" ADD COLUMN     "institutionId" TEXT;

-- AlterTable
ALTER TABLE "EquipmentIssue" ADD COLUMN     "institutionId" TEXT;

-- AlterTable
ALTER TABLE "EventRegistration" ADD COLUMN     "institutionId" TEXT;

-- AlterTable
ALTER TABLE "ExamSchedule" ADD COLUMN     "institutionId" TEXT;

-- AlterTable
ALTER TABLE "FeeInstallment" ADD COLUMN     "institutionId" TEXT;

-- AlterTable
ALTER TABLE "FeeStructureInstallment" ADD COLUMN     "institutionId" TEXT;

-- AlterTable
ALTER TABLE "FeeStructureItem" ADD COLUMN     "institutionId" TEXT;

-- AlterTable
ALTER TABLE "Floor" ADD COLUMN     "institutionId" TEXT;

-- AlterTable
ALTER TABLE "GalleryPhoto" ADD COLUMN     "institutionId" TEXT;

-- AlterTable
ALTER TABLE "HostelAttendance" ADD COLUMN     "institutionId" TEXT;

-- AlterTable
ALTER TABLE "HostelBed" ADD COLUMN     "institutionId" TEXT;

-- AlterTable
ALTER TABLE "HostelVisitorLog" ADD COLUMN     "institutionId" TEXT;

-- AlterTable
ALTER TABLE "HousePointEntry" ADD COLUMN     "institutionId" TEXT;

-- AlterTable
ALTER TABLE "JobApplication" ADD COLUMN     "institutionId" TEXT;

-- AlterTable
ALTER TABLE "LoginChallenge" ADD COLUMN     "institutionId" TEXT;

-- AlterTable
ALTER TABLE "Message" ADD COLUMN     "institutionId" TEXT;

-- AlterTable
ALTER TABLE "Parent" ADD COLUMN     "institutionId" TEXT;

-- AlterTable
ALTER TABLE "ParentStudent" ADD COLUMN     "institutionId" TEXT;

-- AlterTable
ALTER TABLE "PasswordResetOtp" ADD COLUMN     "institutionId" TEXT;

-- AlterTable
ALTER TABLE "PaymentAllocation" ADD COLUMN     "institutionId" TEXT;

-- AlterTable
ALTER TABLE "RefreshToken" ADD COLUMN     "institutionId" TEXT;

-- AlterTable
ALTER TABLE "Section" ADD COLUMN     "institutionId" TEXT;

-- AlterTable
ALTER TABLE "Semester" ADD COLUMN     "institutionId" TEXT;

-- AlterTable
ALTER TABLE "StaffAttendance" ADD COLUMN     "institutionId" TEXT;

-- AlterTable
ALTER TABLE "StaffExperience" ADD COLUMN     "institutionId" TEXT;

-- AlterTable
ALTER TABLE "StaffQualification" ADD COLUMN     "institutionId" TEXT;

-- AlterTable
ALTER TABLE "StaffSalary" ADD COLUMN     "institutionId" TEXT;

-- AlterTable
ALTER TABLE "StockTransaction" ADD COLUMN     "institutionId" TEXT;

-- AlterTable
ALTER TABLE "StudentFeeAssignment" ADD COLUMN     "institutionId" TEXT;

-- AlterTable
ALTER TABLE "StudentFeeItem" ADD COLUMN     "institutionId" TEXT;

-- AlterTable
ALTER TABLE "StudentMark" ADD COLUMN     "institutionId" TEXT;

-- AlterTable
ALTER TABLE "StudentResume" ADD COLUMN     "institutionId" TEXT;

-- AlterTable
ALTER TABLE "StudentTransportMapping" ADD COLUMN     "institutionId" TEXT;

-- AlterTable
ALTER TABLE "SubjectClassMapping" ADD COLUMN     "institutionId" TEXT;

-- AlterTable
ALTER TABLE "SubjectTeacherMapping" ADD COLUMN     "institutionId" TEXT;

-- AlterTable
ALTER TABLE "TimetableEntry" ADD COLUMN     "institutionId" TEXT;

-- AlterTable
ALTER TABLE "VehicleTrip" ADD COLUMN     "institutionId" TEXT;

-- AlterTable
ALTER TABLE "WorkflowStepLog" ADD COLUMN     "institutionId" TEXT;

-- CreateIndex
CREATE INDEX "AssetMaintenanceRecord_institutionId_idx" ON "AssetMaintenanceRecord"("institutionId");

-- CreateIndex
CREATE INDEX "AssignmentSubmission_institutionId_idx" ON "AssignmentSubmission"("institutionId");

-- CreateIndex
CREATE INDEX "AttendanceRecord_institutionId_idx" ON "AttendanceRecord"("institutionId");

-- CreateIndex
CREATE INDEX "BookIssue_institutionId_idx" ON "BookIssue"("institutionId");

-- CreateIndex
CREATE INDEX "BusLocation_institutionId_idx" ON "BusLocation"("institutionId");

-- CreateIndex
CREATE INDEX "CandidateApplication_institutionId_idx" ON "CandidateApplication"("institutionId");

-- CreateIndex
CREATE INDEX "CertificateRequest_institutionId_idx" ON "CertificateRequest"("institutionId");

-- CreateIndex
CREATE INDEX "ClubMember_institutionId_idx" ON "ClubMember"("institutionId");

-- CreateIndex
CREATE INDEX "CourseFeedback_institutionId_idx" ON "CourseFeedback"("institutionId");

-- CreateIndex
CREATE INDEX "EquipmentIssue_institutionId_idx" ON "EquipmentIssue"("institutionId");

-- CreateIndex
CREATE INDEX "EventRegistration_institutionId_idx" ON "EventRegistration"("institutionId");

-- CreateIndex
CREATE INDEX "ExamSchedule_institutionId_idx" ON "ExamSchedule"("institutionId");

-- CreateIndex
CREATE INDEX "FeeInstallment_institutionId_idx" ON "FeeInstallment"("institutionId");

-- CreateIndex
CREATE INDEX "FeeStructureInstallment_institutionId_idx" ON "FeeStructureInstallment"("institutionId");

-- CreateIndex
CREATE INDEX "FeeStructureItem_institutionId_idx" ON "FeeStructureItem"("institutionId");

-- CreateIndex
CREATE INDEX "Floor_institutionId_idx" ON "Floor"("institutionId");

-- CreateIndex
CREATE INDEX "GalleryPhoto_institutionId_idx" ON "GalleryPhoto"("institutionId");

-- CreateIndex
CREATE INDEX "HostelAttendance_institutionId_idx" ON "HostelAttendance"("institutionId");

-- CreateIndex
CREATE INDEX "HostelBed_institutionId_idx" ON "HostelBed"("institutionId");

-- CreateIndex
CREATE INDEX "HostelVisitorLog_institutionId_idx" ON "HostelVisitorLog"("institutionId");

-- CreateIndex
CREATE INDEX "HousePointEntry_institutionId_idx" ON "HousePointEntry"("institutionId");

-- CreateIndex
CREATE INDEX "JobApplication_institutionId_idx" ON "JobApplication"("institutionId");

-- CreateIndex
CREATE INDEX "LoginChallenge_institutionId_idx" ON "LoginChallenge"("institutionId");

-- CreateIndex
CREATE INDEX "Message_institutionId_idx" ON "Message"("institutionId");

-- CreateIndex
CREATE INDEX "Parent_institutionId_idx" ON "Parent"("institutionId");

-- CreateIndex
CREATE INDEX "ParentStudent_institutionId_idx" ON "ParentStudent"("institutionId");

-- CreateIndex
CREATE INDEX "PasswordResetOtp_institutionId_idx" ON "PasswordResetOtp"("institutionId");

-- CreateIndex
CREATE INDEX "PaymentAllocation_institutionId_idx" ON "PaymentAllocation"("institutionId");

-- CreateIndex
CREATE INDEX "RefreshToken_institutionId_idx" ON "RefreshToken"("institutionId");

-- CreateIndex
CREATE INDEX "Section_institutionId_idx" ON "Section"("institutionId");

-- CreateIndex
CREATE INDEX "Semester_institutionId_idx" ON "Semester"("institutionId");

-- CreateIndex
CREATE INDEX "StaffAttendance_institutionId_idx" ON "StaffAttendance"("institutionId");

-- CreateIndex
CREATE INDEX "StaffExperience_institutionId_idx" ON "StaffExperience"("institutionId");

-- CreateIndex
CREATE INDEX "StaffQualification_institutionId_idx" ON "StaffQualification"("institutionId");

-- CreateIndex
CREATE INDEX "StaffSalary_institutionId_idx" ON "StaffSalary"("institutionId");

-- CreateIndex
CREATE INDEX "StockTransaction_institutionId_idx" ON "StockTransaction"("institutionId");

-- CreateIndex
CREATE INDEX "StudentFeeAssignment_institutionId_idx" ON "StudentFeeAssignment"("institutionId");

-- CreateIndex
CREATE INDEX "StudentFeeItem_institutionId_idx" ON "StudentFeeItem"("institutionId");

-- CreateIndex
CREATE INDEX "StudentMark_institutionId_idx" ON "StudentMark"("institutionId");

-- CreateIndex
CREATE INDEX "StudentResume_institutionId_idx" ON "StudentResume"("institutionId");

-- CreateIndex
CREATE INDEX "StudentTransportMapping_institutionId_idx" ON "StudentTransportMapping"("institutionId");

-- CreateIndex
CREATE INDEX "SubjectClassMapping_institutionId_idx" ON "SubjectClassMapping"("institutionId");

-- CreateIndex
CREATE INDEX "SubjectTeacherMapping_institutionId_idx" ON "SubjectTeacherMapping"("institutionId");

-- CreateIndex
CREATE INDEX "TimetableEntry_institutionId_idx" ON "TimetableEntry"("institutionId");

-- CreateIndex
CREATE INDEX "VehicleTrip_institutionId_idx" ON "VehicleTrip"("institutionId");

-- CreateIndex
CREATE INDEX "WorkflowStepLog_institutionId_idx" ON "WorkflowStepLog"("institutionId");

-- ---------------------------------------------------------------------------------------------
-- Existing rows: copy the institution from the parent record (parents that are themselves new in this
-- list come first, e.g. Semester before Section). Rows whose parent has no institution stay empty
-- (a platform user's sign-in rows).
-- ---------------------------------------------------------------------------------------------
UPDATE "Semester" AS c SET "institutionId" = p."institutionId" FROM "Course" AS p WHERE c."courseId" = p."id" AND c."institutionId" IS NULL;
UPDATE "Section" AS c SET "institutionId" = p."institutionId" FROM "Semester" AS p WHERE c."semesterId" = p."id" AND c."institutionId" IS NULL;
UPDATE "SubjectClassMapping" AS c SET "institutionId" = p."institutionId" FROM "Subject" AS p WHERE c."subjectId" = p."id" AND c."institutionId" IS NULL;
UPDATE "SubjectTeacherMapping" AS c SET "institutionId" = p."institutionId" FROM "Staff" AS p WHERE c."staffId" = p."id" AND c."institutionId" IS NULL;
UPDATE "TimetableEntry" AS c SET "institutionId" = p."institutionId" FROM "Timetable" AS p WHERE c."timetableId" = p."id" AND c."institutionId" IS NULL;
UPDATE "AssignmentSubmission" AS c SET "institutionId" = p."institutionId" FROM "Assignment" AS p WHERE c."assignmentId" = p."id" AND c."institutionId" IS NULL;
UPDATE "ExamSchedule" AS c SET "institutionId" = p."institutionId" FROM "Exam" AS p WHERE c."examId" = p."id" AND c."institutionId" IS NULL;
UPDATE "StudentMark" AS c SET "institutionId" = p."institutionId" FROM "Student" AS p WHERE c."studentId" = p."id" AND c."institutionId" IS NULL;
UPDATE "AttendanceRecord" AS c SET "institutionId" = p."institutionId" FROM "AttendanceSession" AS p WHERE c."sessionId" = p."id" AND c."institutionId" IS NULL;
UPDATE "CourseFeedback" AS c SET "institutionId" = p."institutionId" FROM "Student" AS p WHERE c."studentId" = p."id" AND c."institutionId" IS NULL;
UPDATE "Parent" AS c SET "institutionId" = p."institutionId" FROM "User" AS p WHERE c."userId" = p."id" AND c."institutionId" IS NULL;
UPDATE "ParentStudent" AS c SET "institutionId" = p."institutionId" FROM "Student" AS p WHERE c."studentId" = p."id" AND c."institutionId" IS NULL;
UPDATE "StaffQualification" AS c SET "institutionId" = p."institutionId" FROM "Staff" AS p WHERE c."staffId" = p."id" AND c."institutionId" IS NULL;
UPDATE "StaffExperience" AS c SET "institutionId" = p."institutionId" FROM "Staff" AS p WHERE c."staffId" = p."id" AND c."institutionId" IS NULL;
UPDATE "StaffSalary" AS c SET "institutionId" = p."institutionId" FROM "Staff" AS p WHERE c."staffId" = p."id" AND c."institutionId" IS NULL;
UPDATE "StaffAttendance" AS c SET "institutionId" = p."institutionId" FROM "Staff" AS p WHERE c."staffId" = p."id" AND c."institutionId" IS NULL;
UPDATE "Message" AS c SET "institutionId" = p."institutionId" FROM "User" AS p WHERE c."senderId" = p."id" AND c."institutionId" IS NULL;
UPDATE "RefreshToken" AS c SET "institutionId" = p."institutionId" FROM "User" AS p WHERE c."userId" = p."id" AND c."institutionId" IS NULL;
UPDATE "LoginChallenge" AS c SET "institutionId" = p."institutionId" FROM "User" AS p WHERE c."userId" = p."id" AND c."institutionId" IS NULL;
UPDATE "PasswordResetOtp" AS c SET "institutionId" = p."institutionId" FROM "User" AS p WHERE c."userId" = p."id" AND c."institutionId" IS NULL;
UPDATE "FeeStructureInstallment" AS c SET "institutionId" = p."institutionId" FROM "FeeStructure" AS p WHERE c."feeStructureId" = p."id" AND c."institutionId" IS NULL;
UPDATE "FeeStructureItem" AS c SET "institutionId" = p."institutionId" FROM "FeeStructure" AS p WHERE c."feeStructureId" = p."id" AND c."institutionId" IS NULL;
UPDATE "StudentFeeAssignment" AS c SET "institutionId" = p."institutionId" FROM "FeeStructure" AS p WHERE c."feeStructureId" = p."id" AND c."institutionId" IS NULL;
UPDATE "StudentFeeItem" AS c SET "institutionId" = p."institutionId" FROM "StudentFeeAssignment" AS p WHERE c."studentFeeAssignmentId" = p."id" AND c."institutionId" IS NULL;
UPDATE "FeeInstallment" AS c SET "institutionId" = p."institutionId" FROM "StudentFeeAssignment" AS p WHERE c."studentFeeAssignmentId" = p."id" AND c."institutionId" IS NULL;
UPDATE "PaymentAllocation" AS c SET "institutionId" = p."institutionId" FROM "FeePayment" AS p WHERE c."feePaymentId" = p."id" AND c."institutionId" IS NULL;
UPDATE "Floor" AS c SET "institutionId" = p."institutionId" FROM "Building" AS p WHERE c."buildingId" = p."id" AND c."institutionId" IS NULL;
UPDATE "BookIssue" AS c SET "institutionId" = p."institutionId" FROM "Book" AS p WHERE c."bookId" = p."id" AND c."institutionId" IS NULL;
UPDATE "VehicleTrip" AS c SET "institutionId" = p."institutionId" FROM "Vehicle" AS p WHERE c."vehicleId" = p."id" AND c."institutionId" IS NULL;
UPDATE "BusLocation" AS c SET "institutionId" = p."institutionId" FROM "BusTrip" AS p WHERE c."tripId" = p."id" AND c."institutionId" IS NULL;
UPDATE "StudentTransportMapping" AS c SET "institutionId" = p."institutionId" FROM "Student" AS p WHERE c."studentId" = p."id" AND c."institutionId" IS NULL;
UPDATE "HostelBed" AS c SET "institutionId" = p."institutionId" FROM "Hostel" AS p WHERE c."hostelId" = p."id" AND c."institutionId" IS NULL;
UPDATE "HostelAttendance" AS c SET "institutionId" = p."institutionId" FROM "HostelBed" AS p WHERE c."hostelBedId" = p."id" AND c."institutionId" IS NULL;
UPDATE "HostelVisitorLog" AS c SET "institutionId" = p."institutionId" FROM "Hostel" AS p WHERE c."hostelId" = p."id" AND c."institutionId" IS NULL;
UPDATE "AssetMaintenanceRecord" AS c SET "institutionId" = p."institutionId" FROM "Asset" AS p WHERE c."assetId" = p."id" AND c."institutionId" IS NULL;
UPDATE "EquipmentIssue" AS c SET "institutionId" = p."institutionId" FROM "Asset" AS p WHERE c."assetId" = p."id" AND c."institutionId" IS NULL;
UPDATE "StockTransaction" AS c SET "institutionId" = p."institutionId" FROM "StockItem" AS p WHERE c."stockItemId" = p."id" AND c."institutionId" IS NULL;
UPDATE "CertificateRequest" AS c SET "institutionId" = p."institutionId" FROM "Student" AS p WHERE c."studentId" = p."id" AND c."institutionId" IS NULL;
UPDATE "EventRegistration" AS c SET "institutionId" = p."institutionId" FROM "Event" AS p WHERE c."eventId" = p."id" AND c."institutionId" IS NULL;
UPDATE "ClubMember" AS c SET "institutionId" = p."institutionId" FROM "Club" AS p WHERE c."clubId" = p."id" AND c."institutionId" IS NULL;
UPDATE "HousePointEntry" AS c SET "institutionId" = p."institutionId" FROM "House" AS p WHERE c."houseId" = p."id" AND c."institutionId" IS NULL;
UPDATE "GalleryPhoto" AS c SET "institutionId" = p."institutionId" FROM "GalleryAlbum" AS p WHERE c."albumId" = p."id" AND c."institutionId" IS NULL;
UPDATE "StudentResume" AS c SET "institutionId" = p."institutionId" FROM "Student" AS p WHERE c."studentId" = p."id" AND c."institutionId" IS NULL;
UPDATE "JobApplication" AS c SET "institutionId" = p."institutionId" FROM "JobPosting" AS p WHERE c."jobPostingId" = p."id" AND c."institutionId" IS NULL;
UPDATE "CandidateApplication" AS c SET "institutionId" = p."institutionId" FROM "JobOpening" AS p WHERE c."jobOpeningId" = p."id" AND c."institutionId" IS NULL;
UPDATE "WorkflowStepLog" AS c SET "institutionId" = p."institutionId" FROM "WorkflowInstance" AS p WHERE c."workflowInstanceId" = p."id" AND c."institutionId" IS NULL;

-- ---------------------------------------------------------------------------------------------
-- New rows: filled automatically from the parent, inside the same transaction (so a parent created a
-- moment earlier in it is seen). Also when the row is moved to another parent. A value the app sets
-- itself is kept. shared/tenancy/tenantTables.js lists the tables.
-- ---------------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION scoms_stamp_institution() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  parent_id text := to_jsonb(NEW) ->> TG_ARGV[1];
BEGIN
  IF NEW."institutionId" IS NULL
     OR (TG_OP = 'UPDATE' AND parent_id IS DISTINCT FROM (to_jsonb(OLD) ->> TG_ARGV[1])) THEN
    IF parent_id IS NOT NULL THEN
      EXECUTE format('SELECT "institutionId" FROM %I WHERE "id" = $1', TG_ARGV[0]) INTO NEW."institutionId" USING parent_id;
    END IF;
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER scoms_stamp_institution BEFORE INSERT OR UPDATE OF "courseId", "institutionId" ON "Semester" FOR EACH ROW EXECUTE FUNCTION scoms_stamp_institution('Course', 'courseId');
CREATE TRIGGER scoms_stamp_institution BEFORE INSERT OR UPDATE OF "semesterId", "institutionId" ON "Section" FOR EACH ROW EXECUTE FUNCTION scoms_stamp_institution('Semester', 'semesterId');
CREATE TRIGGER scoms_stamp_institution BEFORE INSERT OR UPDATE OF "subjectId", "institutionId" ON "SubjectClassMapping" FOR EACH ROW EXECUTE FUNCTION scoms_stamp_institution('Subject', 'subjectId');
CREATE TRIGGER scoms_stamp_institution BEFORE INSERT OR UPDATE OF "staffId", "institutionId" ON "SubjectTeacherMapping" FOR EACH ROW EXECUTE FUNCTION scoms_stamp_institution('Staff', 'staffId');
CREATE TRIGGER scoms_stamp_institution BEFORE INSERT OR UPDATE OF "timetableId", "institutionId" ON "TimetableEntry" FOR EACH ROW EXECUTE FUNCTION scoms_stamp_institution('Timetable', 'timetableId');
CREATE TRIGGER scoms_stamp_institution BEFORE INSERT OR UPDATE OF "assignmentId", "institutionId" ON "AssignmentSubmission" FOR EACH ROW EXECUTE FUNCTION scoms_stamp_institution('Assignment', 'assignmentId');
CREATE TRIGGER scoms_stamp_institution BEFORE INSERT OR UPDATE OF "examId", "institutionId" ON "ExamSchedule" FOR EACH ROW EXECUTE FUNCTION scoms_stamp_institution('Exam', 'examId');
CREATE TRIGGER scoms_stamp_institution BEFORE INSERT OR UPDATE OF "studentId", "institutionId" ON "StudentMark" FOR EACH ROW EXECUTE FUNCTION scoms_stamp_institution('Student', 'studentId');
CREATE TRIGGER scoms_stamp_institution BEFORE INSERT OR UPDATE OF "sessionId", "institutionId" ON "AttendanceRecord" FOR EACH ROW EXECUTE FUNCTION scoms_stamp_institution('AttendanceSession', 'sessionId');
CREATE TRIGGER scoms_stamp_institution BEFORE INSERT OR UPDATE OF "studentId", "institutionId" ON "CourseFeedback" FOR EACH ROW EXECUTE FUNCTION scoms_stamp_institution('Student', 'studentId');
CREATE TRIGGER scoms_stamp_institution BEFORE INSERT OR UPDATE OF "userId", "institutionId" ON "Parent" FOR EACH ROW EXECUTE FUNCTION scoms_stamp_institution('User', 'userId');
CREATE TRIGGER scoms_stamp_institution BEFORE INSERT OR UPDATE OF "studentId", "institutionId" ON "ParentStudent" FOR EACH ROW EXECUTE FUNCTION scoms_stamp_institution('Student', 'studentId');
CREATE TRIGGER scoms_stamp_institution BEFORE INSERT OR UPDATE OF "staffId", "institutionId" ON "StaffQualification" FOR EACH ROW EXECUTE FUNCTION scoms_stamp_institution('Staff', 'staffId');
CREATE TRIGGER scoms_stamp_institution BEFORE INSERT OR UPDATE OF "staffId", "institutionId" ON "StaffExperience" FOR EACH ROW EXECUTE FUNCTION scoms_stamp_institution('Staff', 'staffId');
CREATE TRIGGER scoms_stamp_institution BEFORE INSERT OR UPDATE OF "staffId", "institutionId" ON "StaffSalary" FOR EACH ROW EXECUTE FUNCTION scoms_stamp_institution('Staff', 'staffId');
CREATE TRIGGER scoms_stamp_institution BEFORE INSERT OR UPDATE OF "staffId", "institutionId" ON "StaffAttendance" FOR EACH ROW EXECUTE FUNCTION scoms_stamp_institution('Staff', 'staffId');
CREATE TRIGGER scoms_stamp_institution BEFORE INSERT OR UPDATE OF "senderId", "institutionId" ON "Message" FOR EACH ROW EXECUTE FUNCTION scoms_stamp_institution('User', 'senderId');
CREATE TRIGGER scoms_stamp_institution BEFORE INSERT OR UPDATE OF "userId", "institutionId" ON "RefreshToken" FOR EACH ROW EXECUTE FUNCTION scoms_stamp_institution('User', 'userId');
CREATE TRIGGER scoms_stamp_institution BEFORE INSERT OR UPDATE OF "userId", "institutionId" ON "LoginChallenge" FOR EACH ROW EXECUTE FUNCTION scoms_stamp_institution('User', 'userId');
CREATE TRIGGER scoms_stamp_institution BEFORE INSERT OR UPDATE OF "userId", "institutionId" ON "PasswordResetOtp" FOR EACH ROW EXECUTE FUNCTION scoms_stamp_institution('User', 'userId');
CREATE TRIGGER scoms_stamp_institution BEFORE INSERT OR UPDATE OF "feeStructureId", "institutionId" ON "FeeStructureInstallment" FOR EACH ROW EXECUTE FUNCTION scoms_stamp_institution('FeeStructure', 'feeStructureId');
CREATE TRIGGER scoms_stamp_institution BEFORE INSERT OR UPDATE OF "feeStructureId", "institutionId" ON "FeeStructureItem" FOR EACH ROW EXECUTE FUNCTION scoms_stamp_institution('FeeStructure', 'feeStructureId');
CREATE TRIGGER scoms_stamp_institution BEFORE INSERT OR UPDATE OF "feeStructureId", "institutionId" ON "StudentFeeAssignment" FOR EACH ROW EXECUTE FUNCTION scoms_stamp_institution('FeeStructure', 'feeStructureId');
CREATE TRIGGER scoms_stamp_institution BEFORE INSERT OR UPDATE OF "studentFeeAssignmentId", "institutionId" ON "StudentFeeItem" FOR EACH ROW EXECUTE FUNCTION scoms_stamp_institution('StudentFeeAssignment', 'studentFeeAssignmentId');
CREATE TRIGGER scoms_stamp_institution BEFORE INSERT OR UPDATE OF "studentFeeAssignmentId", "institutionId" ON "FeeInstallment" FOR EACH ROW EXECUTE FUNCTION scoms_stamp_institution('StudentFeeAssignment', 'studentFeeAssignmentId');
CREATE TRIGGER scoms_stamp_institution BEFORE INSERT OR UPDATE OF "feePaymentId", "institutionId" ON "PaymentAllocation" FOR EACH ROW EXECUTE FUNCTION scoms_stamp_institution('FeePayment', 'feePaymentId');
CREATE TRIGGER scoms_stamp_institution BEFORE INSERT OR UPDATE OF "buildingId", "institutionId" ON "Floor" FOR EACH ROW EXECUTE FUNCTION scoms_stamp_institution('Building', 'buildingId');
CREATE TRIGGER scoms_stamp_institution BEFORE INSERT OR UPDATE OF "bookId", "institutionId" ON "BookIssue" FOR EACH ROW EXECUTE FUNCTION scoms_stamp_institution('Book', 'bookId');
CREATE TRIGGER scoms_stamp_institution BEFORE INSERT OR UPDATE OF "vehicleId", "institutionId" ON "VehicleTrip" FOR EACH ROW EXECUTE FUNCTION scoms_stamp_institution('Vehicle', 'vehicleId');
CREATE TRIGGER scoms_stamp_institution BEFORE INSERT OR UPDATE OF "tripId", "institutionId" ON "BusLocation" FOR EACH ROW EXECUTE FUNCTION scoms_stamp_institution('BusTrip', 'tripId');
CREATE TRIGGER scoms_stamp_institution BEFORE INSERT OR UPDATE OF "studentId", "institutionId" ON "StudentTransportMapping" FOR EACH ROW EXECUTE FUNCTION scoms_stamp_institution('Student', 'studentId');
CREATE TRIGGER scoms_stamp_institution BEFORE INSERT OR UPDATE OF "hostelId", "institutionId" ON "HostelBed" FOR EACH ROW EXECUTE FUNCTION scoms_stamp_institution('Hostel', 'hostelId');
CREATE TRIGGER scoms_stamp_institution BEFORE INSERT OR UPDATE OF "hostelBedId", "institutionId" ON "HostelAttendance" FOR EACH ROW EXECUTE FUNCTION scoms_stamp_institution('HostelBed', 'hostelBedId');
CREATE TRIGGER scoms_stamp_institution BEFORE INSERT OR UPDATE OF "hostelId", "institutionId" ON "HostelVisitorLog" FOR EACH ROW EXECUTE FUNCTION scoms_stamp_institution('Hostel', 'hostelId');
CREATE TRIGGER scoms_stamp_institution BEFORE INSERT OR UPDATE OF "assetId", "institutionId" ON "AssetMaintenanceRecord" FOR EACH ROW EXECUTE FUNCTION scoms_stamp_institution('Asset', 'assetId');
CREATE TRIGGER scoms_stamp_institution BEFORE INSERT OR UPDATE OF "assetId", "institutionId" ON "EquipmentIssue" FOR EACH ROW EXECUTE FUNCTION scoms_stamp_institution('Asset', 'assetId');
CREATE TRIGGER scoms_stamp_institution BEFORE INSERT OR UPDATE OF "stockItemId", "institutionId" ON "StockTransaction" FOR EACH ROW EXECUTE FUNCTION scoms_stamp_institution('StockItem', 'stockItemId');
CREATE TRIGGER scoms_stamp_institution BEFORE INSERT OR UPDATE OF "studentId", "institutionId" ON "CertificateRequest" FOR EACH ROW EXECUTE FUNCTION scoms_stamp_institution('Student', 'studentId');
CREATE TRIGGER scoms_stamp_institution BEFORE INSERT OR UPDATE OF "eventId", "institutionId" ON "EventRegistration" FOR EACH ROW EXECUTE FUNCTION scoms_stamp_institution('Event', 'eventId');
CREATE TRIGGER scoms_stamp_institution BEFORE INSERT OR UPDATE OF "clubId", "institutionId" ON "ClubMember" FOR EACH ROW EXECUTE FUNCTION scoms_stamp_institution('Club', 'clubId');
CREATE TRIGGER scoms_stamp_institution BEFORE INSERT OR UPDATE OF "houseId", "institutionId" ON "HousePointEntry" FOR EACH ROW EXECUTE FUNCTION scoms_stamp_institution('House', 'houseId');
CREATE TRIGGER scoms_stamp_institution BEFORE INSERT OR UPDATE OF "albumId", "institutionId" ON "GalleryPhoto" FOR EACH ROW EXECUTE FUNCTION scoms_stamp_institution('GalleryAlbum', 'albumId');
CREATE TRIGGER scoms_stamp_institution BEFORE INSERT OR UPDATE OF "studentId", "institutionId" ON "StudentResume" FOR EACH ROW EXECUTE FUNCTION scoms_stamp_institution('Student', 'studentId');
CREATE TRIGGER scoms_stamp_institution BEFORE INSERT OR UPDATE OF "jobPostingId", "institutionId" ON "JobApplication" FOR EACH ROW EXECUTE FUNCTION scoms_stamp_institution('JobPosting', 'jobPostingId');
CREATE TRIGGER scoms_stamp_institution BEFORE INSERT OR UPDATE OF "jobOpeningId", "institutionId" ON "CandidateApplication" FOR EACH ROW EXECUTE FUNCTION scoms_stamp_institution('JobOpening', 'jobOpeningId');
CREATE TRIGGER scoms_stamp_institution BEFORE INSERT OR UPDATE OF "workflowInstanceId", "institutionId" ON "WorkflowStepLog" FOR EACH ROW EXECUTE FUNCTION scoms_stamp_institution('WorkflowInstance', 'workflowInstanceId');
