/**
 * Institute Admin Student Management Controller
 */

const ExcelJS = require('exceljs');
const { Readable } = require('stream');
const {
  prisma,
  sendSuccess,
  sendPaginated,
  hashPassword,
  generateAdmissionNumber,
  generateUserCode,
  ROLES,
  sendEmailNotification,
  sendSMSNotification,
  NotFoundError,
  ValidationError,
  pushNotificationToMany,
  emitEvent,
  EVENT_TYPES,
} = require('../../../shared');
const { autoSyncStudentFees } = require('../../../shared/fees/feeSync');
const { generateTempPassword, sendLoginDetails } = require('../../../shared/auth/tempPassword');
const { getFeePolicy } = require('../../../shared/fees/feePolicy');
const { decidePromotion } = require('../../../shared/fees/promotionDues');
const { applyCarryForward } = require('../../../shared/fees/carryForward');
const { AppError } = require('../../../shared/errors/customErrors');
const studentImportUndo = require('../services/studentImportUndo');

const getStudents = async (req, res, next) => {
  try {
    const { search = '', departmentId, courseId, sectionId } = req.query;
    // Whole numbers only: "?page=abc" / "?limit=0" used to reach Prisma as NaN and fail.
    // 1000 = the largest page any screen asks for (Admission Report).
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(1000, Math.max(1, parseInt(req.query.limit, 10) || 10));
    const skip = (page - 1) * limit;

    const where = {
      institutionId: req.institutionId,
      ...(departmentId && { departmentId }),
      ...(courseId && { courseId }),
      ...(sectionId && { sectionId }),
      ...(search && {
        OR: [
          { firstName: { contains: search, mode: 'insensitive' } },
          { lastName: { contains: search, mode: 'insensitive' } },
          { admissionNumber: { contains: search, mode: 'insensitive' } },
          { user: { scomsId: String(search).trim() } }, // the 6-digit SCOMS ID
          { rollNumber: { contains: search, mode: 'insensitive' } },
        ],
      }),
    };

    const [students, total] = await Promise.all([
      prisma.student.findMany({
        where,
        skip: Number(skip),
        take: Number(limit),
        include: {
          course: { select: { name: true, code: true } },
          department: { select: { name: true } },
          section: { select: { name: true, semester: { select: { name: true } } } },
          user: { select: { avatar: true, scomsId: true } },
          feeAssignments: { select: { status: true, scholarshipName: true } },
        },
        orderBy: { createdAt: 'desc' },
      }),
      prisma.student.count({ where }),
    ]);

    // Real, computed — never fabricated: overall fee status across all of a student's fee
    // assignments, and their scholarship name if any assignment carries one.
    const withComputed = students.map((s) => {
      const feeStatus = s.feeAssignments.length === 0
        ? 'No Fees Assigned'
        : s.feeAssignments.some((a) => a.status === 'PENDING' || a.status === 'PARTIAL')
          ? 'Pending'
          : 'Paid';
      const scholarship = s.feeAssignments.find((a) => a.scholarshipName)?.scholarshipName || 'None';
      return { ...s, feeStatus, scholarship, feeAssignments: undefined };
    });

    return sendPaginated(res, withComputed, page, limit, total, 'Students retrieved successfully');
  } catch (err) {
    next(err);
  }
};

/**
 * Core admission logic shared by single admission and bulk (Excel) admission.
 * Runs entirely inside the caller's transaction — creates User + Student (+ Parent if
 * details given) + Audit Log. Throws on any validation/uniqueness failure so the
 * caller's transaction rolls back cleanly for that one student.
 */
