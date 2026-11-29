# Staff App (`scoms-app-staff/`)

React Native CLI, TypeScript. Talks to the mobile gateway at
`/api/v1/mobile/staff` (see `docs/mobile-architecture.md`, `docs/mobile-api.md`).

## Navigation: App Module Access + role

`src/navigation/moduleRegistry.tsx` maps each Staff App module to its screen, icon and
the roles that screen serves. An entry shows when Super Admin's App Module Access
(`GET /app-modules`, `src/services/api/appModules.ts`) says the module is visible for this
user **and** the role is one the screen serves today. The first 3 visible tab-eligible
entries become bottom tabs; the rest go into More, grouped as Teaching / My Desk / My Work.

| Role | Tabs (everything visible) | More |
|---|---|---|
| Teacher | Home · Attendance · Homework · Exams · More | Leave Approvals, Study Materials, Timetable, My Leave, Exam Duties, Notices, Calendar, PTM Notes, Messages |
| HOD | Home · Attendance · Homework · Exams · More | Leave Approvals, Corrections, Study Materials, Timetable, My Leave, Exam Duties, Notices, Calendar, PTM Notes, Messages |
| Librarian / Transport / Hostel / Exam Admin / Placement | Home · *their desk* · Timetable · More | My Leave, Exam Duties, Notices, Calendar |
| Accountant | Home · Timetable · More | My Leave, Exam Duties, Notices, Calendar |
| Staff | Home · Timetable · More | Study Materials, My Leave, Exam Duties, Notices, Calendar, Messages |
| Principal, Vice Principal | Home · Leave Approvals · Corrections · More | My Leave, Exam Duties, Notices, Calendar, PTM Notes, Messages |

Messages and SMS start hidden until Super Admin turns them on.

### Collaboration modules

| Screen | API | Notes |
|---|---|---|
| PTM Notes | `GET/POST /parent-meetings`, `GET /parent-meetings/students` | Teacher, HOD, Principal, VP (ptm.manage). Only students of classes you teach; parents are notified and see it in Parent Corner. |
| Corrections | `GET /attendance-corrections`, `POST /attendance-corrections/:id/review` | HOD: only their department's sections; Principal / VP: the whole institution (`teachingScope.getCorrectionReviewSectionIds`, same rule as leave approvals). The Institute Admin portal still sees all. |
| Study Materials | `/materials`, `/materials/download-history`, `/materials/:id/downloads` | Share a web link (file uploads stay on the web portal); see who opened each item. |
| Exam Duties | `GET /exam-duties/mine` | Next-duty card, grouped by exam. |
| Messages | `/messages/students`, `/messages/conversation`, `POST /messages` | Students of classes you teach. An open chat polls every 15 s with `?after=<newest>` (only new rows), paused in the background. |

### Desk dashboards and lighter queries

- **Desk roles** (Librarian, Transport, Warden, Exam Admin, Placement) get their key numbers
  on Home from the same single summary request (`desk` section, counts only).
- **Hostel beds:** `GET /hostel/beds?status=vacant|occupied&q=&page=&limit=` filters and pages
  on the server; the app loads 50 at a time (infinite scroll). Without `?page` the response is
  the same array as before (web portal unchanged).
- **Searches** (library books / students, hostel students) wait until you pause typing
  (`src/hooks/useDebouncedValue.ts`) and are cached per query string.
- **Roster:** attendance % comes from a grouped count; the app now sends `subjectId`, so an
  elective's roster is only the students who chose it.

The "classes I teach" lookup behind messages and PTM is cached (`shared/academic/taughtSections.js`) and dropped whenever SubjectTeacherMapping changes.

More always ends with Notifications and Profile. If Super Admin hides a tab module, the
next one moves up (a Teacher without Attendance gets Homework · Exams · Timetable). The
Fee Desk is gone from the app: `/fee-desk` is closed for every staff role on the server.

- **Adding a module screen:** add its key to `src/navigation/moduleKeys.ts` (must exist in
  `shared/appModules/catalog.js` STAFF_APP), its screen name to `ModuleScreenName` in
  `types.ts`, and one entry to `MODULE_REGISTRY`. Its `roles` must be a subset of the
  catalog's roles for that module (`__tests__/moduleLayout.test.ts` checks this).
- **Refresh:** the module list re-loads when the app returns to the foreground, on
  dashboard pull-to-refresh, and whenever the gateway answers `403 APP_MODULE_HIDDEN`. A
  screen open at that moment shows `ModuleUnavailableView`.
