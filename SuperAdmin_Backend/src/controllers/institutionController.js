/**
 * Super Admin Institutions Management Controller
 */

const {
  prisma,
  sendSuccess,
  sendPaginated,
  NotFoundError,
  ValidationError,
  ConflictError,
  hashPassword,
  ROLES,
  MODULE_CATALOG,
  OPTIONAL_MODULE_KEYS,
  generateUserCode,
  pushNotificationToMany,
  assertInstitutionType,
  normalizeAcademicConfig,
  resolveAcademicStructure,
  getAcademicStructureCatalog,
} = require('../../../shared');
const { isMediaUrl } = require('../../../shared/media/mediaUrl');
const { featureCatalogByModule, FEATURES_BY_KEY, sanitizeFeatureKeys } = require('../../../shared/constants/featureCatalog');

const { Prisma } = require('@prisma/client');

/** Types that can carry a real link to an onboarded affiliating university. */
const AFFILIABLE_TYPES = ['COLLEGE', 'AUTONOMOUS_COLLEGE'];

/** Every platform-level user (Super Admin + Platform Admin) — the audience for
 * institution-onboarded/support-ticket style notifications that aren't tied to one tenant. */
const notifyPlatformAdmins = async ({ title, message, type, link }) => {
  const admins = await prisma.user.findMany({
    where: { role: { in: [ROLES.SUPER_ADMIN, ROLES.PLATFORM_ADMIN] }, status: 'ACTIVE' },
    select: { id: true },
  });
  await pushNotificationToMany({ userIds: admins.map((a) => a.id), title, message, type, link });
};

const getInstitutions = async (req, res, next) => {
  try {
    const { page = 1, limit = 10, search = '', type = '' } = req.query;
    const skip = (page - 1) * limit;

    const where = {
      ...(search && {
        OR: [
          { name: { contains: search, mode: 'insensitive' } },
          { code: { contains: search, mode: 'insensitive' } },
          { city: { contains: search, mode: 'insensitive' } },
        ],
      }),
      ...(type && { type }),
    };

    const [institutions, total] = await Promise.all([
      prisma.institution.findMany({
        where,
        skip: Number(skip),
        take: Number(limit),
        orderBy: { createdAt: 'desc' },
        include: {
          _count: {
            select: { students: true }
          }
        }
      }),
      prisma.institution.count({ where }),
    ]);

    return sendPaginated(res, institutions, page, limit, total, 'Institutions retrieved successfully');
  } catch (err) {
    next(err);
  }
};

