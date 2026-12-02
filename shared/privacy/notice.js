/**
 * The privacy notice students and parents accept (DPDP Act 2023). Changing the text? Raise NOTICE_VERSION —
 * everyone is then asked to accept the new version at their next login.
 *
 * The SCHOOL is the "data fiduciary" for its students' data; SCOMS processes it on the school's behalf.
 * Retention periods here must match shared/privacy/retention.js DEFAULTS (and Super Admin's settings).
 */
const NOTICE_VERSION = '2026-12-01';

const NOTICE = {
  version: NOTICE_VERSION,
  title: 'How your school uses your personal data',
  intro: 'Your school uses SCOMS to run admissions, classes, attendance, exams, fees, transport and communication. Before you continue, please read how your information is used and protected.',
  sections: [
    {
      heading: 'What is collected',
      points: [
        'Student and parent details given at admission: names, date of birth, contact numbers, address, and — where the school needs them — Aadhaar, religion / community, bank account (for scholarships), health conditions and family income.',
        'School records: attendance, homework, marks and results, fees and receipts, leave requests, discipline and counselling notes, documents you or the school upload.',
        'When you use the app or portal: login times, notifications, and — only on the school bus driver\'s phone during a trip — the bus location.',
      ],
    },
    {
      heading: 'Why it is used',
      points: [
        'Only to provide the school\'s services: teaching and assessment, attendance, fees, transport, scholarships, certificates, and messages from the school (in the app, by SMS — in English, Tamil or Hindi as you choose — or by email).',
        'Never sold, never used for advertising.',
      ],
    },
    {
      heading: 'Who can see it',
      points: [
        'Authorised school staff, only what their role needs. Teachers do not see fee details. Aadhaar, bank and similar details are shown masked; showing them in full is recorded.',
        'Service providers working for the school: hosting, SMS, notifications and the school\'s payment gateway (Razorpay, PhonePe or Paytm — card / UPI details go only to the gateway, never to SCOMS).',
      ],
    },
    {
      heading: 'How it is protected',
      points: [
        'All connections are encrypted. Aadhaar, bank, health, community, income and uploaded documents are stored encrypted. Passwords are never stored readable. Accounts lock after repeated wrong passwords.',
      ],
    },
    {
      heading: 'How long it is kept',
      points: [
        'While the student studies at the school. After a student leaves, sensitive details (documents, health, discipline and counselling notes, Aadhaar, bank, community, income, contact details) are removed after 7 years. The school keeps the admission register, marks and fee records as the law requires (for transfer certificates, marksheets and accounts).',
        'Login and activity records: 2 years. SMS / email records: 1 year. Bus location: 30 days.',
      ],
    },
    {
      heading: 'Your rights',
      points: [
        'Download a copy of your data (Settings → Your data).',
        'Ask the school to correct or delete information (Settings → Your data). The school answers within 30 days.',
        'Switch off SMS / WhatsApp messages you do not want (Settings → Notifications).',
        'Questions or complaints: contact your school office. If not resolved, you may approach the Data Protection Board of India.',
      ],
    },
    {
      heading: 'Children',
      points: [
        'For students under 18, the parent or guardian gives this consent for their child.',
      ],
    },
  ],
};

module.exports = { NOTICE_VERSION, NOTICE };
