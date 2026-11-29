# Personal data breach — what to do

A **breach** is any unauthorised access to, or loss / leak / change of, personal data: a stolen laptop with data, a
leaked password or database copy, a wrong export sent out, a hacked account, data shown to the wrong school.

Under the DPDP Rules, the **Data Protection Board of India** and **every affected person** must be told **without
delay**, with a detailed report **within 72 hours** of becoming aware.

## The first hour

1. **Contain** — stop the leak:
   - change the leaked password / revoke the account (Super Admin → Users → sign out everywhere);
   - rotate secrets on Render if a server secret may be exposed (`JWT_*`, `DATABASE_URL` password, API keys) —
     rotating `JWT_*` signs everyone out;
   - if the field-encryption key may be exposed: put the old key in `FIELD_ENCRYPTION_KEY_PREVIOUS`, a new one in
     `FIELD_ENCRYPTION_KEY`, deploy, run `npm run security:encrypt-existing -- --apply`, then remove the old key.
2. **Preserve evidence** — do not delete logs. Export the audit log entries (Super Admin → Audit logs) for the period.
3. **Tell the lead** — Super Admin (SCOMS) and the affected school's Institute Admin.

## Within 24 hours — assess

- Which schools, which people (students / parents / staff), which data (look at the audit log: `SENSITIVE_VIEW`,
  `DATA_EXPORT`, logins, IP addresses)?
- Was the data encrypted? (Aadhaar, bank, health, documents are encrypted at rest — a database copy without the key
  does not expose them.)
- Is it still happening?

## Within 72 hours — report

1. **Data Protection Board** — through its online portal: what happened, when, data and number of people
   affected, likely consequences, what was done, contact person.
2. **Affected people** — in plain language, through the school (in-app notification + SMS in their language):
   what happened, what data, what they should do (e.g. change password, watch for fraud calls), who to contact.

## Afterwards

- Write down the cause and fix it; add a test so it cannot happen again.
- Keep a record of the breach and the report (the Board can ask for it).

## Contacts (fill in)

| Role | Name | Phone | Email |
|---|---|---|---|
| SCOMS privacy lead | | | |
| Technical lead | | | |
| Legal adviser | | | |
