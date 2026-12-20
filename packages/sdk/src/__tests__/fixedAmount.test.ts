import fc from "fast-check";
import {
  parseScaledAmount,
  serializeScaledAmount,
  sumAmounts,
  roundForDisplay,
} from "../fixedAmount";

describe("SDK fixedAmount (#622)", () => {
  describe("parse/serialize round-trip", () => {
    it("is canonical and stable", () => {
      fc.assert(
        fc.property(fc.integer({ min: 0, max: 10 ** 9 }), (n) => {
          const units = parseScaledAmount(String(n), 7);
          expect(serializeScaledAmount(units, 7)).toBe(String(n));
        })
      );
    });

    it("handles fractional values exactly", () => {
      expect(parseScaledAmount("0.1", 7)).toBe(1_000_000n);
      expect(parseScaledAmount("0.2", 7)).toBe(2_000_000n);
      expect(serializeScaledAmount(3_000_000n, 7)).toBe("0.3");
    });

    it("rejects precision beyond the asset", () => {
      expect(() => parseScaledAmount("0.00000001", 7)).toThrow(
        /exceeds precision/
      );
    });
  });

  describe("sumAmounts", () => {
    it("sums 0.1 + 0.2 without float drift", () => {
      expect(sumAmounts(["0.1", "0.2"], 7)).toBe("0.3");
    });

    it("handles dust and large values", () => {
      expect(sumAmounts(["0.0000001", "0.0000002"], 7)).toBe("0.0000003");
      expect(sumAmounts(["999999999.9999999", "0.0000001"], 7)).toBe(
        "1000000000"
      );
    });

    it("is exact for many terms (no float accumulation error)", () => {
      const terms = Array.from({ length: 1000 }, () => "0.0000001");
      expect(sumAmounts(terms, 7)).toBe("0.0001");
    });
  });

  describe("unsafe numeric amount rejection at API boundaries", () => {
    it("rejects unsafe amounts in SponsorshipTransactionBuilder.addSponsoredPayment", () => {
      const { SponsorshipTransactionBuilder } = require("../sponsorship");
      const keypair = require("@stellar/stellar-sdk").Keypair.random();
      const builder = new SponsorshipTransactionBuilder(
        keypair,
        "Test SDF Network ; September 2015"
      );

      builder.addBeginSponsorship({
        sponsor: keypair.publicKey(),
        sponsoredAccount: "GSPONSORED",
      });

      expect(() => {
        builder.addSponsoredPayment("GDEST", undefined, "123.123456789");
      }).toThrow(/Invalid amount.*7 decimal places/);

      expect(() => {
        builder.addSponsoredPayment("GDEST", undefined, "-5");
      }).toThrow(/Invalid amount/);

      expect(() => {
        builder.addSponsoredPayment("GDEST", undefined, "abc");
      }).toThrow(/Invalid amount/);
    });

    it("accepts valid amounts in SponsorshipTransactionBuilder.addSponsoredPayment", () => {
      const { SponsorshipTransactionBuilder } = require("../sponsorship");
      const keypair = require("@stellar/stellar-sdk").Keypair.random();
      const builder = new SponsorshipTransactionBuilder(
        keypair,
        "Test SDF Network ; September 2015"
      );

      builder.addBeginSponsorship({
        sponsor: keypair.publicKey(),
        sponsoredAccount: "GSPONSORED",
      });

      expect(() => {
        builder.addSponsoredPayment("GDEST", undefined, "100.1234567");
      }).not.toThrow();

      expect(() => {
        builder.addSponsoredPayment("GDEST", undefined, "0");
      }).not.toThrow();
    });

    it("rejects unsafe amounts in SponsorshipWorkflowBuilder.addPayment", () => {
      const { SponsorshipWorkflowBuilder } = require("../sponsorship");
      const builder = new SponsorshipWorkflowBuilder({
        sponsor: "GSPONSOR",
        sponsoredAccount: "GSPONSORED",
      });

      expect(() => {
        builder.addPayment("GDEST", "999.99999999");
      }).toThrow(/Invalid amount.*7 decimal places/);

      expect(() => {
        builder.addPayment("GDEST", "-100");
      }).toThrow(/Invalid amount/);
    });

    it("rejects numbers, exponent notation, and excess precision, and accepts zero", () => {
      const { parsePublicAmount } = require("../fixedAmount");
      const {
        isAmount,
        isPositiveAmount,
      } = require("../advancedOps/validation");
      const maxSafe = Number.MAX_SAFE_INTEGER;

      expect(() => parsePublicAmount(maxSafe, 7)).toThrow(
        /canonical decimal string/
      );
      expect(() => parsePublicAmount(maxSafe + 2, 7)).toThrow(
        /Unsafe numeric amount/
      );
      expect(() => parsePublicAmount(0.1, 7)).toThrow(/Unsafe numeric amount/);
      expect(() => parsePublicAmount("1e7", 7)).toThrow(/exponent notation/);
      expect(() => parsePublicAmount("0.00000001", 7)).toThrow(
        /exceeds precision/
      );
      expect(parsePublicAmount("0", 7)).toBe(0n);
      expect(parsePublicAmount("9007199254740993", 0)).toBe(9007199254740993n);

      expect(isAmount(maxSafe)).toBe(false);
      expect(isAmount("1e7")).toBe(false);
      expect(isAmount("0")).toBe(true);
      expect(isPositiveAmount("0")).toBe(false);
      expect(isPositiveAmount("0.0000001")).toBe(true);
      expect(isAmount("0.00000001")).toBe(false);
      expect(isPositiveAmount("9007199254740993")).toBe(true);
    });

    it("accepts valid amounts in SponsorshipWorkflowBuilder.addPayment", () => {
      const { SponsorshipWorkflowBuilder } = require("../sponsorship");
      const builder = new SponsorshipWorkflowBuilder({
        sponsor: "GSPONSOR",
        sponsoredAccount: "GSPONSORED",
      });

      expect(() => {
        builder.addPayment("GDEST", "50.5");
      }).not.toThrow();

      expect(() => {
        builder.addPayment("GDEST", "0.0000001");
      }).not.toThrow();
    });
  });

  describe("roundForDisplay (#1238)", () => {
    it("passes an exact amount through unchanged when nothing is dropped", () => {
      const units = parseScaledAmount("1.2345678", 7);
      expect(roundForDisplay(units, 7, 7)).toBe("1.2345678");
      expect(roundForDisplay(units, 7, 9)).toBe("1.2345678");
    });

    it("truncates toward zero under 'truncate', for both signs", () => {
      const units = parseScaledAmount("1.2399999", 7);
      expect(roundForDisplay(units, 7, 2, "truncate")).toBe("1.23");
      const negUnits = parseScaledAmount("-1.2399999", 7);
      expect(roundForDisplay(negUnits, 7, 2, "truncate")).toBe("-1.23");
    });

    it("rounds the common case up past the midpoint under every mode", () => {
      const units = parseScaledAmount("1.236", 3);
      expect(roundForDisplay(units, 3, 2, "halfAwayFromZero")).toBe("1.24");
      expect(roundForDisplay(units, 3, 2, "halfEven")).toBe("1.24");
    });

    it("rounds exactly halfway away from zero under 'halfAwayFromZero', for both signs", () => {
      const units = parseScaledAmount("1.25", 2);
      expect(roundForDisplay(units, 2, 1, "halfAwayFromZero")).toBe("1.3");
      const negUnits = parseScaledAmount("-1.25", 2);
      expect(roundForDisplay(negUnits, 2, 1, "halfAwayFromZero")).toBe("-1.3");
    });

    it("rounds exactly halfway to even under 'halfEven'", () => {
      // 1.25 -> kept digit 2 is even, stays 1.2; 1.35 -> kept digit 3 is odd, rounds to 1.4.
      expect(
        roundForDisplay(parseScaledAmount("1.25", 2), 2, 1, "halfEven")
      ).toBe("1.2");
      expect(
        roundForDisplay(parseScaledAmount("1.35", 2), 2, 1, "halfEven")
      ).toBe("1.4");
    });

    it("defaults to 'halfAwayFromZero' when no mode is given", () => {
      expect(roundForDisplay(parseScaledAmount("1.25", 2), 2, 1)).toBe("1.3");
    });

    it("carries a rounded-up remainder into the integer part", () => {
      expect(roundForDisplay(parseScaledAmount("1.999", 3), 3, 2)).toBe("2");
    });

    it("rejects an out-of-range decimals or displayDecimals argument", () => {
      expect(() => roundForDisplay(1n, -1, 0)).toThrow();
      expect(() => roundForDisplay(1n, 19, 0)).toThrow();
      expect(() => roundForDisplay(1n, 7, -1)).toThrow();
    });

    it("never produces a different output for the same input across repeated calls", () => {
      fc.assert(
        fc.property(
          fc.bigInt({ min: -(10n ** 15n), max: 10n ** 15n }),
          fc.integer({ min: 0, max: 18 }),
          fc.integer({ min: 0, max: 18 }),
          fc.constantFrom<"halfAwayFromZero" | "halfEven" | "truncate">(
            "halfAwayFromZero",
            "halfEven",
            "truncate"
          ),
          (units, decimals, displayDecimals, mode) => {
            const first = roundForDisplay(units, decimals, displayDecimals, mode);
            const second = roundForDisplay(units, decimals, displayDecimals, mode);
            expect(first).toBe(second);
          }
        )
      );
    });
  });
});