const admitStudentWithinTx = async (tx, institutionId, actingUserId, data) => {
  const {
    firstName, lastName, dob, gender, bloodGroup, email, phone,
    address, city, state, pincode,
    fatherName, motherName, guardianName, parentPhone, parentEmail,
    sectionId, rollNumber, registerNumber, password,
    // Identity & personal
    religion, nationality, motherTongue, aadhaarNumber, category, subCaste, alternatePhone,
    // Contact
    district, permanentAddress, landmark,
    // Prior academic record
    previousSchoolName, previousSchoolBoard, lastQualificationExam, qualifyingScore,
    admissionQuota, scholarshipType, emisId,
    // Health & emergency
    medicalConditions, allergies, emergencyContactName, emergencyContactPhone,
    // Bank (scholarship/refund disbursal)
    bankAccountNumber, bankIfscCode, bankName,
    // Service intent
    transportRequired, hostelRequired,
    // Parent/guardian — extended
    fatherOccupation, motherOccupation, fatherEmail, motherEmail, guardianRelation, annualIncome, parentAddress,
    // Photo — same base64 data-URI convention used by every profile-photo upload elsewhere
    photo,
    // Institution-specific extra fields (SuperAdmin-approved only — see AdmissionCustomField)
    customFields,
  } = data;

  if (!firstName || !lastName) throw new ValidationError('firstName and lastName are required');
  if (!email) throw new ValidationError('email is required');
  if (!dob || isNaN(new Date(dob).getTime())) throw new ValidationError('A valid dob is required');
  if (photo && !/^data:image\/(png|jpeg|jpg);base64,/.test(photo)) {
    throw new ValidationError('Student photo must be a PNG or JPEG image');
  }

  // 1. Validate Academic setup belongs to Tenant. Blank course/semester/department/batch
  //    are filled from the chosen section; values the caller sent are kept as-is.
  //    The form sends an unpicked dropdown as '' — that means "not chosen", never an id.
  const blankToNull = (v) => (v === '' || v === undefined ? null : v);
  let { departmentId, courseId, semesterId, batchId } = data;
  departmentId = blankToNull(departmentId);
  courseId = blankToNull(courseId);
  semesterId = blankToNull(semesterId);
  batchId = blankToNull(batchId);
  const sectionChoice = blankToNull(sectionId);
  if (sectionChoice) {
    const section = await tx.section.findFirst({
      where: { id: sectionChoice, semester: { course: { institutionId } } },
      select: { semester: { select: { id: true, batchId: true, course: { select: { id: true, departmentId: true } } } } },
    });
    if (!section) throw new NotFoundError('Invalid section or access denied');
    semesterId = semesterId || section.semester.id;
    courseId = courseId || section.semester.course.id;
    departmentId = departmentId || section.semester.course.departmentId;
    batchId = batchId || section.semester.batchId || undefined;
  }
  if (batchId) {
    const batch = await tx.batch.findFirst({ where: { id: batchId, institutionId }, select: { id: true } });
    if (!batch) throw new NotFoundError('Invalid batch or access denied');
  }
  // Ids that did NOT come from the chosen section must still be this institution's own
  if (departmentId && !(await tx.department.findFirst({ where: { id: departmentId, institutionId }, select: { id: true } }))) {
    throw new NotFoundError('Invalid department or access denied');
  }
  if (courseId && !(await tx.course.findFirst({ where: { id: courseId, institutionId }, select: { id: true } }))) {
    throw new NotFoundError('Invalid course or access denied');
  }
  if (semesterId && !(await tx.semester.findFirst({ where: { id: semesterId, course: { institutionId } }, select: { id: true } }))) {
    throw new NotFoundError('Invalid semester or access denied');
  }

  // 2. Generate admission number (sequential, tenant-scoped, embeds this institution's own
  //    code so the ID is traceable to it on sight — e.g. "DPIS/STU/2026/000001")
  const [count, institution] = await Promise.all([
    tx.student.count({ where: { institutionId } }),
    tx.institution.findUnique({ where: { id: institutionId }, select: { code: true } }),
  ]);
  // count + 1 normally; but never a number still in use — after students were removed from the
  // middle of the sequence (undoing an import) count + 1 can already belong to someone
  const admissionPrefix = generateAdmissionNumber(institution?.code, 1).slice(0, -6);
  const latestAdmission = await tx.student.findFirst({
    where: { institutionId, admissionNumber: { startsWith: admissionPrefix } },
    orderBy: { admissionNumber: 'desc' },
    select: { admissionNumber: true },
  });
  const highestAdmission = latestAdmission ? parseInt(latestAdmission.admissionNumber.slice(admissionPrefix.length), 10) || 0 : 0;
  const admissionNumber = generateAdmissionNumber(institution?.code, Math.max(count + 1, highestAdmission + 1));

  // 3. Create User Login
  // never a well-known default: the admin's typed password or a random temporary one, changed at first login
  const studentPassword = password || generateTempPassword();
  const hashedPassword = await hashPassword(studentPassword);
  const user = await tx.user.create({
    data: {
      institutionId,
      email,
      mobile: phone,
      admissionNumber,
      userCode: admissionNumber, // the student's professional platform ID is their admission number — never two IDs for one person
      password: hashedPassword,
      role: ROLES.STUDENT,
      status: 'ACTIVE',
      avatar: photo || null,
      mustChangePassword: true,
    },
  });

  // 4. Create Student
  const student = await tx.student.create({
    data: {
      userId: user.id,
      institutionId,
      admissionNumber,
      registerNumber,
      rollNumber,
      firstName,
      lastName,
      dob: new Date(dob),
      gender: gender || 'OTHER',
      bloodGroup,
      email,
      phone,
      address,
      city,
      state,
      pincode,
      departmentId,
      courseId,
      semesterId,
      sectionId: sectionChoice,
      batchId,
      // Identity & personal
      religion,
      nationality,
      motherTongue,
      aadhaarNumber,
      category,
      subCaste,
      alternatePhone,
      // Contact
      district,
      permanentAddress,
      landmark,
      // Prior academic record
      previousSchoolName,
      previousSchoolBoard,
      lastQualificationExam,
      qualifyingScore,
      admissionQuota,
      scholarshipType,
      emisId,
      // Health & emergency
      medicalConditions,
      allergies,
      emergencyContactName,
      emergencyContactPhone,
      // Bank
      bankAccountNumber,
      bankIfscCode,
      bankName,
      // Service intent
      transportRequired: Boolean(transportRequired),
      hostelRequired: Boolean(hostelRequired),
      // Institution-specific extra fields
      customFields: customFields && Object.keys(customFields).length > 0 ? customFields : undefined,
    },
  });

  // 5. Parent account (optional).
  //    A brother or sister already in this school with the same parent phone (or email) → the new student is
  //    linked to that parent's existing account: no second login, no new password. A phone (or email) already
  //    used by an account in another school can't be a second login (both are unique everywhere), so the new
  //    parent account here signs in with its email instead; the phone is still kept for SMS.
  let parentLogin = null;
  let parentLinked = null; // { name } when linked to an existing parent account
  let parentPhoneElsewhere = false;
  const relation = fatherName ? 'FATHER' : (motherName ? 'MOTHER' : 'GUARDIAN');
  const existing = (fatherName || motherName || guardianName) ? await findParentAccount(tx, parentPhone, parentEmail) : {};
  if (existing.sameSchoolParent && existing.sameSchoolParent.institutionId === institutionId) {
    const p = existing.sameSchoolParent.parent;
    await tx.parentStudent.create({ data: { parentId: p.id, studentId: student.id, relation } });
    parentLinked = { name: p.fatherName || p.motherName || p.guardianName || 'Parent', loginId: existing.sameSchoolParent.mobile || existing.sameSchoolParent.email };
  } else if (fatherName || motherName || guardianName) {
    parentPhoneElsewhere = Boolean(existing.phoneTaken);
    const emailTaken = Boolean(existing.emailTaken);
    const parentPlain = generateTempPassword();
    const parentPassword = await hashPassword(parentPlain);
    const parentCount = await tx.user.count({ where: { institutionId, role: ROLES.PARENT } });
    const parentPrefix = generateUserCode(institution?.code, ROLES.PARENT, 1).slice(0, -5);
    const latestParent = await tx.user.findFirst({ where: { userCode: { startsWith: parentPrefix } }, orderBy: { userCode: 'desc' }, select: { userCode: true } });
    const highestParent = latestParent ? parseInt(latestParent.userCode.slice(parentPrefix.length), 10) || 0 : 0;
    const parentUserCode = generateUserCode(institution?.code, ROLES.PARENT, Math.max(parentCount + 1, highestParent + 1));
    const parentUser = await tx.user.create({
      data: {
        institutionId,
        email: (!emailTaken && parentEmail) || `parent.${admissionNumber.replace(/\//g, '')}@scoms.edu.in`,
        mobile: parentPhoneElsewhere ? null : (parentPhone || null),
        userCode: parentUserCode,
        password: parentPassword,
        role: ROLES.PARENT,
        status: 'ACTIVE',
        mustChangePassword: true,
      }
    });
    parentLogin = {
      loginId: parentUser.mobile || parentUser.email, password: parentPlain, phone: parentPhone || null, email: parentEmail || null, name: fatherName || motherName || guardianName,
      // the phone already signs in to a parent account in another school: this one signs in with its email
      ...(parentPhoneElsewhere ? { phoneUsedElsewhere: true } : {}),
    };

    const parent = await tx.parent.create({
      data: {
        userId: parentUser.id,
        fatherName,
        fatherOccupation,
        fatherEmail,
        motherName,
        motherOccupation,
        motherEmail,
        guardianName,
        guardianRelation,
        annualIncome,
        fatherPhone: parentPhone,
        guardianPhone: guardianName ? parentPhone : undefined,
        address: parentAddress || address,
      }
    });

    await tx.parentStudent.create({
      data: {
        parentId: parent.id,
        studentId: student.id,
        relation,
      }
    });
  }

  // 6. Create Audit Log
  await tx.auditLog.create({
    data: {
      institutionId,
      userId: actingUserId,
      action: 'CREATE',
      module: 'STUDENT',
      entity: 'Student',
      entityId: student.id,
      newValues: JSON.stringify({ admissionNumber: student.admissionNumber }),
    }
  });

  // the plain temporary passwords — only for sending them out (never stored, never logged)
  return { student, user, parentLinked, credentials: { student: { loginId: user.scomsId || admissionNumber, password: studentPassword }, parent: parentLogin } };
};

