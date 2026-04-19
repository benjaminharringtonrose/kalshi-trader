import { describe, expect, it } from "vitest";
import { apiErrorLogFields, formatApiError } from "../services/kalshi-api-error";

describe("formatApiError", () => {
  it("formats axios-like Kalshi error body", () => {
    const err = {
      response: {
        status: 400,
        data: {
          code: "bad_request",
          message: "invalid price",
          details: "yes_price",
          service: "trade",
        },
      },
    };
    const s = formatApiError(err);
    expect(s).toContain("400");
    expect(s).toContain("bad_request");
    expect(s).toContain("invalid price");
  });

  it("falls back to Error.message", () => {
    expect(formatApiError(new Error("plain"))).toBe("plain");
  });
});

describe("apiErrorLogFields", () => {
  it("extracts structured fields", () => {
    const err = {
      response: {
        status: 409,
        data: { code: "duplicate", message: "client_order_id" },
      },
    };
    expect(apiErrorLogFields(err)).toEqual({
      httpStatus: 409,
      kalshiCode: "duplicate",
      kalshiMessage: "client_order_id",
    });
  });
});
