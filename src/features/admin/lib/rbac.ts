export type StaffRole = 'super_admin' | 'operations' | 'catalog_manager' | 'support';

export type AdminRouteKey =
  | 'dashboard'
  | 'orders'
  | 'leads'
  | 'catalog'
  | 'auto-list'
  | 'merchandising'
  | 'customers'
  | 'marketing'
  | 'support'
  | 'automations'
  | 'settings';

export type AdminActionKey =
  | 'refund_above_threshold'
  | 'refund_standard'
  | 'edit_catalog_prices'
  | 'toggle_availability'
  | 'approve_proof'
  | 'update_fulfillment'
  | 'override_claim'
  | 'moderate_review'
  | 'adjust_loyalty'
  | 'manage_coupons'
  | 'edit_store_settings'
  | 'bulk_delete_catalog'
  | 'unmask_customer_pii';

export const STAFF_ROLE_LABELS: Record<StaffRole, string> = {
  super_admin: 'Super Admin',
  operations: 'Operations',
  catalog_manager: 'Catalog Manager',
  support: 'Support',
};

export const ADMIN_ROUTE_PATHS: Record<AdminRouteKey, string> = {
  dashboard: '/admin',
  orders: '/admin/orders',
  leads: '/admin/leads',
  catalog: '/admin/catalog',
  'auto-list': '/admin/auto-list',
  merchandising: '/admin/merchandising',
  customers: '/admin/customers',
  marketing: '/admin/marketing',
  support: '/admin/support',
  automations: '/admin/automations',
  settings: '/admin/settings',
};

const ALL_ADMIN_ROUTES: readonly AdminRouteKey[] = [
  'dashboard',
  'orders',
  'leads',
  'catalog',
  'auto-list',
  'merchandising',
  'customers',
  'marketing',
  'support',
  'automations',
  'settings',
];

const ALL_ADMIN_ACTIONS: readonly AdminActionKey[] = [
  'refund_above_threshold',
  'refund_standard',
  'edit_catalog_prices',
  'toggle_availability',
  'approve_proof',
  'update_fulfillment',
  'override_claim',
  'moderate_review',
  'adjust_loyalty',
  'manage_coupons',
  'edit_store_settings',
  'bulk_delete_catalog',
  'unmask_customer_pii',
];

const ROUTE_PERMISSIONS: Record<StaffRole, readonly AdminRouteKey[]> = {
  super_admin: ALL_ADMIN_ROUTES,
  operations: ['dashboard', 'orders', 'leads', 'catalog', 'customers', 'settings'],
  catalog_manager: ['dashboard', 'catalog', 'auto-list', 'merchandising'],
  support: ['dashboard', 'orders', 'leads', 'customers', 'support'],
};

const ACTION_PERMISSIONS: Record<StaffRole, readonly AdminActionKey[]> = {
  super_admin: ALL_ADMIN_ACTIONS,
  operations: [
    'refund_standard',
    'toggle_availability',
    'approve_proof',
    'update_fulfillment',
    'override_claim',
    'adjust_loyalty',
    'unmask_customer_pii',
  ],
  catalog_manager: [
    'edit_catalog_prices',
    'toggle_availability',
    'moderate_review',
  ],
  support: [
    'override_claim',
    'moderate_review',
    'adjust_loyalty',
    'unmask_customer_pii',
  ],
};

/**
 * Type guard verifying whether a role string is one of the 4 canonical Giftology staff roles.
 */
export function isStaffRole(role: string): role is StaffRole {
  return (
    role === 'super_admin' ||
    role === 'operations' ||
    role === 'catalog_manager' ||
    role === 'support'
  );
}

/**
 * Checks if a given role is permitted to access an admin route module.
 */
export function canAccessRoute(role: string, route: AdminRouteKey): boolean {
  if (!isStaffRole(role)) {
    return false;
  }
  return ROUTE_PERMISSIONS[role].includes(route);
}

/**
 * Checks if a given role is permitted to perform a privileged operational action.
 */
export function canPerformAction(role: string, action: AdminActionKey): boolean {
  if (!isStaffRole(role)) {
    return false;
  }
  return ACTION_PERMISSIONS[role].includes(action);
}

/**
 * Returns the ordered list of admin route keys accessible to the given role.
 */
export function getPermittedRoutes(role: string): AdminRouteKey[] {
  if (!isStaffRole(role)) {
    return [];
  }
  return [...ROUTE_PERMISSIONS[role]];
}