/** last 10 digits of an Indian mobile, or null */
const last10 = (p) => { const d = String(p || '').replace(/\D/g, ''); return d.length >= 10 ? d.slice(-10) : null; };

/**
 * Who already uses this parent phone / email?
 *   sameSchoolParent — a PARENT account (with its parent record) using it; the caller links when it is this school's
 *   phoneTaken / emailTaken — some other account uses it (another school, or not a parent), so it can't be a login
 */
const findParentAccount = async (tx, parentPhone, parentEmail) => {
  const tail = last10(parentPhone);
  const phoneForms = tail ? [String(parentPhone).trim(), tail, `+91${tail}`, `91${tail}`, `0${tail}`] : [];
  const email = String(parentEmail || '').trim();
  const or = [...(phoneForms.length ? [{ mobile: { in: phoneForms } }] : []), ...(email ? [{ email }] : [])];
  if (!or.length) return {};
  const users = await tx.user.findMany({
    where: { OR: or },
    select: { id: true, role: true, institutionId: true, mobile: true, email: true, parent: { select: { id: true, fatherName: true, motherName: true, guardianName: true } } },
  });
  const byPhone = users.find((u) => u.mobile && phoneForms.includes(u.mobile));
  const byEmail = users.find((u) => email && u.email === email);
  const parentMatch = [byPhone, byEmail].find((u) => u && u.role === ROLES.PARENT && u.parent);
  return { sameSchoolParent: parentMatch || null, phoneTaken: Boolean(byPhone), emailTaken: Boolean(byEmail) };
};