const createInstitutionOnboarding = async (req, res, next) => {
  try {
    const {
      name, code, type, registrationNumber, affiliation, affiliatedUniversityId, email, phone,
      address, city, district, state, pincode, country, logo,
      establishmentYear, adminName, adminEmail, adminPassword, plan, modules, accreditation,
      academicConfig, applyFeeTemplate, planId, planAddOns,
    } = req.body;

    const institutionType = type || 'COLLEGE';
    assertInstitutionType(institutionType);
    const normalizedAcademicConfig = normalizeAcademicConfig(institutionType, academicConfig);

    const result = await prisma.$transaction(async (tx) => {
      // 1. Validate if code exists
      const existing = await tx.institution.findUnique({ where: { code } });
      if (existing) {
        throw new ConflictError('Institution with this code already exists');
      }

      // 2. Validate email for admin early
      if (adminEmail) {
        const existingUser = await tx.user.findUnique({ where: { email: adminEmail } });
        if (existingUser) {
          throw new ConflictError('User with this admin email already exists');
        }
      }

      // 2b. A real affiliation link must actually point at a University institution
      if (affiliatedUniversityId) {
        if (!AFFILIABLE_TYPES.includes(institutionType)) {
          throw new ValidationError('Only a College or Autonomous College can be linked to an affiliating university');
        }
        const university = await tx.institution.findFirst({ where: { id: affiliatedUniversityId, type: 'UNIVERSITY' } });
        if (!university) throw new NotFoundError('Selected affiliated university not found');
      }

      // 3. Create institution — only name/code are truly required; every other contact/
      // address field is optional at onboarding (fillable later via Institute Profile), so
      // an empty string from the form becomes a real null rather than junk empty text.
      const orNull = (v) => (v && String(v).trim() ? v : null);
      const institution = await tx.institution.create({
        data: {
          name,
          code,
          type: institutionType,
          academicConfig: normalizedAcademicConfig ?? undefined,
          registrationNumber,
          affiliation: orNull(affiliation || accreditation), // store accreditation here if needed, or use separate field
          affiliatedUniversityId: orNull(affiliatedUniversityId),
          email: orNull(email),
          phone: orNull(phone),
          address: orNull(address),
          city: orNull(city),
          district: orNull(district),
          state: orNull(state),
          pincode: orNull(pincode),
          country: country || 'India',
          logo: logo && !isMediaUrl(logo) ? logo : null, // a fresh upload only, never an echoed media URL
          establishedYear: establishmentYear ? parseInt(establishmentYear) : null,
          planName: plan,
          modules: modules ? modules : null,
          principalName: adminName,
        },
      });

      // 4. Create admin user if provided
      if (adminEmail && adminPassword) {
        const hashedPassword = await hashPassword(adminPassword);
        // Professional, institution-mapped ID — e.g. "DPIS-ADM-00001" — never a raw timestamp.
        const adminUserCode = generateUserCode(institution.code, ROLES.INSTITUTE_ADMIN, 1);
        const user = await tx.user.create({
          data: {
            institutionId: institution.id,
            email: adminEmail,
            mobile: phone,
            userCode: adminUserCode,
            password: hashedPassword,
            role: ROLES.INSTITUTE_ADMIN,
            status: 'ACTIVE',
            mustChangePassword: true, // the wizard's "temporary password" — the admin sets their own at first login
          },
        });

        await tx.staff.create({
          data: {
            userId: user.id,
            institutionId: institution.id,
            employeeCode: adminUserCode,
            designation: 'Institute Admin',
          }
        });
      }

      // 5. Create audit log
      await tx.auditLog.create({
        data: {
          institutionId: institution.id,
          userId: req.user.id,
          action: 'CREATE',
          module: 'INSTITUTION',
          entity: 'Institution',
          entityId: institution.id,
          newValues: JSON.stringify(institution),
          ipAddress: req.ip || '',
          userAgent: req.get('user-agent') || ''
        }
      });

      // a plan chosen in the wizard decides the modules and starts the subscription (Basic / Standard / Premium / custom)
      if (planId) {
        const engine = require('../../../shared/plans/planEngine');
        const chosen = await engine.loadPlan(tx, planId);
        if (!chosen.isActive) throw new ValidationError(`The ${chosen.name} plan is switched off`);
        if (!Array.isArray(chosen.modules) || !chosen.modules.length) throw new ValidationError(`${chosen.name} has no modules chosen yet`);
        await engine.applyNow(tx, institution.id, { plan: chosen, addOnRows: await engine.loadAddOns(tx, planAddOns || []), userId: req.user?.id || null, source: 'ONBOARDING' });
        // modules ticked in the wizard on top of / instead of the plan's: keep them, and mark the institution customised
        if (Array.isArray(modules) && modules.length) {
          const access = engine.effectiveAccess(chosen, await engine.loadAddOns(tx, planAddOns || []));
          if (JSON.stringify([...modules].sort()) !== JSON.stringify([...access.modules].sort())) {
            await tx.institution.update({ where: { id: institution.id }, data: { modules: modules.filter((m) => OPTIONAL_MODULE_KEYS.includes(m)) } });
            await engine.refreshCustomised(tx, institution.id);
          }
        }
      }

      // ready-made fee categories, heads, concession schemes and Fee Policy for its type (admin edits anything later)
      if (applyFeeTemplate !== false) {
        await require('../../../shared/fees/feeTemplates').applyTemplate(tx, institution.id, institutionType, { includePolicy: true, userId: req.user?.id || null });
      }

      return institution;
    });

    if (adminEmail && adminPassword) {
      await require('../../../shared/auth/tempPassword').sendLoginDetails({
        phone, email: adminEmail, institutionId: result.id, institutionName: result.name, name: adminName,
        loginId: (await prisma.user.findFirst({ where: { institutionId: result.id, email: adminEmail }, select: { scomsId: true } }).catch(() => null))?.scomsId || adminEmail, password: adminPassword, role: ROLES.INSTITUTE_ADMIN,
      }).catch(() => {});
    }

    notifyPlatformAdmins({
      title: 'New Institution Onboarded',
      message: `${result.name} (${result.code}) was just onboarded to the platform.`,
      type: 'INSTITUTION',
      link: `/super-admin/institutions/${result.id}`,
    }).catch(() => {}); // best-effort — never block the real onboarding response on this

    return sendSuccess(res, result, 'Institution created successfully', 201);
  } catch (err) {
    if (err.message.includes('already exists')) {
      return res.status(400).json({ success: false, message: err.message, code: 'DUPLICATE_ENTRY' });
    }
    next(err);
  }
};

