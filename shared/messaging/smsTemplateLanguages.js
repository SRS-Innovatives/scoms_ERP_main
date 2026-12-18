/**
 * Ready-made SMS templates in Tamil and Hindi — the parent templates of systemSmsTemplates.js (SCHOOL_* and
 * CLASS_*). The Super Admin's PLATFORM_* notices go to school offices and stay English.
 *
 * Each translation keeps the same {{name}}, {{school}} and [blanks] as the English text, so the sender fills
 * each blank once and every family gets the message in their own language:
 *
 *   language 'FAMILY'  each parent in their family's SMS language (Student.smsLanguage, else the school's
 *                      default — shared/sms/smsLanguage.js); staff / applicants: the school's default / English
 *   'EN' | 'TA' | 'HI' everyone the same
 *
 * The portals send { category, blanks: { date: '…', … }, language } instead of a finished text; the server
 * builds each message (render) and the credit estimate (estimate). Tamil / Hindi go as Unicode SMS
 * (70 characters a part), so one usually costs 2–3 credits — the estimate says so before sending.
 *
 * Written for DLT later: each language version is registered as its own template ([blank] → {#var#}).
 */
const { TEMPLATES, withSchool, blanksIn } = require('./systemSmsTemplates');
const { ValidationError } = require('../errors/customErrors');

