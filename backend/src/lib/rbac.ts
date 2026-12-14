export const permissions = [
  "customer.read",
  "customer.write",
  "customer.merge",
  "staff.manage",
  "staff.grant_owner",
  "ticket.read",
  "ticket.create",
  "ticket.update",
  "ticket.assign",
  "ticket.status",
  "ticket.billing.edit_open",
  "ticket.billing.edit_closed",
  "payment.collect",
  "payment.void",
  "product.read",
  "product.write",
  "product.view_cost",
  "stock.adjust",
  "stock.issue",
  "stock.purchase",
  "accounts.view",
  "accounts.manage",
  "audit.view",
  "settings.manage",
  "settings.manage_limited",
  "report.view",
  "dashboard.view",
] as const;

export type Permission = (typeof permissions)[number];

export type Role = "OWNER" | "MANAGER" | "FRONT_DESK" | "TECHNICIAN";

const FRONT_DESK: readonly Permission[] = [
  "customer.read",
  "customer.write",
  "ticket.read",
  "ticket.create",
  "ticket.update",
  "ticket.assign",
  "ticket.status",
  "ticket.billing.edit_open",
  "payment.collect",
  "product.read",
  "stock.issue",
  "dashboard.view",
];

const TECHNICIAN: readonly Permission[] = [
  "ticket.read",
  "ticket.create",
  "ticket.update",
  "ticket.status",
  "ticket.billing.edit_open",
  "payment.collect",
  "product.read",
  "stock.issue",
  "dashboard.view",
];

const grants: Record<Role, ReadonlySet<Permission>> = {
  OWNER: new Set(permissions),
  MANAGER: new Set(
    permissions.filter(
      (permission) => permission !== "staff.grant_owner" && permission !== "settings.manage",
    ),
  ),
  FRONT_DESK: new Set(FRONT_DESK),
  TECHNICIAN: new Set(TECHNICIAN),
};

export function can(role: Role, permission: Permission): boolean {
  return grants[role].has(permission);
}
