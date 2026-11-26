// Who may retrieve a document. The folder under data/inbox sets this at ingest.
// Chat must copy acl_roles onto every Qdrant point and filter on it. The model
// never decides access.

export const ROLES = ["employee", "hr", "admin"] as const;
export type Role = (typeof ROLES)[number];

export type Sensitivity = "company" | "support" | "employee-record" | "hr-staff" | "admin";

type Rule = { sensitivity: Sensitivity; roles: Role[] };

// employee: company-wide docs and basic support tickets.
// hr: those, plus personnel files for non-HR staff. Not other HR staff, not admin records.
// admin: every folder. Admin is listed on every rule so one Qdrant filter fits all roles.
const FOLDERS: Record<string, Rule> = {
  company: { sensitivity: "company", roles: ["employee", "hr", "admin"] },
  support: { sensitivity: "support", roles: ["employee", "hr", "admin"] },
  employees: { sensitivity: "employee-record", roles: ["hr", "admin"] },
  "hr-staff": { sensitivity: "hr-staff", roles: ["admin"] },
  admin: { sensitivity: "admin", roles: ["admin"] },
};

// A file dropped outside a known folder is admin-only.
const CLOSED: Rule = { sensitivity: "admin", roles: ["admin"] };

export function accessForRelativePath(relativePath: string): Rule {
  const folder = relativePath.split(/[\\/]/)[0] ?? "";
  return FOLDERS[folder] ?? CLOSED;
}

export function isRole(value: string): value is Role {
  return (ROLES as readonly string[]).includes(value);
}

// Same predicate retrieval will send to Qdrant: payload acl_roles contains this role.
export function canRead(role: Role, aclRoles: readonly string[]): boolean {
  return aclRoles.includes(role);
}

// Cache entries are per role. An employee must not receive an answer cached for an admin.
export function cacheScope(role: Role): string {
  return `role:${role}`;
}
