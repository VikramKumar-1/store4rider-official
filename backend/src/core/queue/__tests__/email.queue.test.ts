import { describe, it, expect, vi, beforeEach } from "vitest";

const { mockClient, mockGetWorkers, mockAdd, mockSendEmail } = vi.hoisted(() => ({
  mockClient: { status: "ready" as string },
  mockGetWorkers: vi.fn(),
  mockAdd: vi.fn(),
  mockSendEmail: vi.fn(),
}));

vi.mock("bullmq", () => ({
  Queue: vi.fn().mockImplementation(() => ({
    client: Promise.resolve(mockClient),
    getWorkers: mockGetWorkers,
    add: mockAdd,
  })),
}));

vi.mock("../redis-connection", () => ({
  getQueueRedisConnection: vi.fn().mockReturnValue({}),
}));

vi.mock("../../email/ses", () => ({
  sendEmail: mockSendEmail,
}));

import { addEmailJob } from "../email.queue";

describe("addEmailJob - Resilient Redis/BullMQ Fallback", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockClient.status = "ready";
    mockGetWorkers.mockResolvedValue([{ id: "worker-1" }]);
    mockAdd.mockResolvedValue({ id: "job-1" });
    mockSendEmail.mockResolvedValue({ MessageId: "ses-1" });
  });

  it("enqueues email via BullMQ when Redis is ready and workers are active", async () => {
    await addEmailJob("rider@store4riders.com", "Shipped", "<p>Hello</p>", [
      {
        filename: "invoice.pdf",
        content: Buffer.from("pdf").toString("base64"),
        encoding: "base64",
        contentType: "application/pdf",
      },
    ]);

    expect(mockAdd).toHaveBeenCalledTimes(1);
    expect(mockSendEmail).not.toHaveBeenCalled();
  });

  it("falls back immediately to direct AWS SES when Redis is down/reconnecting", async () => {
    mockClient.status = "reconnecting";

    await addEmailJob("rider@store4riders.com", "Shipped", "<p>Hello</p>");

    expect(mockGetWorkers).not.toHaveBeenCalled();
    expect(mockAdd).not.toHaveBeenCalled();
    expect(mockSendEmail).toHaveBeenCalledTimes(1);
    expect(mockSendEmail).toHaveBeenCalledWith(
      "rider@store4riders.com",
      "Shipped",
      "<p>Hello</p>",
      undefined
    );
  });

  it("falls back to direct AWS SES when no BullMQ workers are active", async () => {
    mockGetWorkers.mockResolvedValue([]);

    await addEmailJob("rider@store4riders.com", "Shipped", "<p>Hello</p>");

    expect(mockAdd).not.toHaveBeenCalled();
    expect(mockSendEmail).toHaveBeenCalledTimes(1);
  });

  it("falls back to direct AWS SES when BullMQ enqueue throws", async () => {
    mockAdd.mockRejectedValue(new Error("ECONNRESET"));

    await addEmailJob("rider@store4riders.com", "Shipped", "<p>Hello</p>");

    expect(mockSendEmail).toHaveBeenCalledTimes(1);
  });

  it("returns 'queued' and forwards notificationMeta to BullMQ job data when workers are active", async () => {
    const mode = await addEmailJob(
      "rider@store4riders.com",
      "Confirmed",
      "<p>Order confirmed</p>",
      undefined,
      {
        throwOnFallbackError: true,
        notificationMeta: {
          orderId: "65f1234567890abcdef12345",
          orderNumber: "OD-S4R-101",
          issueKey: "confirmed_email",
          sentAtField: "confirmedEmailSentAt",
          label: "Order confirmation email",
        },
      }
    );

    expect(mode).toBe("queued");
    expect(mockAdd).toHaveBeenCalledWith(
      "sendEmail",
      expect.objectContaining({
        to: "rider@store4riders.com",
        notificationMeta: expect.objectContaining({
          orderId: "65f1234567890abcdef12345",
          issueKey: "confirmed_email",
          sentAtField: "confirmedEmailSentAt",
        }),
      }),
      expect.any(Object)
    );
  });
});
