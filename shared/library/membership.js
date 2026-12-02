/**
 * Library membership and cards (Institute Admin → Library → Library Members & Cards).
 *
 * The membership number IS the student's admission number (the school's own number). Nothing new to type, and it is
 * unique inside the school. The SCOMS ID is never used here — library cards are printed.
 *
 *   listMembers     members with student, class and photo (search, class and status filters)
 *   registerOne     one student (+ the Library Form Builder's extra answers)
 *   registerClass   every active student of a class who is not a member yet (already members are skipped)
 *   cardData        what a printed card shows: active members only, with the school and "valid until"
 *   lookup          Issue Book: an admission number typed or scanned from a card → the student
 *
 * Issuing a book never REQUIRES membership (schools that do not use cards keep working).
 */
const { ValidationError, NotFoundError, BusinessRuleError } = require('../errors/customErrors');

const STATUSES = ['ACTIVE', 'SUSPENDED', 'EXPIRED'];
const classOf = (section) => (section ? [section.semester?.course?.name, section.semester?.name, section.name].filter(Boolean).join(' · ') : null);
const nameOf = (s) => `${s.firstName || ''} ${s.lastName || ''}`.trim();

const STUDENT_SELECT = {
  id: true, firstName: true, lastName: true, admissionNumber: true, rollNumber: true, status: true, sectionId: true,
  section: { select: { name: true, semester: { select: { name: true, course: { select: { name: true } } } } } },
  user: { select: { avatar: true } },
};

const shape = (m) => ({
  id: m.id,
  studentId: m.studentId,
  membershipNumber: m.membershipNumber,
  status: m.status,
  joinedAt: m.joinedAt,
  customFields: m.customFields || null,
  name: nameOf(m.student),
  admissionNumber: m.student.admissionNumber,
  rollNumber: m.student.rollNumber || null,
  sectionId: m.student.sectionId || null,
  className: classOf(m.student.section),
  photo: m.student.user?.avatar || null,
});

const listMembers = async (db, institutionId, { sectionId, status, search } = {}) => {
  if (status && !STATUSES.includes(status)) throw new ValidationError('status must be ACTIVE, SUSPENDED or EXPIRED');
  const q = String(search || '').trim();
  const rows = await db.libraryMember.findMany({
    where: {
      institutionId,
      ...(status ? { status } : {}),
      ...(sectionId ? { student: { sectionId } } : {}),
      ...(q ? {
        OR: [
          { membershipNumber: { contains: q, mode: 'insensitive' } },
          { student: { firstName: { contains: q, mode: 'insensitive' } } },
          { student: { lastName: { contains: q, mode: 'insensitive' } } },
          { student: { admissionNumber: { contains: q, mode: 'insensitive' } } },
        ],
      } : {}),
    },
    include: { student: { select: STUDENT_SELECT } },
    orderBy: { joinedAt: 'desc' },
  });
  return rows.map(shape);
};

/** One student. The membership number is their admission number. */
const registerOne = async (db, institutionId, { studentId, customFields } = {}) => {
  if (!studentId) throw new ValidationError('Choose a student');
  const student = await db.student.findFirst({ where: { id: studentId, institutionId, deletedAt: null }, select: { id: true, admissionNumber: true, status: true } });
  if (!student) throw new NotFoundError('Student not found');
  if (student.status !== 'ACTIVE') throw new BusinessRuleError('Only a current (active) student can join the library');
  if (await db.libraryMember.findUnique({ where: { studentId } })) throw new BusinessRuleError('This student is already a library member');
  const taken = await db.libraryMember.findUnique({ where: { institutionId_membershipNumber: { institutionId, membershipNumber: student.admissionNumber } } });
  if (taken) throw new BusinessRuleError(`Admission number ${student.admissionNumber} is already used by another library member`);
  const clean = customFields && typeof customFields === 'object' && Object.keys(customFields).length ? customFields : undefined;
  try {
    const m = await db.libraryMember.create({
      data: { institutionId, studentId, membershipNumber: student.admissionNumber, customFields: clean },
      include: { student: { select: STUDENT_SELECT } },
    });
    return shape(m);
  } catch (err) {
    if (err?.code === 'P2002') throw new BusinessRuleError('This student was just registered by someone else');
    throw err;
  }
};

