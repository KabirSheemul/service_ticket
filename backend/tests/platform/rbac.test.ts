import { describe, expect, it } from "vitest";

import { can, type Permission } from "../../src/lib/rbac";

const ALL = [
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
] as const satisfies readonly Permission[];

const FRONT_DESK = [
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
] as const satisfies readonly Permission[];

const TECHNICIAN = [
  "ticket.read",
  "ticket.create",
  "ticket.update",
  "ticket.status",
  "ticket.billing.edit_open",
  "payment.collect",
  "product.read",
  "stock.issue",
  "dashboard.view",
] as const satisfies readonly Permission[];

const matrix = {
  OWNER: ALL,
  MANAGER: ALL.filter(
    (permission) => permission !== "staff.grant_owner" && permission !== "settings.manage",
  ),
  FRONT_DESK,
  TECHNICIAN,
} as const;

describe("can", () => {
  it("denies payment.void for Front Desk", () => {
    expect(can("FRONT_DESK", "payment.void")).toBe(false);
  });

  it("denies ticket.assign for Technician", () => {
    expect(can("TECHNICIAN", "ticket.assign")).toBe(false);
  });

  for (const [role, allowed] of Object.entries(matrix) as [
    keyof typeof matrix,
    readonly Permission[],
  ][]) {
    it(`matches the ${role} allow list`, () => {
      for (const permission of ALL) {
        expect(can(role, permission), permission).toBe(allowed.includes(permission));
      }
    });
  }
});