/**
 * Sends the new student (and parent) their login — each their own temporary password, by SMS to their
 * mobile (masked in the SMS log) and email when there is one. Resolves with what was delivered.
 */
const sendStudentCredentials = async ({ institutionId, firstName, lastName, email, phone, credentials }) => {
  if (!credentials) return { student: null, parent: null };
  const inst = await prisma.institution.findUnique({ where: { id: institutionId }, select: { name: true } }).catch(() => null);
  const student = await sendLoginDetails({
    phone, email, institutionId, institutionName: inst?.name, name: `${firstName} ${lastName}`.trim(), loginId: credentials.student.loginId, password: credentials.student.password, role: ROLES.STUDENT,
  });
  const parent = credentials.parent ? await sendLoginDetails({
    phone: credentials.parent.phone, email: credentials.parent.email, institutionId, institutionName: inst?.name, name: credentials.parent.name, loginId: credentials.parent.loginId, password: credentials.parent.password, role: ROLES.PARENT,
  }) : null;
  return { student, parent };
};

const createStudentAdmission = async (req, res, next) => {
  try {
    // admitStudentWithinTx destructures exactly the fields it persists (and ignores
    // anything else), so the full ~55-field admission form can be forwarded as-is here
    // without this handler having to re-list every field and risk falling out of sync.
    const { firstName, lastName, email, phone, password } = req.body;

    const result = await prisma.$transaction((tx) =>
      admitStudentWithinTx(tx, req.institutionId, req.user.id, req.body)
    );
    // Fee Policy "assign fees on admission": the class's fees under their fee rules
    const feeSync = await autoSyncStudentFees(prisma, { institutionId: req.institutionId, studentId: result.student.id, event: 'ADMISSION', userId: req.user.id });
    // DPDP: the parent signed the consent form at admission (checkbox on the admission form)
    if (req.body.parentConsent === true || req.body.parentConsent === 'true') {
      const link = await prisma.parentStudent.findFirst({ where: { studentId: result.student.id }, select: { parent: { select: { userId: true } } } });
      await require('../../../shared/privacy/privacy').recordAdmissionConsent(prisma, { parentUserId: link?.parent?.userId, studentId: result.student.id, institutionId: req.institutionId, recordedById: req.user.id }).catch(() => {});
    }

    const delivered = await sendStudentCredentials({ institutionId: req.institutionId, firstName, lastName, email, phone, credentials: result.credentials }).catch(() => ({}));

    prisma.user.findMany({ where: { institutionId: req.institutionId, role: ROLES.INSTITUTE_ADMIN, status: 'ACTIVE' }, select: { id: true } })
      .then((admins) => pushNotificationToMany({
        userIds: admins.map((a) => a.id),
        institutionId: req.institutionId,
        title: 'New Student Admission',
        message: `${firstName} ${lastName} was admitted (${result.student.admissionNumber}).`,
        type: 'ADMISSION',
        link: `/admin/student/list`,
      }))
      .catch(() => {});

    // Fire-and-forget application event (Phase 9) — logged for audit/history and
    // matched against any institution-configured AutomationRule. Never affects this
    // response either way; see shared/events/dispatcher.js.
    emitEvent(req.institutionId, EVENT_TYPES.STUDENT_ADMITTED, {
      name: `${firstName} ${lastName}`,
      admissionNumber: result.student.admissionNumber,
      email: email || undefined,
      phone: phone || undefined,
    });

    // Never return the password hash to the client — it serves no purpose there and
    // is needless sensitive-data exposure. The real temporary password (needed so the
    // admin can hand it to the student if email/SMS delivery isn't configured) is sent
    // back explicitly instead, the same way the bulk-admission response already does.
    const { password: _hash, ...userWithoutPassword } = result.user;
    const { credentials, ...rest } = result;
    const sent = (d) => Boolean(d && (d.sms || d.email));
    return sendSuccess(
      res,
      {
        ...rest, user: userWithoutPassword,
        // the temporary password is shown to the admin only when it could not be sent to the person
        login: {
          student: { loginId: credentials.student.loginId, sentTo: delivered.student?.sentTo || [], ...(sent(delivered.student) ? {} : { temporaryPassword: credentials.student.password }) },
          ...(credentials.parent ? { parent: { loginId: credentials.parent.loginId, sentTo: delivered.parent?.sentTo || [], ...(credentials.parent.phoneUsedElsewhere ? { phoneUsedElsewhere: true } : {}), ...(sent(delivered.parent) ? {} : { temporaryPassword: credentials.parent.password }) } } : {}),
        },
        ...(feeSync && { feesAssigned: feeSync.assigned }),
      },
      'Student admitted successfully',
      201
    );
  } catch (err) {
    next(err);
  }
};