const TRANSLATIONS = {
  // ---- school notices
  SCHOOL_HOLIDAY: {
    TA: 'அன்புள்ள பெற்றோருக்கு, [occasion] காரணமாக [date] அன்று பள்ளி விடுமுறை. [reopening date] அன்று வகுப்புகள் மீண்டும் தொடங்கும். - {{school}}',
    HI: 'प्रिय अभिभावक, [occasion] के कारण [date] को विद्यालय बंद रहेगा। कक्षाएँ [reopening date] से फिर शुरू होंगी। - {{school}}',
  },
  SCHOOL_CLOSED: {
    TA: 'அன்புள்ள பெற்றோருக்கு, [reason] காரணமாக [date] அன்று பள்ளி மூடப்பட்டிருக்கும். உங்கள் பிள்ளையை வீட்டில் பாதுகாப்பாக வைத்திருக்கவும். - {{school}}',
    HI: 'प्रिय अभिभावक, [reason] के कारण [date] को विद्यालय बंद रहेगा। कृपया अपने बच्चे को घर पर सुरक्षित रखें। - {{school}}',
  },
  SCHOOL_REOPENING: {
    TA: 'அன்புள்ள பெற்றோருக்கு, [date] அன்று [time] மணிக்கு பள்ளி மீண்டும் திறக்கப்படும். உங்கள் பிள்ளையை சீருடை மற்றும் புத்தகங்களுடன் அனுப்பவும். - {{school}}',
    HI: 'प्रिय अभिभावक, विद्यालय [date] को [time] बजे फिर खुलेगा। कृपया अपने बच्चे को उचित वर्दी और किताबों के साथ भेजें। - {{school}}',
  },
  SCHOOL_FEE_DUE: {
    TA: 'அன்புள்ள பெற்றோருக்கு, {{name}} அவர்களின் [term] கட்டணம் [date] அன்று செலுத்த வேண்டும். தாமதக் கட்டணத்தைத் தவிர்க்க உரிய நேரத்தில் செலுத்தவும். - {{school}}',
    HI: 'प्रिय अभिभावक, {{name}} की [term] फीस [date] तक देय है। विलंब शुल्क से बचने के लिए समय पर भुगतान करें। - {{school}}',
  },
  SCHOOL_FEE_OVERDUE: {
    TA: 'அன்புள்ள பெற்றோருக்கு, {{name}} அவர்களின் [term] கட்டணம் நிலுவையில் உள்ளது. விரைவில் செலுத்தவும் அல்லது பள்ளி அலுவலகத்தைத் தொடர்பு கொள்ளவும். - {{school}}',
    HI: 'प्रिय अभिभावक, {{name}} की [term] फीस बकाया है। कृपया जल्द भुगतान करें या विद्यालय कार्यालय से संपर्क करें। - {{school}}',
  },
  SCHOOL_EXAM_TIMETABLE: {
    TA: 'அன்புள்ள பெற்றோருக்கு, [exam name] தேர்வுகள் [date] அன்று தொடங்குகின்றன. கால அட்டவணை SCOMS செயலியில் உள்ளது. உங்கள் பிள்ளை தயாராக உதவவும். - {{school}}',
    HI: 'प्रिय अभिभावक, [exam name] परीक्षाएँ [date] से शुरू होंगी। समय-सारणी SCOMS ऐप में है। कृपया अपने बच्चे की तैयारी में मदद करें। - {{school}}',
  },
  SCHOOL_RESULTS: {
    TA: 'அன்புள்ள பெற்றோருக்கு, [exam name] தேர்வு முடிவுகள் வெளியிடப்பட்டுள்ளன. மதிப்பெண் அட்டையை SCOMS செயலியில் பார்க்கவும். - {{school}}',
    HI: 'प्रिय अभिभावक, [exam name] के परिणाम घोषित हो गए हैं। रिपोर्ट कार्ड SCOMS ऐप में देखें। - {{school}}',
  },
  SCHOOL_PTM: {
    TA: 'அன்புள்ள பெற்றோருக்கு, பெற்றோர்-ஆசிரியர் சந்திப்பு [date] அன்று [time] முதல் நடைபெறும். தவறாமல் கலந்து கொள்ளவும். - {{school}}',
    HI: 'प्रिय अभिभावक, अभिभावक-शिक्षक बैठक [date] को [time] से है। आपकी उपस्थिति अपेक्षित है। - {{school}}',
  },
  SCHOOL_EVENT: {
    TA: 'அன்புள்ள பெற்றோருக்கு, [date] அன்று [time] மணிக்கு [venue] இல் நடைபெறும் எங்கள் [event] நிகழ்ச்சிக்கு உங்களை அன்புடன் அழைக்கிறோம். - {{school}}',
    HI: 'प्रिय अभिभावक, [date] को [time] बजे [venue] में हमारे [event] में आप सादर आमंत्रित हैं। - {{school}}',
  },
  SCHOOL_TRANSPORT_CHANGE: {
    TA: 'அன்புள்ள பெற்றோருக்கு, [date] முதல் [route] வழித்தடப் பள்ளிப் பேருந்தில் மாற்றம்: [change]. புதிய நேரத்தைக் கவனிக்கவும். - {{school}}',
    HI: 'प्रिय अभिभावक, [date] से [route] मार्ग की स्कूल बस में बदलाव: [change]। कृपया नया समय नोट करें। - {{school}}',
  },
  SCHOOL_ADMISSION_OPEN: {
    TA: '{{school}} இல் [academic year] ஆண்டுக்கான சேர்க்கை தொடங்கியுள்ளது. விவரங்களுக்கு பள்ளி அலுவலகத்திற்கு வரவும் அல்லது [phone] எண்ணை அழைக்கவும்.',
    HI: '{{school}} में [academic year] के लिए प्रवेश शुरू हैं। जानकारी के लिए विद्यालय कार्यालय आएँ या [phone] पर कॉल करें।',
  },
  SCHOOL_UNIFORM_DAY: {
    TA: 'அன்புள்ள பெற்றோருக்கு, [date] அன்று உங்கள் பிள்ளை [uniform] மற்றும் அடையாள அட்டையுடன் வருவதை உறுதி செய்யவும். - {{school}}',
    HI: 'प्रिय अभिभावक, कृपया सुनिश्चित करें कि [date] को आपका बच्चा [uniform] और पहचान पत्र के साथ आए। - {{school}}',
  },

  // ---- class messages
  CLASS_HOMEWORK_PENDING: {
    TA: 'அன்புள்ள பெற்றோருக்கு, {{name}} [subject] வீட்டுப்பாடத்தைச் சமர்ப்பிக்கவில்லை. [date] க்குள் முடிப்பதை உறுதி செய்யவும். - {{school}}',
    HI: 'प्रिय अभिभावक, {{name}} ने [subject] का गृहकार्य जमा नहीं किया है। कृपया [date] तक पूरा करवाएँ। - {{school}}',
  },
  CLASS_TEST_TOMORROW: {
    TA: 'அன்புள்ள பெற்றோருக்கு, [date] அன்று [topic] பற்றிய [subject] வகுப்புத் தேர்வு உள்ளது. {{name}} படிக்க உதவவும். - {{school}}',
    HI: 'प्रिय अभिभावक, [date] को [topic] पर [subject] की कक्षा परीक्षा है। कृपया {{name}} को दोहराने में मदद करें। - {{school}}',
  },
  CLASS_ABSENT_CALL: {
    TA: 'அன்புள்ள பெற்றோருக்கு, {{name}} [date] அன்று பள்ளிக்கு வரவில்லை. காரணத்தை வகுப்பு ஆசிரியரிடம் தெரிவிக்கவும். - {{school}}',
    HI: 'प्रिय अभिभावक, {{name}} [date] को अनुपस्थित थे। कृपया कारण कक्षा शिक्षक को बताएँ। - {{school}}',
  },
  CLASS_PTM_TEACHER: {
    TA: 'அன்புள்ள பெற்றோருக்கு, {{name}} பற்றி வகுப்பு ஆசிரியர் உங்களை [date] அன்று [time] மணிக்குச் சந்திக்க விரும்புகிறார். உறுதிப்படுத்தவும். - {{school}}',
    HI: 'प्रिय अभिभावक, कक्षा शिक्षक {{name}} के बारे में आपसे [date] को [time] बजे मिलना चाहते हैं। कृपया पुष्टि करें। - {{school}}',
  },
  CLASS_TRIP_CONSENT: {
    TA: 'அன்புள்ள பெற்றோருக்கு, [date] அன்று [place] க்கு கல்விச் சுற்றுலா உள்ளது. கையொப்பமிட்ட ஒப்புதல் படிவம் மற்றும் [amount] ஐ [last date] க்குள் அனுப்பவும். - {{school}}',
    HI: 'प्रिय अभिभावक, [date] को [place] की शैक्षिक यात्रा है। कृपया हस्ताक्षरित सहमति पत्र और [amount] [last date] तक भेजें। - {{school}}',
  },
  CLASS_PROJECT_DUE: {
    TA: 'அன்புள்ள பெற்றோருக்கு, {{name}} அவர்களின் [subject] திட்டப்பணி [date] அன்று சமர்ப்பிக்க வேண்டும். உரிய நேரத்தில் முடிக்க வழிகாட்டவும். - {{school}}',
    HI: 'प्रिय अभिभावक, {{name}} का [subject] प्रोजेक्ट [date] तक जमा करना है। कृपया समय पर पूरा करने में मार्गदर्शन करें। - {{school}}',
  },
  CLASS_APPRECIATION: {
    TA: 'அன்புள்ள பெற்றோருக்கு, {{name}} [activity] இல் மிகச் சிறப்பாகச் செய்துள்ளார் என்பதை மகிழ்ச்சியுடன் தெரிவிக்கிறோம். தொடர்ந்து ஊக்கப்படுத்துங்கள்! - {{school}}',
    HI: 'प्रिय अभिभावक, हमें बताते हुए खुशी है कि {{name}} ने [activity] में बहुत अच्छा प्रदर्शन किया। प्रोत्साहित करते रहें! - {{school}}',
  },
  CLASS_LATE_ARRIVAL: {
    TA: 'அன்புள்ள பெற்றோருக்கு, {{name}} [date] அன்று பள்ளிக்குத் தாமதமாக வந்தார். பள்ளி [time] மணிக்குத் தொடங்குகிறது. நேரம் தவறாமையை உறுதி செய்யவும். - {{school}}',
    HI: 'प्रिय अभिभावक, {{name}} [date] को विद्यालय देर से आए। विद्यालय [time] बजे शुरू होता है। कृपया समय का पालन सुनिश्चित करें। - {{school}}',
  },
  CLASS_MATERIALS: {
    TA: 'அன்புள்ள பெற்றோருக்கு, [subject / activity] க்காக [date] அன்று {{name}} உடன் [items] அனுப்பவும். - {{school}}',
    HI: 'प्रिय अभिभावक, कृपया [date] को [subject / activity] के लिए {{name}} के साथ [items] भेजें। - {{school}}',
  },
  CLASS_MEETING_REQUEST: {
    TA: 'அன்புள்ள பெற்றோருக்கு, {{name}} பற்றி [time] நேரத்தில் வகுப்பு ஆசிரியரை [phone] எண்ணில் அழைக்கவும். - {{school}}',
    HI: 'प्रिय अभिभावक, कृपया {{name}} के संबंध में [time] के बीच कक्षा शिक्षक को [phone] पर कॉल करें। - {{school}}',
  },
};

