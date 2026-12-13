import { describe, it, expect, vi, beforeEach } from "vitest";
import { errorHandler } from "../errorHandler";
import { ValidationError } from "../../errors/AppError";

vi.mock("../../utils/logger", () => ({
  logger: {
    error: vi.fn(),
    warn: vi.fn(),
    info: vi.fn(),
  },
}));

describe("errorHandler", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("maps Mongoose bufferCommands and ECONNREFUSED errors to 503 without leaking internals", async () => {
    const bufferErr = new Error(
      "Cannot call `users.findOne()` before initial connection is complete if `bufferCommands = false`. Make sure you `await mongoose.connect()` if you have `bufferCommands = false`."
    );
    const bufferRes = errorHandler(bufferErr);
    expect(bufferRes.status).toBe(503);
    const bufferBody = await bufferRes.json();
    expect(bufferBody.error).toBe("Service temporarily unavailable. Please try again in a moment.");

    const mongoErr = new Error("connect ECONNREFUSED 127.0.0.1:27017");
    mongoErr.name = "MongooseServerSelectionError";
    const mongoRes = errorHandler(mongoErr);
    expect(mongoRes.status).toBe(503);
    const mongoBody = await mongoRes.json();
    expect(mongoBody.error).toBe("Service temporarily unavailable. Please try again in a moment.");
  });

  it("never leaks raw unhandled Error messages on 500", async () => {
    const res = errorHandler(new Error("Internal SQL/DB secret detail"));
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.error).toBe("Something went wrong on our end. Please try again shortly.");
  });

  it("preserves operational AppError messages and status codes", async () => {
    const res = errorHandler(new ValidationError("Invalid email address"));
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error).toBe("Invalid email address");
  });
});
