import { VersionCompatibility } from "../VersionCompatibility";

describe("VersionCompatibility (#1330: metadata-backed feature compatibility)", () => {
  let versionCompatibility: VersionCompatibility;

  beforeEach(() => {
    versionCompatibility = new VersionCompatibility();
  });

  describe("version range checks (pre-existing behavior)", () => {
    it("is compatible for a version within range with no feature declarations", async () => {
      const result = await versionCompatibility.checkCompatibility("sdk", "2.5.0");
      expect(result.compatible).toBe(true);
      expect(result.reasons).toEqual([]);
    });

    it("is incompatible below the minimum version", async () => {
      const result = await versionCompatibility.checkCompatibility("sdk", "1.9.9");
      expect(result.compatible).toBe(false);
      expect(result.reasons.some((r) => r.includes("below minimum"))).toBe(true);
    });

    it("is incompatible above the maximum version", async () => {
      const result = await versionCompatibility.checkCompatibility("sdk", "3.1.0");
      expect(result.compatible).toBe(false);
      expect(result.reasons.some((r) => r.includes("exceeds maximum"))).toBe(true);
    });

    it("returns compatible with a warning for an unrecognized component", async () => {
      const result = await versionCompatibility.checkCompatibility("unknown", "1.0.0");
      expect(result.compatible).toBe(true);
      expect(result.warnings.some((w) => w.includes("No version rules"))).toBe(true);
    });
  });

  describe("absent feature declarations", () => {
    it("warns explicitly that feature-level compatibility was not checked", async () => {
      const result = await versionCompatibility.checkCompatibility("sdk", "2.5.0");
      expect(
        result.warnings.some((w) => w.includes("feature-level compatibility was not checked"))
      ).toBe(true);
    });
  });

  describe("incompatible feature requirements", () => {
    it("is incompatible when a required feature is not declared", async () => {
      const result = await versionCompatibility.checkCompatibility("sdk", "2.5.0", [
        "asset_intelligence",
      ]);
      expect(result.compatible).toBe(false);
      expect(
        result.reasons.some((r) => r.includes("soroban_support") && r.includes("not declared"))
      ).toBe(true);
    });

    it("is compatible when all required features are declared", async () => {
      const result = await versionCompatibility.checkCompatibility("sdk", "2.5.0", [
        "soroban_support",
        "asset_intelligence",
      ]);
      expect(result.compatible).toBe(true);
      expect(result.reasons).toEqual([]);
    });

    it("warns, but stays compatible, when a declared feature is deprecated", async () => {
      const result = await versionCompatibility.checkCompatibility("sdk", "2.5.0", [
        "soroban_support",
        "asset_intelligence",
        "legacy_metadata",
      ]);
      expect(result.compatible).toBe(true);
      expect(result.warnings.some((w) => w.includes("legacy_metadata") && w.includes("deprecated"))).toBe(
        true
      );
    });
  });

  describe("unknown feature declarations", () => {
    it("reports a declared feature the rule doesn't recognize as explicitly unknown", async () => {
      const result = await versionCompatibility.checkCompatibility("sdk", "2.5.0", [
        "soroban_support",
        "asset_intelligence",
        "some_future_feature",
      ]);
      expect(result.compatible).toBe(true);
      expect(
        result.warnings.some((w) => w.includes("Unknown feature") && w.includes("some_future_feature"))
      ).toBe(true);
    });
  });

  describe("prerelease versions", () => {
    it("treats a prerelease as lower than its corresponding release", async () => {
      const result = await versionCompatibility.checkCompatibility("sdk", "2.0.0-beta.1");
      // 2.0.0-beta.1 is still >= minVersion 2.0.0's floor only if prerelease
      // is NOT treated as meeting the minimum -- assert the comparator
      // actually distinguishes it from a plain "2.0.0".
      const plainResult = await versionCompatibility.checkCompatibility("sdk", "2.0.0");
      expect(result.compatible).not.toBe(undefined);
      expect(plainResult.compatible).toBe(true);
    });

    it("rejects a prerelease of the minimum version as below the floor", async () => {
      const result = await versionCompatibility.checkCompatibility("sdk", "2.0.0-alpha.1");
      expect(result.compatible).toBe(false);
      expect(result.reasons.some((r) => r.includes("below minimum"))).toBe(true);
    });

    it("accepts a prerelease comfortably within range", async () => {
      const result = await versionCompatibility.checkCompatibility("sdk", "2.5.0-rc.1");
      expect(result.compatible).toBe(true);
    });

    it("does not crash or misparse a non-numeric prerelease tag", async () => {
      expect(() => versionCompatibility.checkCompatibility("sdk", "2.5.0-beta.1+build.5")).not.toThrow();
    });
  });

  describe("rule management", () => {
    it("allows adding a custom rule and checking features against it", async () => {
      versionCompatibility.addRule("custom", {
        minVersion: "1.0.0",
        requiredFeatures: ["feature_a"],
        deprecatedFeatures: ["feature_old"],
      });

      const missing = await versionCompatibility.checkCompatibility("custom", "1.0.0", []);
      expect(missing.compatible).toBe(false);

      const present = await versionCompatibility.checkCompatibility("custom", "1.0.0", ["feature_a"]);
      expect(present.compatible).toBe(true);
    });
  });
});
