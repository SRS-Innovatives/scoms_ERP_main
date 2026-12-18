/**
 * Centralized Error Handler Middleware
 */

const logger = require('../utils/logger');
const { sendError } = require('../utils/responseFormatter');
const { reportServerError } = require('../monitoring/alerts');

// field names as the code spells them → as people say them (same list as shared/components/friendlyError.mjs)
const FIELD_WORDS = {
  dob: 'date of birth', dateofbirth: 'date of birth', doj: 'date of joining', dateofjoining: 'date of joining',
  admissionno: 'admission number', admissionnumber: 'admission number', rollno: 'roll number', rollnumber: 'roll number',
  regno: 'register number', registerno: 'register number', registrationnumber: 'registration number',
  phone: 'phone number', mobile: 'mobile number', aadhaar: 'Aadhaar number', aadhaarnumber: 'Aadhaar number',
  pan: 'PAN', ifsc: 'IFSC code', startdate: 'start date', enddate: 'end date', duedate: 'due date', establishedyear: 'established year',
};
const fieldWords = (name) => {
  const raw = String(name || '').trim();
  const key = raw.replace(/[\s_-]/g, '').toLowerCase();
  if (FIELD_WORDS[key]) return FIELD_WORDS[key];
  return raw.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/[_-]+/g, ' ').replace(/\s+id$/i, '').trim().toLowerCase();
};

const errorHandler = (err, req, res, next) => {
  logger.error(err.message, {
    code: err.code || 'INTERNAL_ERROR',
    stack: err.stack,
    path: req.originalUrl,
    method: req.method,
    ip: req.ip,
  });

  if (err.isOperational) {
    if (err.statusCode >= 500) reportServerError(err, req, { status: err.statusCode }); // alert: a server-side failure, not bad input
    return sendError(res, err.message, err.statusCode, err.code, err.errors);
  }

  // Syntax or payload errors
  if (err instanceof SyntaxError && err.status === 400 && 'body' in err) {
    return sendError(res, 'The details sent could not be read. Refresh the page and try again.', 400, 'INVALID_JSON');
  }
  // a file or form bigger than the server accepts
  if (err.type === 'entity.too.large' || err.status === 413) {
    return sendError(res, 'The file or data is too large. Choose a smaller file and try again.', 413, 'PAYLOAD_TOO_LARGE');
  }

  // Prisma Database Errors — bad or conflicting input is the caller's problem (4xx) with a
  // message naming the field, never a generic 500 that hides what the user must fix.
  if (typeof err.code === 'string' && /^P\d{4}$/.test(err.code)) {
    const fieldsOf = (meta) => {
      const raw = meta?.target || meta?.field_name || meta?.column_name || '';
      const list = Array.isArray(raw) ? raw : String(raw).replace(/\(index\)|_fkey|_key|\(|\)|`/g, ' ').split(/[\s,]+/);
      return list
        .map((f) => f.split('_').filter((p) => p && !/^[A-Z]/.test(p)).join(' ') || f)
        .filter(Boolean)
        .map((f) => f.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/ Id$/i, '').toLowerCase());
    };
    const fields = fieldsOf(err.meta);
    const named = fields.length ? fields.join(', ') : null;
    switch (err.code) {
      case 'P2002':
        return sendError(res, named ? `A record with this ${named} already exists.` : 'A record with these details already exists.', 409, 'DUPLICATE_ENTRY');
      case 'P2025':
        return sendError(res, 'This item no longer exists. It may have been deleted. Refresh the page.', 404, 'NOT_FOUND');
      case 'P2003':
        return sendError(res, named ? `The selected ${named} does not exist or was removed. Please choose it again.` : 'A selected item does not exist or was removed.', 400, 'INVALID_REFERENCE');
      case 'P2014':
        return sendError(res, 'This change would break a required link to another record.', 409, 'RELATION_VIOLATION');
      case 'P2000':
        return sendError(res, named ? `The value for ${named} is too long.` : 'A value is too long.', 400, 'VALUE_TOO_LONG');
      case 'P2011':
      case 'P2012':
        return sendError(res, named ? `${named} is required.` : 'A required value is missing.', 400, 'VALIDATION_ERROR');
      case 'P2005':
      case 'P2006':
      case 'P2007':
      case 'P2023':
        return sendError(res, named ? `The value for ${named} is not valid.` : 'A submitted value is not valid.', 400, 'VALIDATION_ERROR');
      default:
        break;
    }
  }

  // Prisma rejected the shape of the data before it reached the database (e.g. an empty
  // string for a date, a word where a number belongs, an unknown enum value)
  // — named in plain words: "Please check "date of birth": the value isn't in the right format."
  if (err.name === 'PrismaClientValidationError') {
    const text = String(err.message);
    const arg = /Argument [`'"]?([A-Za-z_]\w*)[`'"]?\s*(?::|is missing)/.exec(text) || /Unknown argument [`'"]?([A-Za-z_]\w*)/.exec(text);
    const field = arg ? fieldWords(arg[1]) : '';
    const missing = arg && /is missing/.test(text.slice(arg.index, arg.index + 120));
    let message = "Some details aren't in the right format. Check the form and try again.";
    if (field && missing) message = `Please fill in "${field}".`;
    else if (field) message = `Please check "${field}": the value isn't in the right format.`;
    return sendError(res, message, 400, 'VALIDATION_ERROR');
  }

  // Database unreachable (server down, paused/deleted project, wrong DATABASE_URL) — an
  // infrastructure outage, not a bug in the request, so say so instead of a generic 500
  if (err.name === 'PrismaClientInitializationError' || ['P1001', 'P1002', 'P1017'].includes(err.code || err.errorCode)) {
    reportServerError(err, req, { status: 503, code: 'DATABASE_UNAVAILABLE' }); // alert: the database cannot be reached
    return sendError(res, 'Service temporarily unavailable: cannot connect to the database. Please try again shortly.', 503, 'DATABASE_UNAVAILABLE');
  }

  // Unhandled standard operational/server error — a real bug or failure: alert
  reportServerError(err, req, { status: 500 });
  return sendError(
    res,
    process.env.NODE_ENV === 'production' ? 'Something went wrong on our side. Please try again. If it keeps happening, tell your administrator.' : err.message,
    500,
    'INTERNAL_SERVER_ERROR'
  );
};

module.exports = errorHandler;