const createInstituteAdmin = async (req, res, next) => {
  try {
    const { institutionId } = req.params;
    const { firstName, lastName, email, phone, password, designation } = req.body;

    const result = await prisma.$transaction(async (tx) => {
      // 1. Validate institution
      const institution = await tx.institution.findUnique({ where: { id: institutionId } });
      if (!institution) throw new NotFoundError('Institution not found');

      // 3. Validate email uniqueness
      const existingUser = await tx.user.findUnique({ where: { email } });
      if (existingUser) throw new ConflictError('User with this email already exists');

      // 4. Hash password
      const hashedPassword = await hashPassword(password);

      // Professional, institution-mapped ID — e.g. "DPIS-ADM-00002" — never a raw timestamp.
      const adminCount = await tx.user.count({ where: { institutionId, role: ROLES.INSTITUTE_ADMIN } });
      const adminUserCode = generateUserCode(institution.code, ROLES.INSTITUTE_ADMIN, adminCount + 1);

      // 5. Create user & 6. Assign role
      const user = await tx.user.create({
        data: {
          institutionId,
          email,
          mobile: phone,
          userCode: adminUserCode,
          password: hashedPassword,
          role: ROLES.INSTITUTE_ADMIN,
          status: 'ACTIVE',
          mustChangePassword: true, // set by the Super Admin — the admin chooses their own at first login
        },
      });

      // 8. Create staff profile if needed, since name is required for profile
      const staff = await tx.staff.create({
        data: {
          userId: user.id,
          institutionId,
          employeeCode: adminUserCode,
          designation: designation || 'Institute Admin',
        }
      });

      // 9. Create audit log
      await tx.auditLog.create({
        data: {
          institutionId,
          userId: req.user.id,
          action: 'CREATE',
          module: 'USER',
          entity: 'User',
          entityId: user.id,
          newValues: JSON.stringify({ email: user.email, role: user.role }),
          ipAddress: req.ip || '',
          userAgent: req.get('user-agent') || ''
        }
      });

      const { password: _, ...safeUser } = user;
      return { ...safeUser, profile: staff };
    });

    const inst = await prisma.institution.findUnique({ where: { id: institutionId }, select: { name: true } }).catch(() => null);
    const delivered = await require('../../../shared/auth/tempPassword').sendLoginDetails({
      phone, email, institutionId, institutionName: inst?.name, name: `${firstName || ''} ${lastName || ''}`.trim(), loginId: result.scomsId || email, password, role: ROLES.INSTITUTE_ADMIN,
    }).catch(() => ({ sentTo: [] }));
    return sendSuccess(res, { ...result, loginSentTo: delivered.sentTo }, delivered.sentTo.length ? `Institute Admin created — login sent to ${delivered.sentTo.join(' and ')}` : 'Institute Admin created successfully', 201);
  } catch (err) {
    if (err.message.includes('already exists')) {
      return res.status(400).json({ success: false, message: err.message, code: 'DUPLICATE_EMAIL' });
    }
    next(err);
  }
};