const LANGS = ['EN', 'TA', 'HI'];
const CHOICES = ['FAMILY', ...LANGS];
const MAX_BLANK = 80;

/** a built-in template's three texts → { category, title, EN, TA?, HI?, blanks: ['date', …] } | null */
const templateFor = (category) => {
  const t = TEMPLATES.find((x) => x.category === category);
  if (!t) return null;
  return {
    category: t.category,
    title: t.title,
    EN: t.body,
    ...(TRANSLATIONS[category] || {}),
    blanks: [...new Set(blanksIn(t.body).map((b) => b.slice(1, -1)))],
  };
};

/** the translations a template list shows (for its preview) — {{school}} filled in; null for a school's own template */
const translationsOf = (category, school) => {
  const tr = TRANSLATIONS[category];
  return tr ? { TA: withSchool(tr.TA, school), HI: withSchool(tr.HI, school) } : null;
};

/** fills the [blanks] (and {{school}}); {{name}} is left for each recipient */
const fill = (text, blanks, school) => withSchool(text, school).replace(/\[([^\]\n]{1,40})\]/g, (m, k) => (blanks[k] !== undefined ? blanks[k] : m));

/**
 * Reads a template send request { category, blanks, language } and checks it.
 * portal ADMIN may use SCHOOL_ / CLASS_; STAFF only CLASS_. → { tpl, blanks, language }
 */
