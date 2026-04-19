import { describe, expect, it, vi } from "vitest";
import { retry, RetryPredicateRejectedError } from "../utils/retry";

describe("retry", () => {
  it("returns first success when no shouldAccept", async () => {
    const fn = vi.fn().mockResolvedValueOnce(42);
    await expect(retry(fn)).resolves.toBe(42);
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it("retries on throw then succeeds", async () => {
    const fn = vi
      .fn()
      .mockRejectedValueOnce(new Error("fail"))
      .mockResolvedValueOnce("ok");
    await expect(
      retry(fn, { maxAttempts: 3, baseDelayMs: 1 }),
    ).resolves.toBe("ok");
    expect(fn).toHaveBeenCalledTimes(2);
  });

  it("throws last error when all attempts throw", async () => {
    const err = new Error("final");
    const fn = vi.fn().mockRejectedValue(err);
    await expect(retry(fn, { maxAttempts: 2, baseDelayMs: 1 })).rejects.toBe(
      err,
    );
    expect(fn).toHaveBeenCalledTimes(2);
  });

  it("retries when shouldAccept returns false then accepts", async () => {
    let n = 0;
    const fn = vi.fn().mockImplementation(async () => {
      n++;
      return n;
    });
    await expect(
      retry(fn, {
        maxAttempts: 3,
        baseDelayMs: 1,
        shouldAccept: (r) => r === 2,
      }),
    ).resolves.toBe(2);
    expect(fn).toHaveBeenCalledTimes(2);
  });

  it("throws RetryPredicateRejectedError when predicate never accepts", async () => {
    const fn = vi.fn().mockResolvedValue(0);
    await expect(
      retry(fn, {
        maxAttempts: 2,
        baseDelayMs: 1,
        shouldAccept: () => false,
      }),
    ).rejects.toBeInstanceOf(RetryPredicateRejectedError);
  });
});
