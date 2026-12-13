import { describe, expect, it, vi } from "vitest";

vi.mock("../../src/features/tickets/board.jsx", () => ({
  BoardView: () => null,
}));

import {
  cardDeviceLabel,
  groupByStatus,
  rushBadgeVariant,
  statusMoveNote,
} from "../../src/features/tickets/board";

const COLUMNS = [
  "RECEIVED",
  "DIAGNOSING",
  "WAITING_APPROVAL",
  "WAITING_PARTS",
  "IN_PROGRESS",
  "QC",
  "READY",
] as const;

describe("groupByStatus", () => {
  it("returns seven empty columns for an empty list", () => {
    const columns = groupByStatus([]);

    expect(columns.map((column) => column.status)).toEqual([...COLUMNS]);
    expect(columns.every((column) => column.tickets.length === 0)).toBe(true);
    const statuses = columns.map((column) => column.status as string);
    expect(statuses).not.toContain("DELIVERED");
    expect(statuses).not.toContain("CANCELLED");
    expect(statuses).not.toContain("UNCLAIMED");
  });

  it("places a received ticket and a second status, and drops closed statuses", () => {
    const columns = groupByStatus([
      { id: "a", status: "RECEIVED" },
      { id: "b", status: "QC" },
      { id: "c", status: "DELIVERED" },
      { id: "d", status: "CANCELLED" },
      { id: "e", status: "UNCLAIMED" },
    ]);
    const received = columns.find((column) => column.status === "RECEIVED");
    const qc = columns.find((column) => column.status === "QC");

    expect(columns).toHaveLength(7);
    expect(received?.tickets).toEqual([{ id: "a", status: "RECEIVED" }]);
    expect(qc?.tickets).toEqual([{ id: "b", status: "QC" }]);
    const statuses = columns.map((column) => column.status as string);
    expect(statuses).not.toContain("DELIVERED");
    expect(statuses).not.toContain("CANCELLED");
    expect(statuses).not.toContain("UNCLAIMED");
  });

  it("shows the model, or the title when the model is blank", () => {
    expect(cardDeviceLabel({ modelName: "Galaxy A15", title: "No power" })).toBe("Galaxy A15");
    expect(cardDeviceLabel({ modelName: "  ", title: "No power" })).toBe("No power");
    expect(cardDeviceLabel({ modelName: null, title: "No power" })).toBe("No power");
  });

  it("uses the destructive badge only for RUSH", () => {
    expect(rushBadgeVariant("RUSH")).toBe("destructive");
    expect(rushBadgeVariant("NORMAL")).toBe("secondary");
    expect(rushBadgeVariant("HIGH")).toBe("secondary");
  });

  it("requires a cancel reason before posting CANCELLED", () => {
    expect(statusMoveNote("CANCELLED", "")).toBeNull();
    expect(statusMoveNote("CANCELLED", "   ")).toBeNull();
    expect(statusMoveNote("CANCELLED", " Customer left ")).toBe("Customer left");
    expect(statusMoveNote("DIAGNOSING", "")).toBe("DIAGNOSING");
  });
});
