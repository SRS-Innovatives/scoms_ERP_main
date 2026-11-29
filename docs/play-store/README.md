# Publishing the SCOMS apps — step by step

Two Android apps:

| App | Package (cannot change after publishing) | Who uses it |
|---|---|---|
| **SCOMS Staff** | `com.scomsstaff` | teachers, office staff, bus drivers |
| **SCOMS Student** | `com.scomsstudent` | students and parents |

## Already done (in the code)

- **Release signing keys** — one per app, in `E:\scoms-signing\` (outside the project, never in git).
  The build reads them through `scoms-app-*/android/keystore.properties` (git-ignored).
- **Release builds** — `android/app/build.gradle` signs release builds with those keys; version `1.0.0` (versionCode 1).
  App names on the phone: "SCOMS Staff", "SCOMS Student".
- **Push notifications in the apps** — registration, tap-to-open the right screen, banner while the app is open,
  "Send me a test notification" (Notifications screen). Real pushes start after the Firebase steps below.
- **Login code (OTP) and "set your own password"** in both apps, following the same switch as each web portal.

## 1. Back up the signing keys — before anything else

Copy the whole folder **`E:\scoms-signing\`** (4 files) to **two** safe places, e.g. a USB drive kept in the office and a
private cloud folder. It holds the keys *and* their passwords.

- Never email it, never put it in git or a shared drive.
- If it is lost, an app can still be updated only through Google support (Play App Signing → "request upload key reset").

## 2. Firebase (push notifications) — about 15 minutes, free

1. Go to <https://console.firebase.google.com> → **Add project** → name it e.g. `SCOMS` (Google Analytics: not needed).
2. In the project: **Add app → Android**
   - package name `com.scomsstaff`, nickname "SCOMS Staff" → **Register app** → **Download `google-services.json`**
   - save it as `scoms-app-staff/android/app/google-services.json`
3. **Add app → Android** again for `com.scomsstudent` ("SCOMS Student") → save its file as
   `scoms-app-student/android/app/google-services.json`
4. **Project settings → Service accounts → Generate new private key** → a `.json` file downloads.
   - Open the Render dashboard → the SCOMS service → **Environment** → add
     `FIREBASE_SERVICE_ACCOUNT_JSON` = *the whole content of that file* → Save (Render restarts the service).
   - Then delete the downloaded file from your computer. **Never paste it in chat, email or git.**
5. Tell me when the two `google-services.json` files are in place — I build new app files, and you check on a phone:
   **Notifications → "Send me a test notification"** → it should arrive as a real notification.

## 3. Google Play Console — one-time US$ 25

1. <https://play.google.com/console> → create a developer account (organisation account recommended: it needs the
   organisation's D-U-N-S number; a personal account works too). Google verifies identity — this can take a few days.
2. **Create app** (twice — "SCOMS Staff" and "SCOMS Student"): language English (India), App, Free.
3. For each app fill in, using the drafts in this folder:
   - **Store listing** → `store-listing.md`
   - **App content → Privacy policy** → a public web page with `privacy-policy-draft.md` (fill in the blanks first)
   - **App content → Data safety** → `data-safety.md`
   - **App content → Foreground service permissions** (Staff app only) → `location-declaration.md`
   - Target audience: 13+ for the Staff app; the Student app is used by students — choose the age groups that apply
     (if under 13, Google's Families policy applies: the student app has no ads, which helps).
   - App access: give Google a **test login** (a demo teacher / demo parent account) so their reviewers can sign in.
4. **Testing → Internal testing → Create release** → upload the `.aab` file → add your testers' emails → roll out.
   Install from the link on a few phones, try everything, then promote to **Production**.
   - Accept **Play App Signing** when asked (recommended: Google keeps the final key, ours is only the "upload" key).

## Files to upload

| App | Play Store file (`.aab`) | Phone install file (`.apk`) |
|---|---|---|
| Staff | `E:\b\staff\android\app\build\outputs\bundle\release\app-release.aab` | `E:\b\staff\android\app\build\outputs\apk\release\app-release.apk` |
| Student | `E:\b\student\android\app\build\outputs\bundle\release\app-release.aab` | `E:\b\student\android\app\build\outputs\apk\release\app-release.apk` |

**Phones that have the earlier test APK** (signed with the debug key): uninstall it first — Android does not
install an app signed with a different key over it.

## Every later update

1. Raise `versionCode` by 1 (and `versionName`, e.g. 1.0.1) in `scoms-app-*/android/app/build.gradle`.
2. Build: `cd scoms-app-*/android && gradlew bundleRelease` (on this computer: build from `E:\b\*` — the long project
   path breaks the Android build).
3. Upload the new `.aab` to Internal testing → check → Production.

## Not done here

- **iPhone**: the iOS apps need a Mac, an Apple Developer account (US$ 99/year) and Xcode — not set up.
