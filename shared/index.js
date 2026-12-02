/**
 * SCOMS Shared Package Root Exports
 */

const { ROLES, PERMISSIONS } = require('./constants/roles');
const STATUSES = require('./constants/statuses');
const { CORE_MODULE_KEYS, MODULE_CATALOG, OPTIONAL_MODULE_KEYS, resolveEnabledModules, resolveStructureType, getRecommendedModules } = require('./constants/institutionModules');
const errors = require('./errors/customErrors');
const academicStructure = require('./academic/academicStructure');
const { getInstitutionAcademicStructure, assertLevelEnabled } = require('./academic/institutionAcademic');
const teachingScope = require('./academic/teachingScope');
const logger = require('./utils/logger');
const responseFormatter = require('./utils/responseFormatter');
const idGenerators = require('./utils/idGenerators');
const { generateApiKey } = require('./utils/apiKeys');
const { DEFAULT_GRADE_CURVE, getGradeScale, resolveGrade, gradePointFor, computeGrade } = require('./utils/grading');
const { DEFAULT_LISTS, LIST_TYPES, getActiveList } = require('./utils/customLists');
const prisma = require('./database/client');
const jwt = require('./auth/jwt');
const password = require('./auth/password');
const { ROLE_PERMISSIONS, hasPermission } = require('./permissions/permissionMatrix');
const requireAuth = require('./middleware/requireAuth');
const requireTenant = require('./middleware/requireTenant');
const requireModule = require('./middleware/requireModule');
const resolveActiveChild = require('./middleware/resolveActiveChild');
const blockParentWrite = require('./middleware/blockParentWrite');
const { loginLimiter, otpLimiter, publicFormSchemaLimiter, publicSubmissionLimiter } = require('./middleware/rateLimiter');
const { requirePermission, requirePermissionStrict, requireRole } = require('./middleware/requirePermission');
const shadowPermission = require('./middleware/shadowPermission');
const errorHandler = require('./middleware/errorHandler');
const schemas = require('./validation/schemas');

const { handleUnifiedLogin } = require('./auth/unifiedAuth');
const { handleForgotPassword, handleVerifyOtp, handleResetPassword } = require('./auth/passwordReset');
const { sendEmailNotification, sendSMSNotification, sendWhatsAppNotification } = require('./utils/notifications');
const { formatClassLabel } = require('./utils/classLabel');
const { getHealthPayload, sendHealth } = require('./utils/health');
const { reportServerError, installProcessAlerts } = require('./monitoring/alerts');
const { findList, findConversation } = require('./utils/findList');
const reportEngine = require('./reportEngine');
const moduleRegistry = require('./moduleRegistry');
const appModules = require('./appModules');
const certificateEngine = require('./certificateEngine');
const { pushNotification, pushNotificationToMany } = require('./utils/notificationCenter');
const { askAi, getAiSettings } = require('./utils/aiProvider');
const { emitEvent } = require('./events/dispatcher');
const { EVENT_TYPES } = require('./events/eventTypes');
const { seedIntegrationProviders } = require('./integrations/seedIntegrationProviders');
const { resolveRoom, resolveRoomsById } = require('./utils/rooms');
const resultLifecycle = require('./exams/resultLifecycle');
const attendanceRules = require('./attendance/attendanceRules');
const timetableRules = require('./timetable/timetableRules');
const circularReader = require('./communication/circularReader');
const {
  handleGetNotifications,
  handleGetUnreadCount,
  handleMarkNotificationRead,
  handleMarkAllNotificationsRead,
} = require('./notifications/notificationControllerBase');

module.exports = {
  ROLES,
  PERMISSIONS,
  STATUSES,
  CORE_MODULE_KEYS,
  MODULE_CATALOG,
  OPTIONAL_MODULE_KEYS,
  resolveEnabledModules,
  resolveStructureType,
  getRecommendedModules,
  ...academicStructure,
  getInstitutionAcademicStructure,
  assertLevelEnabled,
  teachingScope,
  ...errors,
  logger,
  ...responseFormatter,
  ...idGenerators,
  prisma,
  ...jwt,
  ...password,
  handleUnifiedLogin,
  handleForgotPassword,
  handleVerifyOtp,
  handleResetPassword,
  sendEmailNotification,
  sendSMSNotification,
  sendWhatsAppNotification,
  // online payments: shared/payments (each institution's own gateway) — the old platform-wide helper is gone
  formatClassLabel,
  getHealthPayload,
  sendHealth,
  reportServerError,
  installProcessAlerts,
  findList,
  findConversation,
  reportEngine,
  moduleRegistry,
  appModules,
  certificateEngine,
  ROLE_PERMISSIONS,
  hasPermission,
  requireAuth,
  requireTenant,
  requireModule,
  resolveActiveChild,
  blockParentWrite,
  loginLimiter,
  otpLimiter,
  publicFormSchemaLimiter,
  publicSubmissionLimiter,
  generateApiKey,
  DEFAULT_GRADE_CURVE,
  getGradeScale,
  resolveGrade,
  gradePointFor,
  computeGrade,
  DEFAULT_LISTS,
  LIST_TYPES,
  getActiveList,
  requirePermission,
  requirePermissionStrict,
  requireRole,
  shadowPermission,
  errorHandler,
  schemas,
  pushNotification,
  pushNotificationToMany,
  handleGetNotifications,
  handleGetUnreadCount,
  handleMarkNotificationRead,
  handleMarkAllNotificationsRead,
  askAi,
  getAiSettings,
  emitEvent,
  EVENT_TYPES,
  seedIntegrationProviders,
  resolveRoom,
  resolveRoomsById,
  resultLifecycle,
  attendanceRules,
  timetableRules,
  circularReader,
};
