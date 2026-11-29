# Data safety answers (Play Console → App content → Data safety)

Based on what the apps actually do. Please read through before submitting — Google holds you to these answers.

## Both apps — general questions

| Question | Answer |
|---|---|
| Does your app collect or share any of the required user data types? | **Yes** |
| Is all of the user data collected by your app encrypted in transit? | **Yes** (HTTPS only) |
| Do you provide a way for users to request that their data is deleted? | **Yes** — through the school (the institution controls the account). Give the support email / web link from the privacy policy. |
| Is data shared with third parties? | **No** sharing for advertising or selling. Service providers working for you (SMS gateway, Firebase push, Razorpay for payments) count as "service providers", not "sharing". |
| Ads | **No ads** in either app |

## SCOMS Staff

| Data type | Collected | Purpose | Optional? |
|---|---|---|---|
| Name, email address, phone number, user IDs (employee code) | Yes | Account management, App functionality | Required (school account) |
| **Precise location** | Yes — **only for bus drivers, only during a bus trip** they start themselves | App functionality (live bus tracking for parents) | Optional (only drivers; can be refused) |
| Messages (in-app messages, notes) | Yes | App functionality | Required for those features |
| Photos / files | Yes, when the user uploads (homework, materials) | App functionality | Optional |
| App activity (actions in the app: attendance taken, marks entered) | Yes | App functionality | Required |
| Device or other IDs (push notification token) | Yes | App functionality (notifications) | Optional (notifications can be refused) |
| Crash logs / diagnostics | No | — | — |

## SCOMS Student

| Data type | Collected | Purpose | Optional? |
|---|---|---|---|
| Name, email address, phone number, user IDs (admission number) | Yes | Account management, App functionality | Required (school account) |
| Other info: academic records (attendance, marks, homework) | Yes | App functionality | Required |
| Financial info: purchase history (fee payments and receipts) | Yes | App functionality | Required for paying fees |
| Payment card / UPI details | **Not collected by the app** — entered in Razorpay's secure payment screen | — | — |
| Location | **No** (the app shows the *bus's* position; the phone's own location is never read) | — | — |
| Messages (leave reasons, messages to the school) | Yes | App functionality | Optional |
| Photos / files (documents the student uploads) | Yes, when uploaded | App functionality | Optional |
| Device or other IDs (push notification token) | Yes | App functionality (notifications) | Optional |

> Children: if students under 13 use the Student app, answer the **Target audience** section honestly; the app has
> no ads and does not share data, which is what the Families policy requires.
