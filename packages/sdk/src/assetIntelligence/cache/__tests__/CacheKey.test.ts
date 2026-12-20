import { CacheKey } from "../CacheKey";
import { Asset, CompatibilityContext } from "../../core/types";

function makeAsset(overrides: Partial<Asset> = {}): Asset {
  return {
    code: "USDC",
    issuer: "GISSUERAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA",
    network: "public",
    ...overrides,
  };
}

describe("CacheKey (#1324: canonical network + issuer identity)", () => {
  describe("forDataType", () => {
    it("produces the same key for equivalent assets with different casing/whitespace", () => {
      const a = makeAsset({ code: " usdc ", network: "PUBLIC" as Asset["network"] });
      const b = makeAsset({ code: "USDC", network: "public" });
      expect(CacheKey.forDataType(a, "general")).toBe(CacheKey.forDataType(b, "general"));
    });

    it("never collides across different networks for the same code/issuer", () => {
      const publicKey = CacheKey.forDataType(makeAsset({ network: "public" }), "general");
      const testnetKey = CacheKey.forDataType(makeAsset({ network: "testnet" }), "general");
      expect(publicKey).not.toBe(testnetKey);
    });

    it("never collides across different issuers for the same code/network", () => {
      const issuerA = CacheKey.forDataType(
        makeAsset({ issuer: "GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA" }),
        "general"
      );
      const issuerB = CacheKey.forDataType(
        makeAsset({ issuer: "GBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB" }),
        "general"
      );
      expect(issuerA).not.toBe(issuerB);
    });

    it("never collides across different data types for the same asset", () => {
      const asset = makeAsset();
      expect(CacheKey.forDataType(asset, "general")).not.toBe(
        CacheKey.forDataType(asset, "metadata")
      );
    });

    it("treats a native asset (no issuer) distinctly from an issued asset with the same code", () => {
      const native = CacheKey.forDataType(makeAsset({ issuer: undefined, code: "XLM" }), "general");
      const issued = CacheKey.forDataType(makeAsset({ code: "XLM" }), "general");
      expect(native).not.toBe(issued);
    });

    it("rejects an asset missing a code", () => {
      expect(() =>
        CacheKey.forDataType({ network: "public" } as unknown as Asset, "general")
      ).toThrow();
    });

    it("rejects an asset missing a network", () => {
      expect(() =>
        CacheKey.forDataType({ code: "USDC" } as unknown as Asset, "general")
      ).toThrow();
    });

    it("rejects an asset whose identifiers contain a cache-key delimiter", () => {
      expect(() => CacheKey.forDataType(makeAsset({ code: "US:DC" }), "general")).toThrow();
      expect(() =>
        CacheKey.forDataType(makeAsset({ issuer: "G|BADISSUER" }), "general")
      ).toThrow();
    });
  });

  describe("forCompatibility", () => {
    it("includes the compatibility context in the derived key", () => {
      const asset = makeAsset();
      const ctxA: CompatibilityContext = { network: "public", operation: "payment" };
      const ctxB: CompatibilityContext = { network: "public", operation: "create_account" };
      expect(CacheKey.forCompatibility(asset, ctxA)).not.toBe(
        CacheKey.forCompatibility(asset, ctxB)
      );
    });
  });

  describe("withSuffix", () => {
    it("produces distinct keys for distinct suffixes on the same asset/data type", () => {
      const asset = makeAsset();
      expect(CacheKey.withSuffix(asset, "general", "a")).not.toBe(
        CacheKey.withSuffix(asset, "general", "b")
      );
    });
  });
});
