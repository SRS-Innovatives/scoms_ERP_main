/**
 * SMS in the family's own language — English, Tamil or Hindi.
 *
 * Which language: Student.smsLanguage (the family's choice — set by the parent in the Student portal →
 * Settings, or by the Institute Admin on the student's profile), else the school's default
 * (InstitutionSettings.smsLanguage, Institute Admin → Settings → SMS), else English. Staff / admins always get
 * English. Applicants (admission pipeline) get the school's default.
 *
 * Only the messages the system writes are translated (absence alert, fee reminder, login / reset codes,
 * login details, admission test). Text that staff type themselves (bulk SMS, staff SMS, notices) goes as
 * typed — they can type it in Tamil or Hindi. Names, amounts and dates stay as they are; dates are written
 * as numbers (28-11-2026) in Tamil and Hindi.
 *
 * Tamil / Hindi go as Unicode SMS: 70 characters per SMS part instead of 160, so one message usually
 * uses 2 credits (see notifications.smsParts). English SMS are unchanged.
 */
const LANGUAGES = ['EN', 'TA', 'HI'];
const LANGUAGE_LABEL = { EN: 'English', TA: 'தமிழ் (Tamil)', HI: 'हिन्दी (Hindi)' };

const T = {
  ABSENT: {
    EN: 'Dear Parent, your ward {name} was marked ABSENT today. Please contact the school if this is unexpected. - SCOMS',
    TA: 'பெற்றோருக்கு: உங்கள் பிள்ளை {name} இன்று பள்ளிக்கு வரவில்லை. சந்தேகம் எனில் பள்ளியை அழைக்கவும். - SCOMS',
    HI: 'प्रिय अभिभावक, {name} आज अनुपस्थित दर्ज हुए हैं। कोई प्रश्न हो तो स्कूल से संपर्क करें। - SCOMS',
  },
  ABSENT_REMINDER: {
    EN: 'Reminder: your ward {name} was marked ABSENT today. - SCOMS',
    TA: 'நினைவூட்டல்: உங்கள் பிள்ளை {name} இன்று "வரவில்லை" எனக் குறிக்கப்பட்டுள்ளார். - SCOMS',
    HI: 'अनुस्मारक: आपके बच्चे {name} को आज अनुपस्थित दर्ज किया गया है। - SCOMS',
  },
  // {when} is one of FEE_WHEN below
  FEE_REMINDER: {
    EN: '{institution}: Fee of {amount} for {name} {when}. Please pay at the earliest.',
    TA: '{institution}: {name} - கட்டணம் {amount} {when}. தயவுசெய்து விரைவில் செலுத்தவும்.',
    HI: '{institution}: {name} की फीस {amount} {when}। कृपया जल्द से जल्द भुगतान करें।',
  },
  FEE_WHEN_DUE: { EN: 'is due on {date}', TA: '{date} அன்று செலுத்த வேண்டும்', HI: '{date} को देय है' },
  FEE_WHEN_TODAY: { EN: 'is due today', TA: 'இன்று செலுத்த வேண்டும்', HI: 'आज देय है' },
  FEE_WHEN_OVERDUE: { EN: 'is overdue since {date}', TA: '{date} முதல் நிலுவையில் உள்ளது', HI: '{date} से बकाया है' },
  LOGIN_OTP: {
    EN: '{code} is your SCOMS login code. It expires in {minutes} minutes. Never share it - SCOMS staff will never ask for it.',
    TA: '{code} - உங்கள் SCOMS உள்நுழைவுக் குறியீடு. {minutes} நிமிடங்களில் காலாவதியாகும். யாரிடமும் பகிர வேண்டாம்.',
    HI: '{code} आपका SCOMS लॉगिन कोड है। यह {minutes} मिनट में समाप्त हो जाएगा। इसे किसी के साथ साझा न करें।',
  },
  PASSWORD_RESET: {
    EN: '{code} is your SCOMS password reset code. It expires in {minutes} minutes. If you did not ask for it, ignore this message.',
    TA: '{code} - உங்கள் SCOMS கடவுச்சொல் மாற்றக் குறியீடு. {minutes} நிமிடங்களில் காலாவதியாகும். நீங்கள் கேட்கவில்லை எனில் புறக்கணிக்கவும்.',
    HI: '{code} आपका SCOMS पासवर्ड रीसेट कोड है। यह {minutes} मिनट में समाप्त हो जाएगा। यदि आपने इसका अनुरोध नहीं किया है, तो इसे अनदेखा करें।',
  },
  LOGIN_DETAILS: {
    EN: '{institution}: Your SCOMS {portal} login - ID: {loginId}, temporary password: {password} . You will set your own password when you log in. Do not share it.',
    TA: '{institution}: உங்கள் SCOMS உள்நுழைவு - ID: {loginId}, தற்காலிக கடவுச்சொல்: {password} . உள்நுழைந்ததும் உங்கள் சொந்த கடவுச்சொல்லை அமைப்பீர்கள். யாரிடமும் பகிர வேண்டாம்.',
    HI: '{institution}: आपका SCOMS लॉगिन - ID: {loginId}, अस्थायी पासवर्ड: {password} । लॉगिन करने पर आप अपना पासवर्ड बनाएंगे। इसे किसी के साथ साझा न करें।',
  },
  LOGIN_DETAILS_RESET: {
    EN: '{institution}: Your new SCOMS {portal} login - ID: {loginId}, temporary password: {password} . You will set your own password when you log in. Do not share it.',
    TA: '{institution}: உங்கள் புதிய SCOMS உள்நுழைவு - ID: {loginId}, தற்காலிக கடவுச்சொல்: {password} . உள்நுழைந்ததும் உங்கள் சொந்த கடவுச்சொல்லை அமைப்பீர்கள். யாரிடமும் பகிர வேண்டாம்.',
    HI: '{institution}: आपका नया SCOMS लॉगिन - ID: {loginId}, अस्थायी पासवर्ड: {password} । लॉगिन करने पर आप अपना पासवर्ड बनाएंगे। इसे किसी के साथ साझा न करें।',
  },
  ADMISSION_TEST: {
    EN: "{institution}: {name}'s admission {kind} is on {date} at {time}, {venue}. Please arrive 15 minutes early.",
    TA: '{institution}: {name} அவர்களின் சேர்க்கை {kind} {date} அன்று {time} மணிக்கு {venue} இல் நடைபெறும். 15 நிமிடங்கள் முன்னதாக வரவும்.',
    HI: '{institution}: {name} की प्रवेश {kind} {date} को {time} बजे {venue} में है। कृपया 15 मिनट पहले पहुँचें।',
  },
  KIND_TEST: { EN: 'test', TA: 'தேர்வு', HI: 'परीक्षा' },
  KIND_INTERVIEW: { EN: 'interview', TA: 'நேர்காணல்', HI: 'साक्षात्कार' },
};

