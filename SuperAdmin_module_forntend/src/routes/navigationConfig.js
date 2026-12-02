import {
  LayoutDashboard,
  Building2,
  Users,
  CreditCard,
  Receipt,
  MessageSquare,
  LifeBuoy,
  BarChart3,
  Bot,
  ShieldAlert,
  Server,
  Settings,
  FileBarChart,
  Layers
} from 'lucide-react';
import { PERMISSIONS } from '../utils/permissions';

export const navigationConfig = [
  {
    key: 'dashboard',
    title: 'Dashboard',
    icon: LayoutDashboard,
    path: '/super-admin/dashboard'
  },
  {
    key: 'platform',
    title: 'Platform',
    icon: Building2,
    children: [
      { key: 'institutions-list', title: 'Institutions', path: '/super-admin/institutions' },
      { key: 'onboarding-wizard', title: 'Institution Onboarding', path: '/super-admin/institutions/new' },
      { key: 'institution-modules', title: 'Institution Modules', path: '/super-admin/institutions/modules' },
      { key: 'institution-app-modules', title: 'App Module Access', path: '/super-admin/institutions/app-modules' },
      { key: 'institution-activity', title: 'Institution Activity', path: '/super-admin/institutions/activity' },
      { key: 'admission-field-approvals', title: 'Admission Field Approvals', path: '/super-admin/institutions/admission-fields' }
    ]
  },
  {
    key: 'module-registry',
    title: 'Module Management',
    icon: Layers,
    children: [
      { key: 'module-registry-list', title: 'Module Registry', path: '/super-admin/modules', requiredPermission: PERMISSIONS.MODULE_REGISTRY_MANAGE }
    ]
  },
  {
    key: 'reports',
    title: 'Report Engine',
    icon: FileBarChart,
    children: [
      { key: 'reports-catalog', title: 'Report Catalog', path: '/super-admin/reports' },
      { key: 'reports-assignment', title: 'Institution Assignment', path: '/super-admin/reports/assignment' },
      { key: 'reports-requests', title: 'Custom Report Requests', path: '/super-admin/reports/requests' }
    ]
  },
  {
    key: 'users',
    title: 'Users & RBAC',
    icon: Users,
    children: [
      { key: 'all-users', title: 'All Users', path: '/super-admin/users' },
      { key: 'roles-list', title: 'Roles', path: '/super-admin/roles' },
      { key: 'permission-matrix', title: 'Permissions', path: '/super-admin/permissions', requiredPermission: PERMISSIONS.USERS_MANAGE_ROLES }
    ]
  },
  {
    key: 'subscriptions',
    title: 'Subscriptions',
    icon: CreditCard,
    children: [
      { key: 'plans-list', title: 'Plans & Limits', path: '/super-admin/plans', requiredPermission: PERMISSIONS.SUBSCRIPTIONS_MANAGE },
      { key: 'active-subscriptions', title: 'Active Subscriptions', path: '/super-admin/subscriptions' },
      { key: 'trial-subscriptions', title: 'Trials', path: '/super-admin/subscriptions/trials' },
      { key: 'renewals', title: 'Renewals', path: '/super-admin/subscriptions/renewals' }
    ]
  },
  {
    key: 'billing',
    title: 'Billing & GST',
    icon: Receipt,
    children: [
      { key: 'billing-dashboard', title: 'Billing Dashboard', path: '/super-admin/billing/dashboard' },
      { key: 'invoices', title: 'Invoices', path: '/super-admin/invoices' },
      { key: 'payments', title: 'Payments', path: '/super-admin/payments' },
      { key: 'refunds', title: 'Refunds', path: '/super-admin/billing/refunds' },
      { key: 'transactions', title: 'Transactions', path: '/super-admin/billing/transactions' },
      { key: 'tax-settings', title: 'Tax Settings (GST)', path: '/super-admin/billing/tax-settings' }
    ]
  },
  {
    key: 'communication',
    title: 'Communication',
    icon: MessageSquare,
    children: [
      { key: 'sms-manager', title: 'SMS Administration', path: '/super-admin/sms', requiredPermission: PERMISSIONS.SMS_MANAGE },
      { key: 'whatsapp-manager', title: 'WhatsApp Integration', path: '/super-admin/whatsapp', requiredPermission: PERMISSIONS.WHATSAPP_MANAGE },
      { key: 'email-manager', title: 'Email Administration', path: '/super-admin/email', requiredPermission: PERMISSIONS.EMAIL_MANAGE },
      { key: 'automations', title: 'Automated Messages', path: '/super-admin/automations' },
      { key: 'notifications-mgr', title: 'Notifications', path: '/super-admin/notifications' },
      { key: 'announcements-mgr', title: 'Announcements', path: '/super-admin/announcements' }
    ]
  },
  {
    key: 'support',
    title: 'Support Desk',
    icon: LifeBuoy,
    liveBadge: 'openTickets', // real open-ticket count, filled in by the Sidebar
    children: [
      { key: 'support-tickets', title: 'Tickets', path: '/super-admin/tickets' },
      { key: 'knowledge-base', title: 'Knowledge Base', path: '/super-admin/knowledge-base' }
    ]
  },
  {
    key: 'analytics',
    title: 'Analytics',
    icon: BarChart3,
    children: [
      { key: 'platform-analytics', title: 'Platform Analytics', path: '/super-admin/analytics' },
      { key: 'state-analytics', title: 'State-wise Analytics', path: '/super-admin/analytics/state' },
      { key: 'revenue-analytics', title: 'Revenue Analytics', path: '/super-admin/analytics/revenue' },
      { key: 'user-analytics', title: 'User Analytics', path: '/super-admin/analytics/users' },
      { key: 'usage-analytics', title: 'Usage Analytics', path: '/super-admin/analytics/usage' }
    ]
  },
  {
    key: 'ai',
    title: 'AI Administration',
    icon: Bot,
    children: [
      { key: 'ai-dashboard', title: 'AI Dashboard', path: '/super-admin/ai' },
      { key: 'ai-usage', title: 'AI Usage & Token Cost', path: '/super-admin/ai/usage' },
      { key: 'ai-config', title: 'AI Configuration', path: '/super-admin/ai/config', requiredPermission: PERMISSIONS.AI_CONFIG_MANAGE }
    ]
  },
  {
    key: 'security',
    title: 'Security Center',
    icon: ShieldAlert,
    children: [
      { key: 'audit-logs', title: 'Audit Logs', path: '/super-admin/audit-logs' },
      { key: 'login-activity', title: 'Login Activity', path: '/super-admin/security/login-activity' },
      { key: 'sessions', title: 'Active Sessions', path: '/super-admin/security/sessions' },
      { key: 'security-center', title: 'Security Policies', path: '/super-admin/security' }
    ]
  },
  {
    key: 'system',
    title: 'System & Health',
    icon: Server,
    children: [
      { key: 'integrations', title: 'Integrations', path: '/super-admin/integrations' },
      { key: 'api-management', title: 'API Management', path: '/super-admin/api' },
      { key: 'storage-mgr', title: 'Storage', path: '/super-admin/storage' },
      { key: 'backups-mgr', title: 'Database & Backups', path: '/super-admin/backups' },
      { key: 'system-health', title: 'System Health', path: '/super-admin/system-health' },
      { key: 'maintenance-mode', title: 'Maintenance Mode', path: '/super-admin/maintenance' }
    ]
  },
  {
    key: 'settings',
    title: 'Platform Settings',
    icon: Settings,
    children: [
      { key: 'settings-general', title: 'General & Localization', path: '/super-admin/settings', requiredPermission: PERMISSIONS.PLATFORM_SETTINGS_MANAGE },
      { key: 'settings-branding', title: 'Branding & White Label', path: '/super-admin/settings/branding', requiredPermission: PERMISSIONS.PLATFORM_SETTINGS_MANAGE }
    ]
  }
];