const getInstitutionById = async (req, res, next) => {
  try {
    const { id } = req.params;
    const institution = await prisma.institution.findUnique({
      where: { id },
      include: {
        users: { select: { id: true, email: true, role: true, status: true } },
        _count: { select: { students: true, staff: true } },
      },
    });

    if (!institution) {
      throw new NotFoundError('Institution not found');
    }

    return sendSuccess(
      res,
      { ...institution, academicStructure: resolveAcademicStructure(institution.type, institution.academicConfig) },
      'Institution details retrieved'
    );
  } catch (err) {
    next(err);
  }
};

const updateInstitutionStatus = async (req, res, next) => {
  try {
    const { id } = req.params;
    const { status } = req.body;

    const oldInstitution = await prisma.institution.findUnique({ where: { id } });

    const institution = await prisma.institution.update({
      where: { id },
      data: { status },
    });

    // Create Audit Log
    await prisma.auditLog.create({
      data: {
        institutionId: id,
        userId: req.user.id,
        action: 'STATUS_CHANGE',
        module: 'INSTITUTION',
        entity: 'Institution',
        entityId: id,
        oldValues: oldInstitution ? JSON.stringify(oldInstitution) : null,
        newValues: JSON.stringify(institution),
        ipAddress: req.ip || '',
        userAgent: req.get('user-agent') || ''
      }
    });

    return sendSuccess(res, institution, 'Institution status updated');
  } catch (err) {
    next(err);
  }
};

// Profile fields the edit form may change. Status and modules have their own endpoints
// (with their own permission + audit), and code/id/timestamps are never client-editable.
const UPDATABLE_PROFILE_FIELDS = [
  'name', 'affiliation', 'registrationNumber', 'gstin', 'email', 'phone', 'website', 'logo',
  'principalName', 'establishedYear', 'address', 'city', 'district', 'state', 'pincode',
  'country', 'board', 'university',
];

