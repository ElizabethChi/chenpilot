import { parseStrictPositiveInteger, parseStrictBoundedInteger } from "./strictInput";

describe("parseStrictPositiveInteger", () => {
  it("accepts a plain digit string", () => {
    expect(parseStrictPositiveInteger("5")).toBe(5);
  });

  it("accepts zero", () => {
    expect(parseStrictPositiveInteger("0")).toBe(0);
  });

  it("accepts a value surrounded by whitespace", () => {
    expect(parseStrictPositiveInteger("  42  ")).toBe(42);
  });

  it("rejects a fraction", () => {
    expect(parseStrictPositiveInteger("5.5")).toBeNull();
  });

  it("rejects a leading plus sign", () => {
    expect(parseStrictPositiveInteger("+5")).toBeNull();
  });

  it("rejects a leading minus sign", () => {
    expect(parseStrictPositiveInteger("-5")).toBeNull();
  });

  it("rejects trailing non-digit text", () => {
    expect(parseStrictPositiveInteger("5abc")).toBeNull();
  });

  it("rejects leading non-digit text", () => {
    expect(parseStrictPositiveInteger("abc5")).toBeNull();
  });

  it("rejects empty input", () => {
    expect(parseStrictPositiveInteger("")).toBeNull();
  });

  it("rejects whitespace-only input", () => {
    expect(parseStrictPositiveInteger("   ")).toBeNull();
  });

  it("rejects a digit string longer than the max digit length", () => {
    expect(parseStrictPositiveInteger("1234567890123456")).toBeNull();
  });

  it("accepts a digit string at the max digit length that is still a safe integer", () => {
    expect(parseStrictPositiveInteger("123456789012345")).toBe(123456789012345);
  });

  it("rejects scientific notation", () => {
    expect(parseStrictPositiveInteger("5e3")).toBeNull();
  });

  it("rejects hex-looking input", () => {
    expect(parseStrictPositiveInteger("0x5")).toBeNull();
  });
});

describe("parseStrictBoundedInteger", () => {
  it("accepts a value at the lower bound", () => {
    expect(parseStrictBoundedInteger("1", 1, 10)).toBe(1);
  });

  it("accepts a value at the upper bound", () => {
    expect(parseStrictBoundedInteger("10", 1, 10)).toBe(10);
  });

  it("rejects a value below the lower bound", () => {
    expect(parseStrictBoundedInteger("0", 1, 10)).toBeNull();
  });

  it("rejects a value above the upper bound", () => {
    expect(parseStrictBoundedInteger("11", 1, 10)).toBeNull();
  });

  it("rejects anything parseStrictPositiveInteger would reject", () => {
    expect(parseStrictBoundedInteger("5.5", 1, 10)).toBeNull();
    expect(parseStrictBoundedInteger("+5", 1, 10)).toBeNull();
    expect(parseStrictBoundedInteger("5abc", 1, 10)).toBeNull();
  });
});
