import type { Json } from './database.types';

export interface AdminAccess {
  isStaff: boolean;
  role: 'super_admin' | 'admin' | null;
  isActive: boolean;
  aal2: boolean;
  permissions: string[];
}

/** Turns the JSON returned by the my_admin_access() database function into a typed object. */
export function parseAdminAccess(json: Json | null | undefined): AdminAccess {
  const o = (json && typeof json === 'object' && !Array.isArray(json) ? json : {}) as Record<string, Json | undefined>;
  const role = o.role === 'super_admin' || o.role === 'admin' ? o.role : null;
  return {
    isStaff: o.is_staff === true,
    role,
    isActive: o.is_active !== false,
    aal2: o.aal2 === true,
    permissions: Array.isArray(o.permissions) ? o.permissions.filter((p): p is string => typeof p === 'string') : [],
  };
}
