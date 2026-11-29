/**
 * Staff pages that only some roles can use — the permission their server routes require
 * (Staff_backend/src/routes/apiRoutes.js). The menu hides them, and opening one directly explains why,
 * instead of showing "Failed to load data". The person's permissions come from /auth/me (the same table the
 * server enforces, including Super Admin's Permission Matrix changes). Longest matching prefix wins.
 */
export const PAGE_PERMISSIONS = {
  '/staff/attendance/corrections': 'attendance.approve',
  '/staff/timetable/substitute': 'timetable.substitute.approve',
  '/staff/appointments': 'appointments.manage',
  '/staff/library': 'library.manage',
  '/staff/lab': 'lab.manage',
  '/staff/research': 'research.manage',
  '/staff/performance/achievements': 'achievements.manage',
  '/staff/transport/desk': 'transport.manage',
  '/staff/hostel/desk': 'hostel.manage',
  '/staff/placement/desk': 'placement.manage',
  '/staff/finance/expenses': 'expenses.view',
};

/** The permission a page needs, or null. */
export const permissionForPath = (path) => {
  const p = String(path || '');
  const match = Object.keys(PAGE_PERMISSIONS)
    .filter((prefix) => p === prefix || p.startsWith(`${prefix}/`))
    .sort((a, b) => b.length - a.length)[0];
  return match ? PAGE_PERMISSIONS[match] : null;
};
