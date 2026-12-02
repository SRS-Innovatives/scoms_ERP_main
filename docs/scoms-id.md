# SCOMS ID

Every **student** and every **staff member** (teachers, office staff, institute admins) has a **SCOMS ID**: a 6-digit number such as `482917`.

- **Unique across all schools.** No two people on the platform share one.
- **Never changes.** Promotion, a new academic year or a class change keep the same ID.
- **Random**, from 100000 to 999999. It never starts with 0, doesn't reveal how many students a school has, and can't be guessed by counting.
- **Who doesn't get one:** parents keep signing in with their mobile number, and platform admins have none.

## What it is for

The SCOMS ID belongs to SCOMS, for the website and the apps:
- signing in, on all web portals and both mobile apps;
- the login details sent by SMS and email;
- profile pages;
- student and staff lists;
- search (type the 6 digits).

**The school's own numbers stay as they are.** The admission number, register number and employee code remain the school's numbers, and official documents (TC, bonafide, marksheets, receipts) keep using them.

**Printed ID cards do not show the SCOMS ID**, and neither do the student app's digital ID card or the staff ID card.

## Signing in

The login box accepts:
1. the **SCOMS ID**;
2. **email** or **mobile**;
3. the school's **admission number / employee code**, but only when exactly one account in all schools has it.

Two schools can both have admission number `1001`. When more than one account matches, nobody is signed in, and the person is asked to use their SCOMS ID. Before this change, the first account found was used.

## How it works

The code is in `shared/identity/scomsId.js` and `shared/auth/findLoginUser.js`.
- **The column:** `User.scomsId` is a 6-character column with a unique index (migration `20261208090000_scoms_id`).
- **New accounts:** a rule in the database client (`shared/database/client.js`) gives every new student or staff account its ID as it is saved, so no code path can forget it.
- **Picking a number:** a random number is checked to be free first. The unique index makes a duplicate impossible even if two accounts are created at the same instant; in that rare case one save fails instead.
- **Existing accounts:** they get their IDs at server start-up and then hourly (`startScomsIdJob`). An ID, once given, is never replaced.
- **Capacity:** there are 900,000 numbers. The server logs a warning at 80% used; that is the point to plan a move to 7 digits.

## Deploying

1. Run `npx prisma migrate deploy` to add the column.
2. Restart the server. Every existing student and staff account gets its SCOMS ID within a minute.
3. Tell schools: the login ID is now the SCOMS ID, shown on each person's profile and in the student and staff lists. For any account that had a temporary password, "Send a new password" sends the SCOMS ID with it. Old logins keep working where the number is unique.

Tests: `node test/scomsId.test.js`.
