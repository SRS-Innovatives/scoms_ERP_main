/**
 * Institute Admin — Own Institution Profile Controller
 *
 * An institute admin may edit their own contact/address details, but never their
 * identity fields (name, code, type) — those stay Super-Admin-controlled.
 */
const { prisma, sendSuccess, ValidationError } = require('../../../shared');
const { isMediaUrl } = require('../../../shared/media/mediaUrl');

const EDITABLE_FIELDS = ['email', 'phone', 'website', 'address', 'city', 'district', 'state', 'pincode', 'affiliation', 'board', 'university', 'principalName', 'establishedYear', 'logo'];

// The logo is stored as a base64 data URI (no outside file storage). Only PNG / JPG / WebP — an SVG can carry
// script — and at most 2 MB, the same limit the Super Admin onboarding form uses.
const LOGO_DATA_URI = /^data:image\/(png|jpe?g|webp);base64,([A-Za-z0-9+/=\s]+)$/;
const MAX_LOGO_BYTES = 2 * 1024 * 1024;

/** → the value to store (a data URI, or null to remove the logo); throws ValidationError for anything else. */
const cleanLogo = (logo) => {
  if (logo === null || logo === '') return null;
  const m = typeof logo === 'string' ? LOGO_DATA_URI.exec(logo) : null;
  if (!m) throw new ValidationError('The logo must be a PNG, JPG or WebP image.');
  if (Buffer.byteLength(m[2].replace(/\s/g, ''), 'base64') > MAX_LOGO_BYTES) throw new ValidationError('The logo must be 2 MB or smaller.');
  return logo;
};

const updateProfile = async (req, res, next) => {
  try {
    const data = {};
    for (const field of EDITABLE_FIELDS) {
      if (req.body[field] !== undefined) data[field] = req.body[field];
    }
    // The form sends back the logo URL this API handed out when the logo wasn't changed —
    // that means "keep the current logo", never "store this URL as the logo"
    if (isMediaUrl(data.logo)) delete data.logo;
    if (data.logo !== undefined) data.logo = cleanLogo(data.logo);

    const institution = await prisma.institution.update({
      where: { id: req.institutionId },
      data,
    });

    return sendSuccess(res, institution, 'Institution profile updated successfully');
  } catch (err) {
    next(err);
  }
};

module.exports = { updateProfile };
