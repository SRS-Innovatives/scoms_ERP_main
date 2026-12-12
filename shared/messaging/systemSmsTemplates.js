/**
 * Built-in SMS templates — ready-made messages to pick, fill in and send (MessageTemplate rows with
 * isSystem: true, institutionId: null; channel SMS).
 *
 *   SCHOOL_*    school-wide notices        → Institute Admin (Template Library, bulk SMS)
 *   CLASS_*     a class teacher's messages → Staff portal (SMS Center) and Institute Admin
 *   PLATFORM_*  notices to the schools     → Super Admin (Notification Center)
 *
 * In the text:
 *   {{name}}    the recipient's name — filled in for each person when sent (broadcastController personalize)
 *   {{school}}  the school's name — filled in when the template is picked
 *   [blank]     for the sender to fill in; the portals don't send while one is left
 *
 * English, one SMS each (≤160 characters with a ~25-letter school name). Written so the same text can later
 * be registered for DLT ([blank] → {#var#}).
 *
 * syncSystemSmsTemplates() runs at server start: adds the ones missing, corrects the text of ones we wrote
 * (matched by category), never touches a school's own templates.
 */
const TEMPLATES = [
  // ---- school notices (Institute Admin)
  { category: 'SCHOOL_HOLIDAY', title: 'Holiday notice', body: 'Dear Parent, the school will remain closed on [date] for [occasion]. Classes resume on [reopening date]. - {{school}}' },
  { category: 'SCHOOL_CLOSED', title: 'School closed (rain / emergency)', body: 'Dear Parent, due to [reason], the school will remain closed on [date]. Please keep your ward safe at home. - {{school}}' },
  { category: 'SCHOOL_REOPENING', title: 'School reopening', body: 'Dear Parent, the school reopens on [date] at [time]. Please send your ward in proper uniform with books. - {{school}}' },
  { category: 'SCHOOL_FEE_DUE', title: 'Fee due reminder', body: 'Dear Parent, the [term] fee for {{name}} is due on [date]. Please pay on time to avoid late fee. - {{school}}' },
  { category: 'SCHOOL_FEE_OVERDUE', title: 'Fee overdue', body: 'Dear Parent, the [term] fee for {{name}} is overdue. Kindly pay at the earliest or contact the school office. - {{school}}' },
  { category: 'SCHOOL_EXAM_TIMETABLE', title: 'Exam timetable', body: 'Dear Parent, [exam name] exams start on [date]. The timetable is in the SCOMS app. Please help your ward prepare. - {{school}}' },
  { category: 'SCHOOL_RESULTS', title: 'Results published', body: 'Dear Parent, [exam name] results are published. View the report card in the SCOMS app. - {{school}}' },
  { category: 'SCHOOL_PTM', title: 'Parent-teacher meeting', body: 'Dear Parent, Parent-Teacher Meeting is on [date] from [time]. Your presence is requested. - {{school}}' },
  { category: 'SCHOOL_EVENT', title: 'Event / annual day', body: 'Dear Parent, you are invited to our [event] on [date] at [time], [venue]. We look forward to seeing you. - {{school}}' },
  { category: 'SCHOOL_TRANSPORT_CHANGE', title: 'Transport change', body: 'Dear Parent, from [date] the school bus on [route] will [change]. Please note the new timing. - {{school}}' },
  { category: 'SCHOOL_ADMISSION_OPEN', title: 'Admissions open', body: 'Admissions for [academic year] are open at {{school}}. Visit the school office or call [phone] for details.' },
  { category: 'SCHOOL_UNIFORM_DAY', title: 'Uniform / ID card reminder', body: 'Dear Parent, please ensure your ward comes in [uniform] with ID card on [date]. - {{school}}' },

  // ---- class messages (Staff)
  { category: 'CLASS_HOMEWORK_PENDING', title: 'Homework not submitted', body: 'Dear Parent, {{name}} has not submitted [subject] homework. Please ensure it is completed by [date]. - {{school}}' },
  { category: 'CLASS_TEST_TOMORROW', title: 'Class test tomorrow', body: 'Dear Parent, there is a [subject] class test on [date] on [topic]. Please help {{name}} revise. - {{school}}' },
  { category: 'CLASS_ABSENT_CALL', title: 'Absent — please contact', body: 'Dear Parent, {{name}} was absent on [date]. Please inform the class teacher of the reason. - {{school}}' },
  { category: 'CLASS_PTM_TEACHER', title: 'Meeting with class teacher', body: 'Dear Parent, the class teacher would like to meet you on [date] at [time] about {{name}}. Kindly confirm. - {{school}}' },
  { category: 'CLASS_TRIP_CONSENT', title: 'Field trip consent', body: 'Dear Parent, a field trip to [place] is on [date]. Please send the signed consent and [amount] by [last date]. - {{school}}' },
  { category: 'CLASS_PROJECT_DUE', title: 'Project submission', body: 'Dear Parent, the [subject] project of {{name}} is due on [date]. Please guide your ward to finish it on time. - {{school}}' },
  { category: 'CLASS_APPRECIATION', title: 'Good performance', body: 'Dear Parent, we are happy to share that {{name}} did very well in [activity]. Keep encouraging! - {{school}}' },
  { category: 'CLASS_LATE_ARRIVAL', title: 'Late arrival', body: 'Dear Parent, {{name}} came late to school on [date]. School starts at [time]. Kindly ensure punctuality. - {{school}}' },
  { category: 'CLASS_MATERIALS', title: 'Books / materials needed', body: 'Dear Parent, please send [items] with {{name}} on [date] for [subject / activity]. - {{school}}' },
  { category: 'CLASS_MEETING_REQUEST', title: 'Please call the teacher', body: 'Dear Parent, please call the class teacher at [phone] between [time] regarding {{name}}. - {{school}}' },

  // ---- notices to the schools (Super Admin)
  { category: 'PLATFORM_MAINTENANCE', title: 'Scheduled maintenance', body: 'SCOMS will be under maintenance on [date] from [time] to [time]. The apps and portals may be unavailable. - SCOMS Team' },
  { category: 'PLATFORM_NEW_FEATURE', title: 'New feature', body: 'New in SCOMS: [feature]. Find it in [where]. Contact support for a quick demo. - SCOMS Team' },
  { category: 'PLATFORM_RENEWAL_DUE', title: 'Subscription renewal due', body: 'Your SCOMS subscription is due for renewal on [date]. Renew on time to keep all services running. - SCOMS Team' },
  { category: 'PLATFORM_SMS_CREDITS_LOW', title: 'SMS credits low', body: 'Your SCOMS SMS balance is low ([credits] left). Please recharge to keep parent SMS going. - SCOMS Team' },
  { category: 'PLATFORM_PAYMENT_RECEIVED', title: 'Payment received', body: 'Thank you! We received [amount] for [invoice / plan] on [date]. Receipt is in your SCOMS account. - SCOMS Team' },
  { category: 'PLATFORM_SUPPORT_UPDATE', title: 'Support ticket update', body: 'Your SCOMS support ticket [ticket no] is [status]. Open Support Desk in your portal for details. - SCOMS Team' },
  { category: 'PLATFORM_SECURITY', title: 'Security reminder', body: 'SCOMS security tip: never share your password or OTP with anyone. SCOMS staff will never ask for it. - SCOMS Team' },
  { category: 'PLATFORM_SUPPORT_HOURS', title: 'Support hours (holiday)', body: 'SCOMS support will be closed on [date] for [occasion]. For urgent help, email [email]. - SCOMS Team' },
];