- **Fallback:** if `/app-modules` can't be loaded, visibility falls back to
  `institution.enabledModules` from `/auth/me` (`LEGACY_REQUIRES`).
- **Quick actions** on the dashboard follow the same layout (`useOpenModule` opens a
  module whether it's a tab or in More).
- Permissions: `test/staffNavPermissionCoverage.test.js` checks every role has the
  permissions its screens call.

## Visual system

`src/constants/theme.ts`: teal brand (different from the student app's indigo), one
`moduleColors` accent per module (dashboard tiles, quick access, More icons), `shadow()`
elevation, `ROLE_LABELS`. Shared pieces in `src/components/`: `Button` (primary /
secondary / danger, optional icon), `Card`, `TextField` (icon, password reveal),
`Avatar`, `StatTile`, `IconTile`, `Chip` (+ `statusTone()`), `SectionHeader`,
`DateStrip` (tap-a-day date picker, no native dependency), `EmptyView`, `ErrorView`.
Dates: `src/utils/dates.ts` — local-time only (never `toISOString()` for a calendar day).

- **Dashboard:** teal hero (greeting, name, role badge, bell with unread count), tappable
  stat tiles, "In progress / Up next" card, today's timeline, quick-access grid built from
  the module layout.
- **Attendance:** P / A / OD buttons per student, live counts, All P / All A, search,
  low-attendance (< 75%) highlight, confirm before submit, Android back returns to the
  class list.
- **Leave / Homework:** chips + `DateStrip` + day counter instead of typed dates.

## Modules (`src/modules/<name>/`)

Every module follows `screens/` + `services/` (RN side); the corresponding backend
addition (when there is one) follows `routes.js`/`controller.js`/`service.js` in
`scoms-app-backend/src/modules/<name>/` — see `docs/mobile-architecture.md` §3.

| Module | What it does | Key backend calls |
|---|---|---|
| `dashboard` | Today's classes, homework set, leave status, notifications, quick actions | aggregates below |
| `attendance` | Pick assigned class → today's roster → mark present/absent → submit | `/attendance/my-classes`, `/attendance/roster`, `/attendance/mark` |
| `homework` | List of assignments set by this teacher | `GET /assignments` |
| `examination` | Pick exam duty → enter marks → **Save** only (see below) | `/exams/my-schedules`, `/exam-schedules/:id/roster`, `/exam-schedules/:id/marks` |
| `library` | Issue/return books, search students/books, collect fines | `/library/*` |
| `transport` | Today's vehicle trip log, mark trip complete | `/transport/trips*` |
| `feeDesk` | Pending fees list, record an offline (cash) payment | `/fee-desk/pending`, `/fee-desk/collect` |
| `hostel` | Beds list, allocate (search student → assign) / vacate | `/hostel/beds*`, `/hostel/students` |
| `examSetup` | Exams list (read-only), create new exam with academic-year/type picker | `/exam-setup/exams`, `/exam-setup/academic-years` |
| `placement` | Job postings list, create posting, close posting | `/postings*` |
| `leave` | Leave history + apply | `/leave*` |
| `notifications` | List, mark read, device-token register/unregister | `/notifications*` |
| `profile` | Read-only profile + logout | derived from `/auth/me` |

## Why Examination has no "Publish" button

Publishing results (`RESULTS_PUBLISH`) is a Principal/Vice Principal/Exam Admin
action, not a Teacher/HOD one — only Teacher/HOD reach this screen, and they only
have `MARKS_ENTER`. See `docs/mobile-architecture.md`'s RBAC-review note and
`test/staffNavPermissionCoverage.test.js`. If a future mobile screen for
Principal/VP/Exam Admin needs to publish, it'll need its own institution-wide exam
list — `/exams/my-schedules` won't work for them since it's scoped to
`SubjectTeacherMapping` (i.e. subjects that staff member actually teaches).

## Known gaps

- Hostel bed allocation and Exam Setup's create-exam form both needed a small new
  backend lookup endpoint (`GET /hostel/students`, `GET /exam-setup/academic-years`)
  that didn't exist before this mobile work — added additively, web unaffected. See
  `docs/mobile-architecture.md` §1 and `docs/mobile-api.md`.
- HOD lacks `LEAVE_APPLY` in the real permission matrix — the Leave screen's list
  view still works, but "Apply Leave" will 403 for HOD specifically. Flagged as a
  policy question, not patched.

## Config

`src/constants/config.ts` — same `API_BASE_URL` pattern as the student app, pointed
at `/api/v1/mobile/staff`. See `docs/deployment.md`.


## Added modules (Batch A): My Attendance, Events & Clubs, Research

| Module | Roles | Screen | API | Notes |
|---|---|---|---|---|
| My Attendance | all staff | Month calendar with present / late / absent / leave days, punctuality %, tap a day for check-in / out | `GET /attendance/self?year=&month=` | `month` is **0-based** (0 = January); a bad month or year is a 400. Finished months are cached longer than the current one. |
| Events & Clubs | all staff | Events (upcoming first, then recent), registrations per event, clubs tab | `GET /events?window=recent`, `GET /events/:id/registrations`, `POST /events/:id/attendance`, `GET /clubs` | `window=recent` = from 120 days ago onward (the web portal still gets every event). Marking attendance needs `events.manage` (Teacher, HOD); other roles see who registered and who attended, read-only. Only the students whose mark changed are sent, as two bulk updates. |
| Research & Publications | Teacher, HOD | Own publications: add, edit, delete, open link | `GET/POST /research`, `PATCH/DELETE /research/:id` | Limits: title 300, venue 200, link 300, co-authors 300, summary 1000. Dates must exist (no 30 Feb). A link is only opened if it is `http(s)://` or a DOI; `javascript:`, `file:`, `data:` and similar are refused by the server. |

`AuthUser.permissions` (from `GET /auth/me`) lets a screen hide an action the role cannot use instead of letting the server refuse it.


## Added modules (Batch B): Counselling Appointments, Student Achievements, Scholarship Approvals

| Module | Roles | Screen | API | Notes |
|---|---|---|---|---|
| Counselling Appointments | Teacher, HOD, Principal, VP | Requests booked with me: "Needs your answer", Approved, Earlier | `GET /appointments`, `PATCH /appointments/:id` | **Teachers were missing from this module and lacked `appointments.manage`**, although students book with their class teachers — both fixed. Only requests booked with the signed-in person are listed / answerable. Steps: pending → approved or declined; approved → done or cancelled; finished ones are final; answering the same way twice is a no-op. The student and linked parents are notified. |
| Student Achievements | Teacher, HOD | List (paged, 30) + "Record an achievement" with a student picker | `GET/POST /achievements`, `GET /achievements/students?search=` | Only for students of classes the person teaches. Date typed as DD-MM-YYYY, a real day, never in the future. Title ≤ 150, details ≤ 500. The student is notified. |
| Scholarship Approvals | Teacher, HOD (class teachers) | Pending / Approved / Rejected, with the fee position of each | `GET /scholarship-approvals?status=`, `POST /scholarship-approvals/:id/review` | Only the student's **class teacher** decides (the server enforces it; anyone else sees an explanation). Approving takes the amount off the fee at once, so the app asks first; rejecting needs a reason (≤ 500) shown to the student. |

**Student picker** (`src/components/StudentPicker.tsx`): type a name or roll number, tap the match. One small server search (`searchMyStudents`: only the staff member's classes, at most 30), debounced, cached per search text. Reused by the Lab Equipment screen.

**Navigation typing:** with ~30 screens TypeScript can no longer resolve `navigate()` for a union of screen names. `src/navigation/looseNavigation.ts` is the one place that casts; only names from the typed registry go through it.


## Added modules (Batch C): SMS to Parents, Question Bank & Paper Generator, Photo Gallery

| Module | Roles | Screen | API | Notes |
|---|---|---|---|---|
| SMS to Parents | Teacher, HOD | Send (whole class or one parent) and History | `GET /sms/sections`, `GET /sms/preview?sectionId=`, `POST /sms/broadcast`, `GET /sms/parent-contacts?sectionId=`, `POST /sms/send-to-parent`, `GET /sms/history` | **Hidden by default** (it spends the school's SMS credits). Before a class broadcast the app shows how many SMS it will send, how many students have no number, and how many are left today; sending asks for confirmation. One SMS per phone number (brothers and sisters share a parent). Limit per person per day: `STAFF_SMS_DAILY_LIMIT` (default 300), checked **before** sending — a broadcast that would go over is refused whole. A message is at most 320 characters (2 SMS parts). **A single-parent SMS only goes to a number on file for that student** — the phone used to be taken from the request, so any number could be messaged. Principal / VP are not offered it: SMS is limited to classes you are assigned to, and they have none. |
| Question Bank & Paper | Teacher, HOD | Questions (search, filter, add, tap for the answer) and Make a paper | `GET /questions?page=&q=`, `GET /questions/my-subjects`, `POST /questions`, `POST /questions/generate-paper` | Works from the subjects you are assigned to teach — so the **Exam Admin is not offered it** (they teach none). The app creates multiple-choice (the answer is the exact option text, as on the web), true / false and short-answer questions. A paper is a **random draw** of the asked-for number of easy / medium / hard questions (not the first N), with `shortfall` when the bank has fewer; it is shared as plain text, with or without answers. HOD gained `questions.generate_paper`. |
| Photo Gallery | Teacher, HOD, Principal, VP | Albums grid, album photo grid (paged), full-screen view, add photos | `GET /gallery/albums`, `GET /gallery/albums/:id/photos?page=`, `POST /gallery/albums/:id/photos` | Add photos to an existing album: take one or pick up to 5; they are shrunk to 1600 px on the phone and uploaded one at a time with progress (anything that fails stays to retry). Covers and photos are links, not inline images. The server accepts **PNG, JPEG and WebP only** (an SVG can carry script). Needs `react-native-image-picker` — see below. |

### Camera and photo picker (native change)

`react-native-image-picker` is a new native dependency, so the app must be **rebuilt** (`npx react-native run-android` / a new release build); a JS reload is not enough.

- Android: the `CAMERA` permission and an optional `android.hardware.camera` feature are in `AndroidManifest.xml`; choosing from the gallery uses the system photo picker and needs no permission. The camera permission is requested when "Take a photo" is first used.
- iOS: `NSCameraUsageDescription` and `NSPhotoLibraryUsageDescription` are in `Info.plist` (and `NSLocationWhenInUseUsageDescription`, which was empty — Apple rejects an empty one — now explains the bus-trip location sharing). Run `pod install` in `ios/` on a Mac.


## Added modules (Batch D): Lab Equipment, Expense Logging

| Module | Roles | Screen | API | Notes |
|---|---|---|---|---|
| Lab Equipment | Teacher, HOD | Equipment (search, stock, calibration, issue) and Issued (still out / returned) | `GET/POST /lab/assets`, `GET /lab/students?search=`, `GET /lab/issues?status=out|returned`, `POST /lab/issue`, `PATCH /lab/issues/:id/return` | **Stock is real:** each item shows "3 of 5 free" (quantity minus what is still out), and you cannot issue more than is free. Only lab gear can be issued (the whole school's assets used to be issuable), never damaged or disposed items, and only to students of classes you teach (the shared student picker). A return is recorded once. Calibration shows overdue (red) / due within 30 days (amber). A duplicate asset tag is a clear message. |
| Expense Logging | Accountant | Totals by status, filterable list, "Log an expense" | `GET /expenses?status=&page=`, `GET /expenses/summary`, `POST /expenses`, `DELETE /expenses/:id` | **It is the Accountant's bottom tab** (their desk). The amount must be a real positive number with at most 2 decimals (letters used to slip through), the date must exist and not be in the future, and an unknown status / category is a 400, not a database error. The summary is one grouped query. **Delete is only on your own entry while it is still pending** (it used to be any pending entry); the server repeats the check inside the delete, so an expense approved a moment ago is not erased. Approving, rejecting and paying stay with the school office (Institute Admin). No receipt photo or vendor picker yet. |

## All 30 staff modules now have a screen

Teaching: Attendance (+ corrections), Homework, Exams, Study Materials, Student Leave, Students at Risk, Scholarship Approvals, Question Bank, Timetable · Communication: Notices, Calendar, Events & Clubs, PTM Notes, SMS, Photo Gallery, Messages · Student life: Achievements, Appointments · Desks: Library, Transport, Hostel, Exam Setup, Placement, Lab, Expenses, Research, Bus Driver · My work: My Leave, My Attendance, Exam Duties.

Roles are the intersection of the catalog and what the server lets the role do (see `moduleRegistry.tsx` and `test/staffNavPermissionCoverage.test.js`, which now lists every added module's permissions per role). The Exam Admin is not offered the Question Bank, and the Principal / VP are not offered SMS, because both work from classes or subjects you are assigned to teach.