const updateInstitution = async (req, res, next) => {
  try {
    const { id } = req.params;
    const body = req.body || {};

    const oldInstitution = await prisma.institution.findUnique({ where: { id } });
    if (!oldInstitution) throw new NotFoundError('Institution not found');

    const updateData = {};
    for (const key of UPDATABLE_PROFILE_FIELDS) {
      if (body[key] !== undefined) updateData[key] = body[key];
    }
    // The edit form sends back the logo URL this API handed out when the logo wasn't
    // changed — that means "keep the current logo", never "store this URL as the logo"
    if (isMediaUrl(updateData.logo)) delete updateData.logo;
    if (updateData.name !== undefined && !String(updateData.name).trim()) {
      throw new ValidationError('Institution name is required');
    }
    if (updateData.establishedYear !== undefined) {
      const year = updateData.establishedYear === null || updateData.establishedYear === '' ? null : parseInt(updateData.establishedYear, 10);
      if (year !== null && !Number.isInteger(year)) throw new ValidationError('Established year must be a number');
      updateData.establishedYear = year;
    }

    // Type + academic structure: changing type keeps every existing academic record —
    // only which levels/labels/regulations apply changes (see academicStructure.js).
    const nextType = body.type !== undefined ? body.type : oldInstitution.type;
    assertInstitutionType(nextType);
    if (body.type !== undefined) updateData.type = nextType;
    if (body.academicConfig !== undefined || body.type !== undefined) {
      const sourceConfig = body.academicConfig !== undefined ? body.academicConfig : oldInstitution.academicConfig;
      const normalized = normalizeAcademicConfig(nextType, sourceConfig);
      updateData.academicConfig = normalized === null ? Prisma.DbNull : normalized;
    }

    if (body.affiliatedUniversityId !== undefined || body.type !== undefined) {
      const requested = body.affiliatedUniversityId !== undefined ? body.affiliatedUniversityId : oldInstitution.affiliatedUniversityId;
      if (requested && AFFILIABLE_TYPES.includes(nextType)) {
        if (requested === id) throw new ValidationError('An institution cannot be affiliated to itself');
        const university = await prisma.institution.findFirst({ where: { id: requested, type: 'UNIVERSITY' } });
        if (!university) throw new NotFoundError('Selected affiliated university not found');
        updateData.affiliatedUniversityId = requested;
      } else {
        updateData.affiliatedUniversityId = null; // only colleges carry an affiliation link
      }
    }

    const institution = await prisma.institution.update({
      where: { id },
      data: updateData,
    });

    // Create Audit Log
    await prisma.auditLog.create({
      data: {
        institutionId: id,
        userId: req.user.id,
        action: 'UPDATE',
        module: 'INSTITUTION',
        entity: 'Institution',
        entityId: id,
        oldValues: oldInstitution ? JSON.stringify(oldInstitution) : null,
        newValues: JSON.stringify(institution),
        ipAddress: req.ip || '',
        userAgent: req.get('user-agent') || ''
      }
    });
    
    return sendSuccess(res, institution, 'Institution updated successfully');
  } catch (err) {
    next(err);
  }
};

const deleteInstitution = async (req, res, next) => {
  try {
    const { id } = req.params;
    const institution = await prisma.institution.update({
      where: { id },
      data: { deletedAt: new Date(), status: 'EXPIRED' },
    });
    
    return sendSuccess(res, institution, 'Institution soft-deleted successfully');
  } catch (err) {
    next(err);
  }
};

const getModuleCatalog = async (req, res, next) => {
  try {
    return sendSuccess(res, MODULE_CATALOG, 'Module catalog retrieved');
  } catch (err) {
    next(err);
  }
};

const getAcademicStructureCatalogHandler = async (req, res, next) => {
  try {
    return sendSuccess(res, getAcademicStructureCatalog(), 'Academic structure catalog retrieved');
  } catch (err) {
    next(err);
  }
};

/** Sub-modules per module (shared/constants/featureCatalog.js) for the Module Access screen:
 * { [moduleKey]: { core, features: [{ key, label, description }] } }. 'setup' is always on
 * as a module but has sub-modules of its own. */
const getFeatureCatalog = async (req, res, next) => {
  try {
    return sendSuccess(res, featureCatalogByModule(), 'Sub-module catalog retrieved');
  } catch (err) {
    next(err);
  }
};

