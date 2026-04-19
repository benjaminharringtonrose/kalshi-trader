import { describe, expect, it } from "vitest";
import { stableJson } from "../utils/stable-json";

describe("stableJson", () => {
  it("is independent of object key insertion order", () => {
    const a = { z: 1, a: { m: 2, b: 3 } };
    const b = { a: { b: 3, m: 2 }, z: 1 };
    expect(stableJson(a)).toBe(stableJson(b));
  });

  it("handles arrays and primitives", () => {
    expect(stableJson([3, 1, 2])).toBe(stableJson([3, 1, 2]));
    expect(stableJson(null)).toBe("null");
  });
});
