/**
 * Turns the technical text an error can carry ("Failed to fetch", "API Error: 500", "Invalid input: Argument
 * dob: …", "Cannot read properties of undefined") into words a school office understands, with a short title.
 * Used by every web portal's error pop-up (NotificationContext), so no page has to do it itself.
 *
 *   friendlyError('Failed to load exams: Failed to fetch')
 *     → { title: 'No connection', message: "Couldn't load exams. Can't reach SCOMS — check your internet …" }
 *
 * A message that is already plain ("Remarks are required", "Only a University institution has …") is shown as
 * it is. A page's own lead-in ("Failed to save profile: …") is kept, reworded as "Couldn't save profile."
 */

const CONNECTION = "Can't reach SCOMS. Check your internet connection and try again. If SCOMS hasn't been used for a while, wait 30 seconds and try again.";
const SERVER = "Something went wrong on our side. Please try again. If it keeps happening, tell your administrator.";
const PAGE = 'Something went wrong on this page. Refresh the page and try again.';

// field names as the code spells them → as people say them
const FIELD_WORDS = {
  dob: 'date of birth', dateofbirth: 'date of birth', doj: 'date of joining', dateofjoining: 'date of joining',
  admissionno: 'admission number', admissionnumber: 'admission number', rollno: 'roll number', rollnumber: 'roll number',
  regno: 'register number', registerno: 'register number', registrationnumber: 'registration number',
  phone: 'phone number', mobile: 'mobile number', email: 'email', pincode: 'pincode', aadhaar: 'Aadhaar number',
  aadhaarnumber: 'Aadhaar number', pan: 'PAN', ifsc: 'IFSC code', gstin: 'GSTIN', startdate: 'start date',
  enddate: 'end date', duedate: 'due date', amount: 'amount', establishedyear: 'established year',
};

