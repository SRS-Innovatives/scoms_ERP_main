/**
 * Which institution every row belongs to — one list for the whole platform.
 *
 * CHILD_TABLES: tables that used to reach their institution only through a parent record. Each now has
 * its own `institutionId` column (indexed), filled from the parent:
 *   - existing rows: by migration 20261208090000_institution_id_everywhere (backfill);
 *   - every new row: by a database trigger (scoms_stamp_institution) — inside the same transaction, so
 *     nested creates, createMany and raw SQL are all covered and no create code has to remember it.
 *   `parent` is the table the value is copied from, `fk` the column pointing at it. A parent that is
 *   itself in this list (2-hop, e.g. Section → Semester → Course) is filled first.
 *
 * PLATFORM_TABLES: deliberately NOT per institution (platform catalogue / settings / wallets).
 *
 * test/tenantTables.test.js fails if a new table is added to the schema without one of the two.
 */
const CHILD_TABLES = [
  // academics
  { table: 'Semester', fk: 'courseId', parent: 'Course' },
  { table: 'Section', fk: 'semesterId', parent: 'Semester' },
  { table: 'SubjectClassMapping', fk: 'subjectId', parent: 'Subject' },
  { table: 'SubjectTeacherMapping', fk: 'staffId', parent: 'Staff' },
  { table: 'TimetableEntry', fk: 'timetableId', parent: 'Timetable' },
  { table: 'AssignmentSubmission', fk: 'assignmentId', parent: 'Assignment' },
  { table: 'ExamSchedule', fk: 'examId', parent: 'Exam' },
  { table: 'StudentMark', fk: 'studentId', parent: 'Student' },
  { table: 'AttendanceRecord', fk: 'sessionId', parent: 'AttendanceSession' },
  { table: 'CourseFeedback', fk: 'studentId', parent: 'Student' },
  // people
  { table: 'Parent', fk: 'userId', parent: 'User' },
  { table: 'ParentStudent', fk: 'studentId', parent: 'Student' },
  { table: 'StaffQualification', fk: 'staffId', parent: 'Staff' },
  { table: 'StaffExperience', fk: 'staffId', parent: 'Staff' },
  { table: 'StaffSalary', fk: 'staffId', parent: 'Staff' },
  { table: 'StaffAttendance', fk: 'staffId', parent: 'Staff' },
  { table: 'Message', fk: 'senderId', parent: 'User' },
  // sign-in (a platform user — Super Admin — has no institution: stays empty)
  { table: 'RefreshToken', fk: 'userId', parent: 'User' },
  { table: 'LoginChallenge', fk: 'userId', parent: 'User' },
  { table: 'PasswordResetOtp', fk: 'userId', parent: 'User' },
  // fees
  { table: 'FeeStructureInstallment', fk: 'feeStructureId', parent: 'FeeStructure' },
  { table: 'FeeStructureItem', fk: 'feeStructureId', parent: 'FeeStructure' },
  { table: 'StudentFeeAssignment', fk: 'feeStructureId', parent: 'FeeStructure' },
  { table: 'StudentFeeItem', fk: 'studentFeeAssignmentId', parent: 'StudentFeeAssignment' },
  { table: 'FeeInstallment', fk: 'studentFeeAssignmentId', parent: 'StudentFeeAssignment' },
  { table: 'PaymentAllocation', fk: 'feePaymentId', parent: 'FeePayment' },
  // campus
  { table: 'Floor', fk: 'buildingId', parent: 'Building' },
  { table: 'BookIssue', fk: 'bookId', parent: 'Book' },
  { table: 'VehicleTrip', fk: 'vehicleId', parent: 'Vehicle' },
  { table: 'BusLocation', fk: 'tripId', parent: 'BusTrip' },
  { table: 'StudentTransportMapping', fk: 'studentId', parent: 'Student' },
  { table: 'HostelBed', fk: 'hostelId', parent: 'Hostel' },
  { table: 'HostelAttendance', fk: 'hostelBedId', parent: 'HostelBed' },
  { table: 'HostelVisitorLog', fk: 'hostelId', parent: 'Hostel' },
  { table: 'AssetMaintenanceRecord', fk: 'assetId', parent: 'Asset' },
  { table: 'EquipmentIssue', fk: 'assetId', parent: 'Asset' },
  { table: 'StockTransaction', fk: 'stockItemId', parent: 'StockItem' },
  // student life & services
  { table: 'CertificateRequest', fk: 'studentId', parent: 'Student' },
  { table: 'EventRegistration', fk: 'eventId', parent: 'Event' },
  { table: 'ClubMember', fk: 'clubId', parent: 'Club' },
  { table: 'HousePointEntry', fk: 'houseId', parent: 'House' },
  { table: 'GalleryPhoto', fk: 'albumId', parent: 'GalleryAlbum' },
  { table: 'StudentResume', fk: 'studentId', parent: 'Student' },
  { table: 'JobApplication', fk: 'jobPostingId', parent: 'JobPosting' },
  { table: 'CandidateApplication', fk: 'jobOpeningId', parent: 'JobOpening' },
  { table: 'WorkflowStepLog', fk: 'workflowInstanceId', parent: 'WorkflowInstance' },
];

const PLATFORM_TABLES = [
  'Institution',
  'ModuleDefinition', 'ModuleVersion', 'ModuleDependency',
  'IntegrationProvider',
  'SubscriptionPlan', 'PlanAddOn',
  'RolePermissionOverride',
  'KnowledgeBaseArticle',
  'PlatformSetting', 'PlatformAiSettings', 'PlatformSmsSettings', 'PlatformVideoSettings',
  'PlatformSmsWallet', 'SmsPurchase', 'PlatformEmailWallet', 'EmailPurchase', 'PlatformWhatsappWallet', 'WhatsappPurchase',
  'Report', 'ReportFilter', 'ReportColumn',
  'CertificateTemplate', 'CertificateField',
];

module.exports = { CHILD_TABLES, PLATFORM_TABLES };