// ============================================================
// Bulk Admission (Excel / CSV upload)
// ============================================================

// Excel/CSV column header -> internal field name. Matched case-insensitively, ignoring
// spaces/underscores, so "First Name", "first_name", "FirstName" all resolve the same way.
const COLUMN_ALIASES = {
  firstname: 'firstName',
  lastname: 'lastName',
  gender: 'gender',
  dob: 'dob',
  dateofbirth: 'dob',
  bloodgroup: 'bloodGroup',
  email: 'email',
  phone: 'phone',
  mobile: 'phone',
  rollnumber: 'rollNumber',
  rollno: 'rollNumber',
  fathername: 'fatherName',
  mothername: 'motherName',
  guardianname: 'guardianName',
  parentphone: 'parentPhone',
  parentemail: 'parentEmail',
  address: 'address',
  city: 'city',
  state: 'state',
  pincode: 'pincode',
};

const normalizeHeader = (header) => String(header || '').trim().toLowerCase().replace(/[\s_]+/g, '');

const normalizeGender = (val) => {
  const g = String(val || '').trim().toUpperCase();
  if (g.startsWith('M')) return 'MALE';
  if (g.startsWith('F')) return 'FEMALE';
  return 'OTHER';
};

/**
 * Parses an uploaded .xlsx or .csv buffer into an array of row objects keyed by our
 * internal field names, using the first row as the header.
 */
