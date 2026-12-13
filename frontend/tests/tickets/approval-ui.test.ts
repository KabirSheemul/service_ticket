import { describe, expect, it } from "vitest";

import {
  SOFTWARE_POLICY,
  approvalPayload,
  canMarkSoftwareSuccess,
  canRequestApproval,
  showsSoftwareForm,
} from "../../src/features/tickets/approval-software";

describe("approval software client payload", () => {
  it("blocks a success outcome without the acknowledgement", () => {
    expect(canMarkSoftwareSuccess(false)).toBe(false);
    expect(canMarkSoftwareSuccess(true)).toBe(true);
  });

  it("returns no payload when a reject has no reason", () => {
    expect(
      approvalPayload({ decision: "REJECTED", reason: "  ", version: 3 }),
    ).toBeNull();
  });

  it("builds a reject payload with the reason on the decision patch", () => {
    const payload = approvalPayload({
      decision: "REJECTED",
      reason: "Too expensive",
      version: 3,
    });
    expect(payload).toEqual({
      status: { to: "DIAGNOSING", note: "Too expensive", version: 3 },
      patch: {
        estimateDecision: "REJECTED",
        estimateDecisionNote: "Too expensive",
        version: 3,
      },
    });
    expect(Object.keys(payload?.patch ?? {}).sort()).toEqual([
      "estimateDecision",
      "estimateDecisionNote",
      "version",
    ]);
  });

  it("builds an approve payload with the decision fields and the same version", () => {
    const payload = approvalPayload({
      decision: "APPROVED",
      reason: "Customer agreed",
      version: 2,
    });
    expect(payload).toEqual({
      status: { to: "IN_PROGRESS", note: "Customer agreed", version: 2 },
      patch: {
        estimateDecision: "APPROVED",
        estimateDecisionNote: "Customer agreed",
        version: 2,
      },
    });
    expect(Object.keys(payload?.patch ?? {}).sort()).toEqual([
      "estimateDecision",
      "estimateDecisionNote",
      "version",
    ]);
  });

  it("hides the software form on hardware tickets", () => {
    expect(showsSoftwareForm("SERVICE_HARDWARE")).toBe(false);
    expect(showsSoftwareForm("SALE_SOFTWARE")).toBe(false);
    expect(showsSoftwareForm("SERVICE_SOFTWARE")).toBe(true);
  });

  it("shows request approval only when that transition is legal", () => {
    expect(canRequestApproval(["IN_PROGRESS", "CANCELLED"])).toBe(false);
    expect(canRequestApproval(["WAITING_APPROVAL", "IN_PROGRESS"])).toBe(true);
  });

  it("states the shop does not change IMEI or process stolen devices", () => {
    expect(SOFTWARE_POLICY).toMatch(/IMEI/i);
    expect(SOFTWARE_POLICY).toMatch(/stolen/i);
  });
});