const updateInstitutionModules = async (req, res, next) => {
  try {
    const { id } = req.params;
    const { modules, disabledFeatures } = req.body;

    if (!Array.isArray(modules)) {
      throw new ValidationError('modules must be an array of module keys');
    }
    const invalid = modules.filter((m) => !OPTIONAL_MODULE_KEYS.includes(m));
    if (invalid.length > 0) {
      throw new ValidationError(`Unknown module key(s): ${invalid.join(', ')}`);
    }
    // Sub-modules switched off (optional in the body — left out = unchanged). Only real
    // catalog keys are stored; an empty list is stored as null (= everything on).
    let featureData = {};
    if (disabledFeatures !== undefined) {
      if (!Array.isArray(disabledFeatures)) throw new ValidationError('disabledFeatures must be an array of sub-module keys');
      const unknown = disabledFeatures.filter((k) => !FEATURES_BY_KEY[k]);
      if (unknown.length) throw new ValidationError(`Unknown sub-module key(s): ${unknown.join(', ')}`);
      const clean = sanitizeFeatureKeys(disabledFeatures).sort();
      featureData = { disabledFeatures: clean.length ? clean : Prisma.DbNull };
    }

    const oldInstitution = await prisma.institution.findUnique({ where: { id } });
    if (!oldInstitution) throw new NotFoundError('Institution not found');

    const institution = await prisma.institution.update({
      where: { id },
      data: { modules, ...featureData },
    });
    // on a plan: ticking extras (or removing plan modules) marks it "customised"; "Reset to plan" undoes it
    institution.planCustomised = await require('../../../shared/plans/planEngine').refreshCustomised(prisma, id);

    await prisma.auditLog.create({
      data: {
        institutionId: id,
        userId: req.user.id,
        action: 'MODULES_UPDATED',
        module: 'INSTITUTION',
        entity: 'Institution',
        entityId: id,
        oldValues: JSON.stringify({ modules: oldInstitution.modules, ...(disabledFeatures !== undefined && { disabledFeatures: oldInstitution.disabledFeatures || [] }) }),
        newValues: JSON.stringify({ modules, ...(disabledFeatures !== undefined && { disabledFeatures: featureData.disabledFeatures === Prisma.DbNull ? [] : featureData.disabledFeatures }) }),
        ipAddress: req.ip || '',
        userAgent: req.get('user-agent') || '',
      },
    });

    return sendSuccess(res, institution, 'Institution modules updated successfully');
  } catch (err) {
    next(err);
  }
};

/** GET /audit-logs/modules?institutionId= — the modules that actually have audit records, with counts
 * (for the activity page's module filter). */
const getAuditLogModules = async (req, res, next) => {
  try {
    const { institutionId = '' } = req.query;
    const rows = await prisma.auditLog.groupBy({
      by: ['module'],
      where: { ...(institutionId && { institutionId }) },
      _count: { _all: true },
    });
    const modules = rows.filter((r) => r.module).map((r) => ({ module: r.module, count: r._count._all })).sort((a, b) => a.module.localeCompare(b.module));
    return sendSuccess(res, modules, 'Audit log modules retrieved');
  } catch (err) {
    next(err);
  }
};

const getAuditLogs = async (req, res, next) => {
  try {
    const { search = '', institutionId = '', module = '' } = req.query;
    // bounded paging — at most 100 rows a request, whatever the caller asks for
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 20));
    const skip = (page - 1) * limit;

    const where = {};
    if (institutionId) {
      where.institutionId = institutionId;
    }
    if (module) {
      where.module = module;
    }

    if (search) {
      where.OR = [
        { action: { contains: search, mode: 'insensitive' } },
        { module: { contains: search, mode: 'insensitive' } },
        { entity: { contains: search, mode: 'insensitive' } },
        { ipAddress: { contains: search, mode: 'insensitive' } },
        { user: { email: { contains: search, mode: 'insensitive' } } },
      ];
    }

    const [logs, total] = await Promise.all([
      prisma.auditLog.findMany({
        where,
        skip: Number(skip),
        take: Number(limit),
        orderBy: { createdAt: 'desc' },
        include: {
          institution: { select: { name: true, code: true } },
          user: { select: { email: true, role: true } },
        },
      }),
      prisma.auditLog.count({ where }),
    ]);

    return sendPaginated(res, logs, page, limit, total, 'Audit logs retrieved successfully');
  } catch (err) {
    next(err);
  }
};

module.exports = {
  getInstitutions,
  createInstitutionOnboarding,
  createInstituteAdmin,
  getInstitutionById,
  updateInstitutionStatus,
  updateInstitution,
  updateInstitutionModules,
  getModuleCatalog,
  getFeatureCatalog,
  getAcademicStructureCatalog: getAcademicStructureCatalogHandler,
  deleteInstitution,
  getAuditLogs,
  getAuditLogModules,
};