const norm = (lang) => (LANGUAGES.includes(String(lang || '').toUpperCase()) ? String(lang).toUpperCase() : 'EN');

/** The text of one message in one language, {placeholders} filled in. */
const smsText = (key, lang, vars = {}) => {
  const t = T[key];
  if (!t) throw new Error(`Unknown SMS text ${key}`);
  return (t[norm(lang)] || t.EN).replace(/\{(\w+)\}/g, (m, k) => (vars[k] !== undefined && vars[k] !== null ? String(vars[k]) : m));
};

/** A date the way each language's SMS writes it: "28 Nov 2026" in English, "28-11-2026" in Tamil / Hindi. */
const smsDate = (d, lang) => {
  const date = new Date(d);
  if (norm(lang) === 'EN') return date.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' });
  const [y, m, day] = date.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }).split('-');
  return `${day}-${m}-${y}`;
};

// ------------------------------------------------------------------ which language
const schoolLanguage = async (db, institutionId) => {
  if (!institutionId) return 'EN';
  const s = await db.institutionSettings.findUnique({ where: { institutionId }, select: { smsLanguage: true } }).catch(() => null);
  return norm(s?.smsLanguage);
};

/** studentId → language, for many students of one institution (2 queries). */
const languagesForStudents = async (db, institutionId, studentIds) => {
  const ids = [...new Set((studentIds || []).filter(Boolean))];
  const fallback = await schoolLanguage(db, institutionId);
  const out = new Map(ids.map((id) => [id, fallback]));
  if (!ids.length) return out;
  const rows = await db.student.findMany({ where: { id: { in: ids }, smsLanguage: { not: null } }, select: { id: true, smsLanguage: true } });
  rows.forEach((r) => out.set(r.id, norm(r.smsLanguage)));
  return out;
};

const languageForStudent = async (db, institutionId, studentId) => (await languagesForStudents(db, institutionId, [studentId])).get(studentId) || 'EN';

/** A login's language: students / parents → their family's; everyone else → English. */
const languageForUser = async (db, user) => {
  if (!user?.institutionId || !['STUDENT', 'PARENT'].includes(user.role)) return 'EN';
  if (user.role === 'STUDENT') {
    const s = await db.student.findFirst({ where: { userId: user.id }, select: { id: true } });
    return s ? languageForStudent(db, user.institutionId, s.id) : schoolLanguage(db, user.institutionId);
  }
  const kids = await db.parentStudent.findMany({ where: { parent: { userId: user.id } }, select: { student: { select: { smsLanguage: true } } } });
  const chosen = kids.map((k) => k.student?.smsLanguage).find(Boolean);
  return chosen ? norm(chosen) : schoolLanguage(db, user.institutionId);
};

/** Sets a family's language (null = follow the school's default). */
const setStudentLanguage = async (db, institutionId, studentId, lang) => {
  const value = lang === null || lang === '' || lang === 'DEFAULT' ? null : String(lang).toUpperCase();
  if (value !== null && !LANGUAGES.includes(value)) {
    const { ValidationError } = require('../errors/customErrors');
    throw new ValidationError('Language must be English, Tamil or Hindi');
  }
  const r = await db.student.updateMany({ where: { id: studentId, institutionId }, data: { smsLanguage: value } });
  if (!r.count) {
    const { NotFoundError } = require('../errors/customErrors');
    throw new NotFoundError('Student not found');
  }
  return { studentId, smsLanguage: value, effective: value || await schoolLanguage(db, institutionId) };
};

/** Samples of each message in one language, for the settings screen. */
const samples = (lang) => ({
  ABSENT: smsText('ABSENT', lang, { name: 'Arun Kumar' }),
  FEE_REMINDER: smsText('FEE_REMINDER', lang, { institution: 'DPIS', name: 'Arun Kumar', amount: '₹5,000', when: smsText('FEE_WHEN_DUE', lang, { date: smsDate(new Date(), lang) }) }),
  LOGIN_OTP: smsText('LOGIN_OTP', lang, { code: '482913', minutes: 5 }),
});

module.exports = { LANGUAGES, LANGUAGE_LABEL, smsText, smsDate, schoolLanguage, languagesForStudents, languageForStudent, languageForUser, setStudentLanguage, samples, norm };