const parseStudentRows = async (buffer, originalName) => {
  const workbook = new ExcelJS.Workbook();
  const isCsv = /\.csv$/i.test(originalName || '');

  let worksheet;
  if (isCsv) {
    worksheet = await workbook.csv.read(Readable.from(buffer));
  } else {
    await workbook.xlsx.load(buffer);
    worksheet = workbook.worksheets[0];
  }
  if (!worksheet) throw new ValidationError('Could not read any sheet from the uploaded file');

  const headerRow = worksheet.getRow(1);
  const columnMap = {}; // column index -> internal field name
  headerRow.eachCell({ includeEmpty: false }, (cell, colNumber) => {
    const field = COLUMN_ALIASES[normalizeHeader(cell.value)];
    if (field) columnMap[colNumber] = field;
  });

  if (Object.keys(columnMap).length === 0) {
    throw new ValidationError('No recognized columns found. Please use the provided template headers.');
  }

  const rows = [];
  worksheet.eachRow({ includeEmpty: false }, (row, rowNumber) => {
    if (rowNumber === 1) return; // header
    const data = {};
    let hasAnyValue = false;
    row.eachCell({ includeEmpty: false }, (cell, colNumber) => {
      const field = columnMap[colNumber];
      if (!field) return;
      let value = cell.value;
      if (value && typeof value === 'object' && value.text !== undefined) value = value.text; // rich text
      if (value !== null && value !== undefined && value !== '') hasAnyValue = true;
      data[field] = value instanceof Date ? value : (value !== null && value !== undefined ? String(value).trim() : value);
    });
    if (hasAnyValue) rows.push({ rowNumber, data });
  });

  return rows;
};

const getBulkAdmissionTemplate = async (req, res, next) => {
  try {
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet('Students');
    const headers = ['First Name', 'Last Name', 'Gender', 'DOB', 'Blood Group', 'Email', 'Phone', 'Roll Number', 'Father Name', 'Mother Name', 'Parent Phone', 'Parent Email', 'Address', 'City', 'State', 'Pincode'];
    sheet.addRow(headers);
    sheet.getRow(1).font = { bold: true };
    sheet.addRow(['Kavitha', 'Sharma', 'Female', '2008-06-15', 'O+', 'kavitha.sharma@example.com', '9840012345', '21CS101', 'Ramesh Sharma', 'Latha Sharma', '9440000000', '', '12 Anna Nagar', 'Chennai', 'Tamil Nadu', '600040']);
    sheet.columns.forEach((col) => { col.width = 18; });

    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', 'attachment; filename="SCOMS_Bulk_Student_Admission_Template.xlsx"');
    await workbook.xlsx.write(res);
    res.end();
  } catch (err) {
    next(err);
  }
};

