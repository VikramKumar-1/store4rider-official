import { describe, it, expect, vi, beforeEach } from "vitest";

const {
  mockFindOne,
  mockFindByIdAndUpdate,
  mockFindOneAndUpdate,
  mockUpdateOne,
  mockPublish,
  mockSendVerification,
} = vi.hoisted(() => ({
  mockFindOne: vi.fn(),
  mockFindByIdAndUpdate: vi.fn().mockResolvedValue({}),
  mockFindOneAndUpdate: vi.fn(),
  mockUpdateOne: vi.fn().mockResolvedValue({ acknowledged: true }),
  mockPublish: vi.fn(),
  mockSendVerification: vi.fn(),
}));

vi.mock("../order.model", () => ({
  OrderModel: {
    findOne: mockFindOne,
    findByIdAndUpdate: mockFindByIdAndUpdate,
    findOneAndUpdate: mockFindOneAndUpdate,
    updateOne: mockUpdateOne,
  },
}));

vi.mock("../order.repository", () => ({
  OrderRepository: {
    findById: vi.fn(),
  },
}));

vi.mock("../../user/user.repository", () => ({
  UserRepository: {
    findById: vi.fn().mockResolvedValue(null),
  },
}));

vi.mock("../../../core/events/adminEventHub", () => ({
  adminEventHub: {
    publish: mockPublish,
  },
}));

vi.mock("../../../core/notifications/whatsapp", async (importOriginal) => {
  const actual = await importOriginal<any>();
  return {
    ...actual,
    sendOrderVerificationWhatsApp: mockSendVerification,
  };
});

import { OrderService } from "../order.service";
import { OrderRepository } from "../order.repository";

