import { describe, expect, it } from "vitest";

import { writeAudit } from "../../src/lib/audit";

describe("writeAudit", () => {
  it("inserts one audit event and does not update or delete", async () => {
    const calls: string[] = [];
    const tx = {
      auditEvent: {
        create: async () => {
          calls.push("create");
        },
        update: async () => {
          calls.push("update");
        },
        delete: async () => {
          calls.push("delete");
        },
      },
    };

    await writeAudit(tx as never, {
      shopId: "00000000-0000-4000-8000-000000000001",
      actorUserId: "00000000-0000-4000-8000-000000000002",
      action: "ticket.create",
      entityType: "ticket",
      entityId: "00000000-0000-4000-8000-000000000003",
      summary: "Opened ticket",
      before: null,
      after: { status: "RECEIVED" },
    });

    expect(calls).toEqual(["create"]);
  });
});