const bulkStudentAdmission = async (req, res, next) => {
  try {
    if (!req.file) throw new ValidationError('No file uploaded. Attach an .xlsx or .csv file as "file".');

    const { departmentId, courseId, semesterId, sectionId } = req.body;
    if (!sectionId || !courseId) {
      throw new ValidationError('courseId and sectionId are required — select the class every uploaded student will be assigned to.');
    }

    // Validate the target class belongs to this tenant once, up front.
    const section = await prisma.section.findFirst({
      where: { id: sectionId, semester: { course: { institutionId: req.institutionId } } },
    });
    if (!section) throw new NotFoundError('Invalid section or access denied for this institution');

    const rows = await parseStudentRows(req.file.buffer, req.file.originalname);
    if (rows.length === 0) throw new ValidationError('The uploaded file has no data rows');
    if (rows.length > 500) throw new ValidationError('Bulk upload is limited to 500 students per file');

    const created = [];
    const failures = [];

    // Sequential on purpose: admission numbers are generated from a live count, so
    // concurrent per-row transactions could race and collide.
    for (const { rowNumber, data } of rows) {
      try {
        const result = await prisma.$transaction((tx) =>
          admitStudentWithinTx(tx, req.institutionId, req.user.id, {
            ...data,
            gender: normalizeGender(data.gender),
            departmentId: departmentId || undefined,
            courseId,
            semesterId: semesterId || undefined,
            sectionId,
          })
        );
        const feeSync = await autoSyncStudentFees(prisma, { institutionId: req.institutionId, studentId: result.student.id, event: 'ADMISSION', userId: req.user.id });
        const delivered = await sendStudentCredentials({ institutionId: req.institutionId, firstName: data.firstName, lastName: data.lastName, email: data.email, phone: data.phone, credentials: result.credentials }).catch(() => ({}));
        const reached = Boolean(delivered.student && (delivered.student.sms || delivered.student.email));
        created.push({
          rowNumber, studentId: result.student.id, admissionNumber: result.student.admissionNumber, name: `${data.firstName} ${data.lastName}`,
          loginSent: reached, sentTo: delivered.student?.sentTo || [],
          // only when it could not be sent — the admin hands it over (must be changed at first login)
          ...(reached ? {} : { temporaryPassword: result.credentials.student.password }),
          parentLoginSent: delivered.parent ? Boolean(delivered.parent.sms || delivered.parent.email) : null,
          ...(result.parentLinked ? { parentLinked: result.parentLinked.name } : {}),
          ...(feeSync && { feesAssigned: feeSync.assigned.length }),
        });
      } catch (err) {
        failures.push({ rowNumber, name: `${data.firstName || ''} ${data.lastName || ''}`.trim() || '(unnamed)', reason: err.message || 'Unknown error' });
      }
    }

    // The record of this import — it lists the students created, which is what "Undo this import"
    // works from (services/studentImportUndo.js)
    const importRecord = await prisma.auditLog.create({
      data: {
        institutionId: req.institutionId,
        userId: req.user.id,
        action: 'BULK_CREATE',
        module: 'STUDENT',
        entity: 'Student',
        newValues: {
          file: req.file.originalname,
          sectionId,
          courseId,
          total: rows.length,
          created: created.length,
          failed: failures.length,
          studentIds: created.map((c) => c.studentId),
        },
      },
    }).catch(() => null);

    return sendSuccess(res, {
      importId: importRecord?.id || null,
      total: rows.length,
      successCount: created.length,
      failedCount: failures.length,
      created,
      failures,
    }, `Bulk admission processed: ${created.length}/${rows.length} students admitted successfully`, 201);
  } catch (err) {
    next(err);
  }
};

// ---- Recent imports + "Undo this import" (services/studentImportUndo.js) ----
const getBulkImports = async (req, res, next) => {
  try {
    return sendSuccess(res, await studentImportUndo.listImports(prisma, req.institutionId), 'Recent imports retrieved');
  } catch (err) {
    next(err);
  }
};

const previewBulkImportUndo = async (req, res, next) => {
  try {
    return sendSuccess(res, await studentImportUndo.previewUndo(prisma, req.institutionId, req.params.importId), 'Undo preview ready — nothing has been changed');
  } catch (err) {
    next(err);
  }
};

const undoBulkImport = async (req, res, next) => {
  try {
    const result = await studentImportUndo.undoImport(prisma, { institutionId: req.institutionId, importId: req.params.importId, userId: req.user.id });
    return sendSuccess(res, result, `Import undone: ${result.removed} student(s) removed${result.kept.length ? `, ${result.kept.length} kept because they already have records` : ''}`);
  } catch (err) {
    next(err);
  }
};

/** Full profile — real parent, transport, and hostel data joined in, nothing fabricated. */
const getStudentById = async (req, res, next) => {
  try {
    const { id } = req.params;
    const student = await prisma.student.findFirst({
      where: { id, institutionId: req.institutionId },
      include: {
        course: { select: { name: true, code: true } },
        department: { select: { name: true } },
        section: { select: { name: true, semester: { select: { name: true } } } },
        user: { select: { avatar: true, email: true, scomsId: true } },
        parents: { include: { parent: true } },
        feeAssignments: { select: { status: true, scholarshipName: true, scholarshipRef: true } },
        transport: { include: { route: { select: { routeName: true } } } },
        hostelBed: { include: { hostel: { select: { name: true } } } },
      },
    });
    if (!student) throw new NotFoundError('Student not found or access denied');

    const feeStatus = student.feeAssignments.length === 0
      ? 'No Fees Assigned'
      : student.feeAssignments.some((a) => a.status === 'PENDING' || a.status === 'PARTIAL')
        ? 'Pending'
        : 'Paid';
    const scholarshipRow = student.feeAssignments.find((a) => a.scholarshipName);

    return sendSuccess(res, {
      ...student,
      feeStatus,
      scholarship: scholarshipRow?.scholarshipName || 'None',
      scholarshipRef: scholarshipRow?.scholarshipRef || null,
      feeAssignments: undefined,
    }, 'Student profile retrieved successfully');
  } catch (err) {
    next(err);
  }
};