/**
 * Every active student of the class who is not a member yet. Safe to press twice, or by two people at once:
 * a student who is already a member (or whose number is taken) is skipped, never duplicated.
 * → { added, alreadyMembers, students }
 */
const registerClass = async (db, institutionId, { sectionId } = {}) => {
  if (!sectionId) throw new ValidationError('Choose a class');
  const section = await db.section.findFirst({ where: { id: sectionId, semester: { course: { institutionId } } }, select: { id: true } });
  if (!section) throw new NotFoundError('Class not found');
  const students = await db.student.findMany({
    where: { institutionId, sectionId, status: 'ACTIVE', deletedAt: null },
    select: { id: true, admissionNumber: true, libraryMember: { select: { id: true } } },
  });
  const todo = students.filter((s) => !s.libraryMember);
  const r = todo.length
    ? await db.libraryMember.createMany({ data: todo.map((s) => ({ institutionId, studentId: s.id, membershipNumber: s.admissionNumber })), skipDuplicates: true })
    : { count: 0 };
  return { added: r.count, alreadyMembers: students.length - r.count, students: students.length };
};

const setStatus = async (db, institutionId, id, status) => {
  if (!STATUSES.includes(status)) throw new ValidationError('status must be ACTIVE, SUSPENDED or EXPIRED');
  const existing = await db.libraryMember.findFirst({ where: { id, institutionId }, select: { id: true } });
  if (!existing) throw new NotFoundError('Library member not found');
  return db.libraryMember.update({ where: { id }, data: { status } });
};

/** What printed cards show: ACTIVE members (one student, or a class), the school, and "valid until". */
const cardData = async (db, institutionId, { sectionId, studentId } = {}) => {
  if (!sectionId && !studentId) throw new ValidationError('Choose a class or a student');
  const [members, institution, year] = await Promise.all([
    db.libraryMember.findMany({
      where: { institutionId, status: 'ACTIVE', ...(studentId ? { studentId } : { student: { sectionId } }) },
      include: { student: { select: STUDENT_SELECT } },
    }),
    db.institution.findUnique({ where: { id: institutionId }, select: { name: true, code: true, logo: true } }),
    db.academicYear.findFirst({ where: { institutionId, isCurrent: true }, select: { yearName: true, endDate: true } }),
  ]);
  const cards = members.map(shape).sort((a, b) => (a.rollNumber || '').localeCompare(b.rollNumber || '', undefined, { numeric: true }) || a.name.localeCompare(b.name));
  return { institution, validUntil: year?.endDate || null, academicYear: year?.yearName || null, cards };
};

/**
 * Issue Book: an admission number typed or scanned from a library card (the QR holds exactly that number) →
 * the student, their membership status and books they still have. → null when nobody has that number.
 */
const lookup = async (db, institutionId, code) => {
  const c = String(code || '').trim();
  if (!c) throw new ValidationError('Type or scan the number on the library card');
  const student = await db.student.findFirst({
    where: { institutionId, deletedAt: null, admissionNumber: { equals: c, mode: 'insensitive' } },
    select: { ...STUDENT_SELECT, libraryMember: { select: { id: true, status: true, membershipNumber: true } } },
  });
  if (!student) return null;
  const booksOut = await db.bookIssue.count({ where: { studentId: student.id, status: 'ISSUED' } }).catch(() => 0);
  return {
    studentId: student.id,
    name: nameOf(student),
    admissionNumber: student.admissionNumber,
    className: classOf(student.section),
    photo: student.user?.avatar || null,
    studentStatus: student.status,
    membership: student.libraryMember ? { status: student.libraryMember.status, membershipNumber: student.libraryMember.membershipNumber } : null,
    booksOut,
  };
};

module.exports = { listMembers, registerOne, registerClass, setStatus, cardData, lookup, STATUSES };
