import { describe, expect, it } from "vitest";

import { toTicketQuery } from "../../src/features/tickets/list";

const blank = {
  q: "",
  status: "",
  ticketType: "",
  assignedToId: "",
  tag: "",
};

describe("toTicketQuery", () => {
  it("searches a known ticket number as q", () => {
    expect(toTicketQuery({ ...blank, q: "ST-20261213-0001" })).toBe(
      "/api/tickets?q=ST-20261213-0001",
    );
  });

  it("sends only the selected status", () => {
    const query = toTicketQuery({ ...blank, status: "RECEIVED" });

    expect(query).toBe("/api/tickets?status=RECEIVED");
    expect(query).not.toMatch(
      /DIAGNOSING|WAITING_APPROVAL|WAITING_PARTS|IN_PROGRESS|QC|READY|DELIVERED|CANCELLED|UNCLAIMED|DRAFT/,
    );
  });

  it("searches an IMEI as q", () => {
    expect(toTicketQuery({ ...blank, q: "490154203237518" })).toBe(
      "/api/tickets?q=490154203237518",
    );
  });

  it("omits blank filters, including a phone search that was cleared", () => {
    expect(toTicketQuery({ ...blank, q: "   " })).toBe("/api/tickets");
    expect(toTicketQuery(blank)).toBe("/api/tickets");
  });

  it("trims search text", () => {
    expect(toTicketQuery({ ...blank, q: "  01700000000  " })).toBe(
      "/api/tickets?q=01700000000",
    );
  });

  it("sets type, technician, and tag in listTickets key order", () => {
    expect(
      toTicketQuery({
        ...blank,
        ticketType: "SERVICE_HARDWARE",
        assignedToId: "00000000-0000-4000-8000-000000000001",
        tag: "Warranty",
      }),
    ).toBe(
      "/api/tickets?ticketType=SERVICE_HARDWARE&assignedToId=00000000-0000-4000-8000-000000000001&tag=Warranty",
    );
  });

  it("sets every listTickets key in order", () => {
    expect(
      toTicketQuery({
        q: "ST-20261213-0001",
        status: "RECEIVED",
        ticketType: "SERVICE_HARDWARE",
        assignedToId: "00000000-0000-4000-8000-000000000001",
        tag: "Warranty",
      }),
    ).toBe(
      "/api/tickets?q=ST-20261213-0001&status=RECEIVED&ticketType=SERVICE_HARDWARE&assignedToId=00000000-0000-4000-8000-000000000001&tag=Warranty",
    );
  });
});