describe("OrderService WhatsApp notification & webhook edge cases", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("matches explicit order number first, excludes terminal orders in sent priority, and handles negated cancel/confirm", async () => {
    // 1. Explicit order number + "Confirm Order"
    mockFindOne.mockReturnValueOnce({
      select: () => ({
        lean: () => ({
          exec: vi.fn().mockResolvedValue({
            _id: "ord_explicit_1",
            orderNumber: "OD-S4R-5555",
            status: "confirmed",
            whatsappVerificationStatus: "sent",
          }),
        }),
      }),
    });

    const res1 = await OrderService.handleAiSensyIncomingWebhook({
      data: {
        customer: { phone_number: "+919876543210" },
        message: { text: { body: "Confirm Order OD-S4R-5555" } },
      },
    });
    expect(res1).toEqual({ matched: true, orderId: "ord_explicit_1" });
    expect(mockFindByIdAndUpdate).toHaveBeenLastCalledWith(
      "ord_explicit_1",
      expect.objectContaining({
        $set: { whatsappVerificationStatus: "confirmed" },
      })
    );
    expect(mockPublish).toHaveBeenCalledWith("ORDER_UPDATED", {
      orderId: "ord_explicit_1",
      orderNumber: "OD-S4R-5555",
    });

    // 2. Negated cancel should NOT mark cancelled, and Step 2 must exclude terminal statuses
    mockFindOne.mockReturnValueOnce({
      sort: () => ({
        select: () => ({
          lean: () => ({
            exec: vi.fn().mockResolvedValue({
              _id: "ord_active_2",
              orderNumber: "OD-S4R-6666",
              status: "confirmed",
              whatsappVerificationStatus: "sent",
            }),
          }),
        }),
      }),
    });

    await OrderService.handleAiSensyIncomingWebhook({
      data: {
        customer: { phone_number: "9876543210" },
        message: { text: { body: "Please don't cancel my order" } },
      },
    });
    expect(mockFindOne).toHaveBeenLastCalledWith(
      expect.objectContaining({
        whatsappVerificationStatus: "sent",
        status: { $nin: ["cancelled", "failed", "refunded", "delivered"] },
      })
    );
    expect(mockFindByIdAndUpdate).toHaveBeenLastCalledWith(
      "ord_active_2",
      expect.objectContaining({
        $set: { whatsappVerificationStatus: "replied" },
      })
    );

    // 3. Negated confirm should NOT mark confirmed
    mockFindOne.mockReturnValueOnce({
      sort: () => ({
        select: () => ({
          lean: () => ({
            exec: vi.fn().mockResolvedValue({
              _id: "ord_active_3",
              orderNumber: "OD-S4R-7777",
              status: "confirmed",
              whatsappVerificationStatus: "sent",
            }),
          }),
        }),
      }),
    });

    await OrderService.handleAiSensyIncomingWebhook({
      data: {
        customer: { phone_number: "9876543210" },
        message: { text: { body: "Do not confirm yet" } },
      },
    });
    expect(mockFindByIdAndUpdate).toHaveBeenLastCalledWith(
      "ord_active_3",
      expect.objectContaining({
        $set: { whatsappVerificationStatus: "replied" },
      })
    );

    // 4. Genuine cancel DOES mark cancelled
    mockFindOne.mockReturnValueOnce({
      sort: () => ({
        select: () => ({
          lean: () => ({
            exec: vi.fn().mockResolvedValue({
              _id: "ord_active_4",
              orderNumber: "OD-S4R-8888",
              status: "confirmed",
              whatsappVerificationStatus: "sent",
            }),
          }),
        }),
      }),
    });

    await OrderService.handleAiSensyIncomingWebhook({
      data: {
        customer: { phone_number: "9876543210" },
        message: { text: { body: "No, cancel my order" } },
      },
    });
    expect(mockFindByIdAndUpdate).toHaveBeenLastCalledWith(
      "ord_active_4",
      expect.objectContaining({
        $set: { whatsappVerificationStatus: "cancelled" },
      })
    );
  });

  it("sets confirmedWaSentAt on manual admin confirmation when missing and publishes ORDER_UPDATED with orderNumber", async () => {
    vi.mocked(OrderRepository.findById).mockResolvedValue({
      _id: "65f1234567890abcdef99999",
      orderNumber: "OD-S4R-MAN1",
      status: "confirmed",
      shippingAddress: { fullName: "Vikram", phone: "9876543210" },
    } as any);
    mockSendVerification.mockResolvedValue({ sent: true, provider: "meta" });

    const res = await OrderService.adminSendWhatsAppConfirmation("65f1234567890abcdef99999");
    expect(res).toEqual({ sent: true });
    expect(mockFindByIdAndUpdate).toHaveBeenCalledWith(
      "65f1234567890abcdef99999",
      expect.objectContaining({
        $set: expect.objectContaining({
          whatsappVerificationStatus: "sent",
          confirmedWaSentAt: expect.any(Date),
        }),
      })
    );
    expect(mockPublish).toHaveBeenCalledWith("ORDER_UPDATED", {
      orderId: "65f1234567890abcdef99999",
      orderNumber: "OD-S4R-MAN1",
    });
  });

  it("rolls back confirmedEmailSentAt when addEmailJob throws (no false Sent timestamp on SES failure)", async () => {
    const emailQueueMod = await import("../../../core/queue/email.queue");
    const addEmailSpy = vi
      .spyOn(emailQueueMod, "addEmailJob")
      .mockRejectedValueOnce(new Error("AWS SES credentials are not configured"));
    mockFindOneAndUpdate.mockReturnValueOnce({
      lean: () => ({ exec: vi.fn().mockResolvedValue({ _id: "65f1234567890abcdef11111" }) }),
    });
    try {
      await (OrderService as any).dispatchOrderConfirmationEmail({
        _id: "65f1234567890abcdef11111",
        orderNumber: "OD-S4R-EMAIL-FAIL",
        guestEmail: "rider@example.com",
        items: [],
        pricing: { total: 1000 },
        shippingAddress: { fullName: "Vikram", phone: "9876543210" },
      });
      expect(mockFindOneAndUpdate).toHaveBeenCalledTimes(1);
      expect(mockUpdateOne).toHaveBeenCalledWith(
        { _id: "65f1234567890abcdef11111" },
        { $unset: { confirmedEmailSentAt: 1 } }
      );
    } finally {
      addEmailSpy.mockRestore();
    }
  });
});
