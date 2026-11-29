# Data privacy in SCOMS — DPDP Act 2023

India's **Digital Personal Data Protection Act, 2023** applies to every school and college using SCOMS. The
**school is the data fiduciary** (it decides why student data is used); **SCOMS processes the data on the school's
behalf**. Children's data (under 18) needs a parent's consent.

## What the platform does

| Requirement | In SCOMS |
|---|---|
| Notice & consent | Students and parents read and accept the privacy notice at first login, in the web portal and the app (`shared/privacy/notice.js`). A new notice version asks everyone again. The school can record a parent's **signed consent form** at admission (checkbox on the admission form). Every consent is stored with the version, time and device. |
| Children | The parent's acceptance covers their children; the student is also shown the notice. |
| Purpose limitation | Data is used only for the school's services; no advertising, no selling. |
| Security safeguards | HTTPS; Aadhaar, bank, PAN, community, health, income, discipline / counselling notes and uploaded documents **encrypted at rest** (`FIELD_ENCRYPTION_KEY`); masked on screen, full view only with permission and **logged**; account lock after wrong passwords; login codes for admins; idle sign-out; audit log. |
| Right to access | Student portal → Settings → **Your data → Download my data** (one file with everything held). Logged as `DATA_EXPORT`. |
| Right to correction / erasure | Student portal → Settings → **Your data** → request. The Institute Admin answers in **Student Management → Privacy Requests** within **30 days**; overdue requests are highlighted; the family is notified. |
| Retention | Super Admin → Security Center → **Data Retention** (see below). |
| Breach notification | [breach-response.md](breach-response.md) |
| Grievance | The school office first; then the Data Protection Board of India. |

## Retention (defaults — Super Admin can change)

| Data | Kept | Then |
|---|---|---|
| Current students | while studying | — |
| Former students (completed exit) | 7 years after leaving | documents, health, discipline, counselling and early-warning records **deleted**; Aadhaar, bank, community, income, medical and contact details **cleared**; logins switched off (the parent's too, if no other child is still at a school). **Kept** (required by law): name, admission number, date of birth, class, marks, fee records — so transfer certificates, marksheets and accounts can still be issued. Students in the alumni network are not touched. |
| Activity / login records | 2 years | deleted |
| SMS / email / WhatsApp logs | 1 year | deleted |
| Bus GPS positions | 30 days | deleted |
| Expired login / reset codes | 30 days | deleted |

The nightly run (after 2 AM IST) **only previews** until Super Admin ticks **"Apply automatically"** — take a database
backup and check the preview first. Each applied run is written to the audit log (`RETENTION_APPLIED`).

## Who does what

| Role | Task |
|---|---|
| Super Admin (SCOMS) | encryption key, retention settings, security settings, breach response lead |
| Institute Admin (school) | answer privacy requests within 30 days; record signed consent forms at admission; tell families about the notice |
| Developers | never copy production data to laptops; never log personal data; raise `NOTICE_VERSION` when the notice text changes |

## Still to do outside the software

- Name a **contact person for privacy** at SCOMS and at each school, and put their contact in the notice / website.
- Have a lawyer review the notice text (`shared/privacy/notice.js`) — and translate it into Tamil / Hindi if families need it.
- Sign a **data processing agreement** with each school (SCOMS as processor).