/** "dateOfBirth" / "date_of_birth" / "sectionId" → "date of birth" / "section" */
export const fieldWords = (name) => {
  const raw = String(name || '').replace(/[`'"]/g, '').trim();
  const key = raw.replace(/[\s_-]/g, '').toLowerCase();
  if (FIELD_WORDS[key]) return FIELD_WORDS[key];
  return raw.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/[_-]+/g, ' ').replace(/\s+id$/i, '').trim().toLowerCase();
};

/** → { title, message } for a technical message, or null when the text is already plain */
const translate = (text) => {
  const t = String(text || '').trim();
  if (!t || /^(error|api error|undefined|null|\[object object\])$/i.test(t)) return { title: 'Something went wrong', message: 'Something went wrong. Please try again.' };

  // no answer from the server at all
  if (/^failed to fetch$|^failed to fetch\b(?! dynamically)|networkerror|network ?error|network request failed|^load failed$|err_[a-z_]+|econnrefused|econnreset|etimedout|socket hang up|the (operation|user) (was )?abort|signal is aborted|timeout of \d+ms|request timed out/i.test(t)) {
    return { title: 'No connection', message: CONNECTION };
  }

  const status = Number((/(?:api error|status|error)[:\s]+(\d{3})\b/i.exec(t) || /^(\d{3})$/.exec(t) || [])[1]) || null;

  if (/cannot connect to the database|can't reach database|database (is )?unavailable/i.test(t)) {
    return { title: 'Server problem', message: 'SCOMS is having trouble reaching its database. Please try again in a minute.' };
  }
  if ((status && status >= 500) || /^internal server error$|bad gateway|service unavailable|gateway time-?out|unexpected token .* in json|is not valid json|unexpected end of json|json\.parse/i.test(t)) {
    return { title: 'Server problem', message: SERVER };
  }
  if (status === 401 || /^unauthori[sz]ed$|jwt (expired|malformed)|invalid (signature|token)|token (has )?expired/i.test(t)) {
    return { title: 'Signed out', message: 'Your session has ended. Please sign in again.' };
  }
  if (status === 403 || /^forbidden$|^access denied/i.test(t)) {
    return { title: 'Not allowed', message: "You don't have permission to do this. Ask your administrator if you need it." };
  }
  if (status === 404 || /^record to (update\/delete|update|delete) was not found\.?$|^requested resource not found\.?$|^not found$/i.test(t)) {
    return { title: 'Not found', message: 'This item no longer exists. It may have been deleted. Refresh the page.' };
  }
  if (status === 413 || /request entity too large|payload too large/i.test(t)) {
    return { title: 'Too large', message: 'The file or data is too large. Choose a smaller file and try again.' };
  }
  if (status === 429 || /^too many requests/i.test(t)) {
    return { title: 'Too many tries', message: 'Too many attempts in a short time. Please wait a minute and try again.' };
  }
  if (status === 409) return { title: 'Already exists', message: 'This clashes with a record that already exists. Check the details and try again.' };
  if (status === 400 || /^malformed json payload$|^validation failed$/i.test(t)) {
    return { title: 'Please check', message: "Some details aren't right. Check the form and try again." };
  }

  // the database rejected a value's format: "Invalid input: Argument `dob`: Invalid value provided. Expected DateTime"
  const arg = /invalid input:.*?argument [`'"]?([A-Za-z_][\w.]*)[`'"]?/i.exec(t) || /unknown argument [`'"]?([A-Za-z_]\w*)/i.exec(t);
  if (arg) {
    const field = fieldWords(arg[1].split('.').pop());
    return { title: 'Please check', message: field ? `Please check "${field}": the value isn't in the right format.` : "Some details aren't in the right format. Check the form and try again." };
  }
  if (/^invalid input:/i.test(t)) return { title: 'Please check', message: "Some details aren't in the right format. Check the form and try again." };

  // a fault in the page itself
  if (/cannot read propert|cannot set propert|is not a function|is not defined|undefined is not|null is not an object|is not iterable|maximum call stack|chunkloaderror|loading chunk \d+ failed|failed to fetch dynamically imported module|error loading dynamically imported/i.test(t)) {
    if (/chunk|dynamically imported/i.test(t)) return { title: 'Page updated', message: 'SCOMS was just updated. Refresh the page to load the new version.' };
    return { title: 'Something went wrong', message: PAGE };
  }
  return null;
};

// "Failed to load exams: …", "Upload failed: …", "Could not save — …" → the lead-in and the rest
const LEAD = /^((?:failed to|could not|couldn't|unable to|error while|error)\s[^:]{1,60}?|[^:]{1,40}?\sfailed)\s*(?::|—|-)\s+(.+)$/is;

const reword = (lead) => {
  const l = lead.trim().replace(/[.!]+$/, '');
  const m = /^(?:failed to|could not|couldn't|unable to)\s+(.+)$/i.exec(l);
  if (m) return `Couldn't ${m[1]}.`;
  const f = /^(.+?)\s+failed$/i.exec(l);
  if (f) return `${f[1]} didn't work.`;
  return `${l}.`;
};

const DEFAULT_TITLES = /^(error|failed|failure|oops)$/i;

/** (message, title) → { title, message } in plain words. Anything plain is left as it is. */
export const friendlyError = (message, title) => {
  const raw = message instanceof Error ? message.message : (typeof message === 'string' ? message : (message?.message ?? ''));
  const text = String(raw ?? '').trim();
  const pageTitle = title && !DEFAULT_TITLES.test(String(title).trim()) ? title : null;

  // a page's lead-in first ("Failed to load exams: Failed to fetch" keeps "Couldn't load exams."), then the whole
  const lead = LEAD.exec(text);
  if (lead) {
    const inner = translate(lead[2]);
    if (inner) return { title: inner.title, message: `${reword(lead[1])} ${inner.message}` };
  }
  const whole = translate(text);
  if (whole) return { title: whole.title, message: whole.message };
  return { title: pageTitle || "Couldn't complete that", message: text };
};

export default friendlyError;