/** which built-in SMS templates a portal offers */
const PREFIXES = { ADMIN: ['SCHOOL_', 'CLASS_'], STAFF: ['CLASS_'], SUPER_ADMIN: ['PLATFORM_'] };
const isFor = (portal, category) => (PREFIXES[portal] || []).some((p) => String(category).startsWith(p));
const OURS = TEMPLATES.map((t) => t.category);

/** fills {{school}} (the rest — {{name}}, [blanks] — is filled later) */
const withSchool = (text, school) => String(text || '').replace(/\{\{\s*school\s*\}\}/gi, school || 'School');

/** the [blanks] still in a message — the portals don't send while there is one */
const blanksIn = (text) => String(text || '').match(/\[[^\]\n]{1,40}\]/g) || [];

/** adds the missing built-in SMS templates and corrects ours (by category); → { created, updated } */
const syncSystemSmsTemplates = async (db = require('../database/client')) => {
  const existing = await db.messageTemplate.findMany({ where: { isSystem: true, institutionId: null, channel: 'SMS', category: { in: OURS } } });
  let created = 0;
  let updated = 0;
  for (const t of TEMPLATES) {
    const row = existing.find((e) => e.category === t.category);
    if (!row) {
      await db.messageTemplate.create({ data: { channel: 'SMS', category: t.category, title: t.title, body: t.body, isSystem: true, institutionId: null } });
      created += 1;
    } else if (row.title !== t.title || row.body !== t.body) {
      await db.messageTemplate.update({ where: { id: row.id }, data: { title: t.title, body: t.body } });
      updated += 1;
    }
  }
  return { created, updated };
};

module.exports = { TEMPLATES, PREFIXES, isFor, withSchool, blanksIn, syncSystemSmsTemplates };