/** Bulk-promotes selected students to a new section (e.g. next semester's section). */
const promoteStudents = async (req, res, next) => {
  try {
    const { studentIds: requested, targetSectionId, duesAction, overrideReason } = req.body;
    const studentIds = Array.isArray(requested) ? [...new Set(requested)] : requested;
    if (!Array.isArray(studentIds) || studentIds.length === 0) throw new ValidationError('studentIds must be a non-empty array');
    if (!targetSectionId) throw new ValidationError('targetSectionId is required');

    const section = await prisma.section.findFirst({
      where: { id: targetSectionId, semester: { course: { institutionId: req.institutionId } } },
      select: { id: true, semesterId: true, semester: { select: { courseId: true, academicYearId: true } } },
    });
    if (!section) throw new NotFoundError('Target section not found or access denied');

    // Fee Policy "promotion with dues": ALLOW / WARN (confirm) / BLOCK (hold back or override with a reason)
    const policy = await getFeePolicy(prisma, req.institutionId);
    const decision = await decidePromotion(prisma, { institutionId: req.institutionId, studentIds, policy, duesAction, overrideReason });
    if (decision.needsDecision) {
      throw new AppError(decision.needsDecision.message, 409, 'PROMOTION_DUES', { rule: decision.rule, total: decision.needsDecision.total, students: decision.owing });
    }
    const promoteIds = decision.promoteIds;
    if (!promoteIds.length) {
      return sendSuccess(res, { promotedCount: 0, feesAssigned: 0, heldBack: decision.heldBack }, 'Nobody was promoted — every selected student owes fees');
    }

    // the section decides the class and term too — promoting into another class used to leave
    // the student's class (courseId) behind, so class-based fees, subjects and exams didn't follow
    const result = await prisma.student.updateMany({
      where: { id: { in: promoteIds }, institutionId: req.institutionId },
      data: { sectionId: targetSectionId, semesterId: section.semesterId, courseId: section.semester.courseId },
    });

    // Fee Policy "assign fees on promotion": the new class's fees under their fee rules
    let feesAssigned = 0;
    for (const studentId of promoteIds) {
      const r = await autoSyncStudentFees(prisma, { institutionId: req.institutionId, studentId, event: 'PROMOTION', userId: req.user.id });
      if (r) feesAssigned += r.assigned.length;
    }

    // Fee Policy "carry forward" = MOVE: fees of years before the new class's year move into its arrears fee
    let carried = null;
    if (policy.carryForward === 'MOVE' && section.semester.academicYearId) {
      carried = await applyCarryForward(prisma, {
        institutionId: req.institutionId, toYearId: section.semester.academicYearId, studentIds: promoteIds,
        includeLateFee: policy.carryForwardLateFee !== false, userId: req.user.id, source: 'PROMOTION',
      });
    }

    // students who owe fees but were promoted anyway (WARN confirmed / BLOCK overridden) are on record
    const promotedOwing = decision.owing.filter((o) => promoteIds.includes(o.studentId));
    if (promotedOwing.length) {
      await prisma.auditLog.create({
        data: {
          institutionId: req.institutionId, userId: req.user.id, action: decision.overridden ? 'PROMOTE_DUES_OVERRIDE' : 'PROMOTE_WITH_DUES', module: 'STUDENT', entity: 'Student',
          newValues: { rule: decision.rule, targetSectionId, reason: decision.overridden ? String(overrideReason).trim() : null, students: promotedOwing },
        },
      });
    }

    const held = decision.heldBack.length ? ` — ${decision.heldBack.length} held back for unpaid fees` : '';
    const moved = carried?.count ? ` — unpaid fees of ${carried.count} student(s) (₹${carried.total.toLocaleString('en-IN')}) carried forward to ${carried.toYear.yearName}` : '';
    return sendSuccess(res, { promotedCount: result.count, feesAssigned, heldBack: decision.heldBack, carriedForward: carried && { count: carried.count, total: carried.total, skipped: carried.skipped } }, `${result.count} student(s) promoted successfully${feesAssigned ? ` — ${feesAssigned} fee(s) assigned` : ''}${held}${moved}`);
  } catch (err) {
    next(err);
  }
};

module.exports = {
  getStudents,
  getStudentById,
  promoteStudents,
  createStudentAdmission,
  bulkStudentAdmission,
  getBulkImports,
  previewBulkImportUndo,
  undoBulkImport,
  getBulkAdmissionTemplate,
  admitStudentWithinTx,
  sendStudentCredentials,
};