const readTemplateRequest = (raw, { portal }) => {
  const category = String(raw?.category || '');
  const allowed = portal === 'STAFF' ? ['CLASS_'] : ['SCHOOL_', 'CLASS_'];
  const tpl = allowed.some((p) => category.startsWith(p)) ? templateFor(category) : null;
  if (!tpl) throw new ValidationError('Choose one of the ready-made templates');
  const language = CHOICES.includes(String(raw.language || 'FAMILY').toUpperCase()) ? String(raw.language || 'FAMILY').toUpperCase() : null;
  if (!language) throw new ValidationError('Language must be each family’s own, English, Tamil or Hindi');
  const blanks = {};
  const missing = [];
  for (const b of tpl.blanks) {
    const v = String(raw.blanks?.[b] ?? '').replace(/\s+/g, ' ').trim();
    if (!v) { missing.push(`[${b}]`); continue; }
    if (v.length > MAX_BLANK) throw new ValidationError(`[${b}] can be at most ${MAX_BLANK} characters`);
    if (/[[\]{}]/.test(v)) throw new ValidationError(`[${b}] cannot contain brackets`);
    blanks[b] = v;
  }
  if (missing.length) throw new ValidationError(`Fill in ${missing.join(', ')} before sending`);
  return { tpl, blanks, language };
};

/** the message in one language, blanks + school filled ({{name}} left) — English if there is no translation */
const render = ({ tpl, blanks }, lang, school) => fill(tpl[lang] || tpl.EN, blanks, school);

/**
 * Each recipient's language. recipients: [{ studentId? }] — a student's family language; without a student
 * (staff, applicants) the school's default for applicants (`useSchoolDefault`) or English.
 * One query for all the students (languagesForStudents). → (recipient) => 'EN' | 'TA' | 'HI'
 */
const languagePicker = async (db, institutionId, request, studentIds, { noStudent = 'EN' } = {}) => {
  if (request.language !== 'FAMILY') return () => request.language;
  const { languagesForStudents, schoolLanguage } = require('../sms/smsLanguage');
  const byStudent = await languagesForStudents(db, institutionId, studentIds);
  const fallback = noStudent === 'SCHOOL' ? await schoolLanguage(db, institutionId) : 'EN';
  return (studentId) => (studentId && byStudent.get(studentId)) || fallback;
};

/**
 * Credits before sending: [{ lang, text }] one per recipient (text already personalised) →
 * { recipients, credits, byLanguage: { EN: { people, credits }, … }, sample: { EN: text, … } }
 */
const estimate = (messages) => {
  const { smsParts } = require('../utils/notifications');
  const byLanguage = {};
  const sample = {};
  let credits = 0;
  for (const { lang, text } of messages) {
    const parts = smsParts(text);
    byLanguage[lang] = byLanguage[lang] || { people: 0, credits: 0 };
    byLanguage[lang].people += 1;
    byLanguage[lang].credits += parts;
    credits += parts;
    if (!sample[lang]) sample[lang] = text;
  }
  return { recipients: messages.length, credits, byLanguage, sample };
};

module.exports = { TRANSLATIONS, LANGS, CHOICES, templateFor, translationsOf, fill, readTemplateRequest, render, languagePicker, estimate };
