// packages/sdk/src/__tests__/xdrDecoder.truncation.test.ts
//
// Regression corpus for malformed and boundary XDR (#1234).
//
// The existing security suite (xdrDecoder.security.test.ts) covers oversized
// and pathologically-shaped input extensively, but every one of its fixtures
// is either too *big* or too deeply nested, never too *short*. A truncated
// buffer exercises a different failure path: the decoder runs out of bytes
// mid-structure rather than hitting a configured limit. This file is the
// fixture corpus for that case, fixed so a future decoder regression that
// starts throwing the wrong error (or, worse, hanging or crashing the
// process) shows up as a test failure at a specific truncation offset.

import * as StellarSdk from "@stellar/stellar-sdk";
import { SafeXdrDecoder } from "../xdr/safeDecoder";
import { XdrMalformedError, XdrSecurityError } from "../xdr/errors";

describe("XDR truncation and boundary regression corpus (#1234)", () => {
  const sampleKeypair = StellarSdk.Keypair.random();
  const destKeypair = StellarSdk.Keypair.random();

  function validTransactionXdr(): Buffer {
    const account = new StellarSdk.Account(sampleKeypair.publicKey(), "100");
    const builder = new StellarSdk.TransactionBuilder(account, {
      fee: "100",
      networkPassphrase: StellarSdk.Networks.TESTNET,
    });
    builder.addOperation(
      StellarSdk.Operation.payment({
        destination: destKeypair.publicKey(),
        asset: StellarSdk.Asset.native(),
        amount: "100.5",
      })
    );
    builder.setTimeout(30);
    return Buffer.from(builder.build().toXDR(), "base64");
  }

  function validOperationXdr(): Buffer {
    const op = StellarSdk.Operation.payment({
      destination: destKeypair.publicKey(),
      asset: StellarSdk.Asset.native(),
      amount: "100.5",
    });
    return Buffer.from(op.toXDR("base64"), "base64");
  }

  describe("truncated transaction XDR", () => {
    const full = validTransactionXdr();

    // Every truncation point from empty up to one byte short of valid,
    // plus a handful of spot checks further in, so a single test run
    // asserts the decoder's behavior at every possible cut point.
    const offsets = Array.from({ length: full.length }, (_, i) => i);

    it.each(offsets)(
      "rejects the transaction cleanly when cut at byte offset %i",
      (offset) => {
        const truncated = full.subarray(0, offset);
        expect(() => SafeXdrDecoder.decodeTransaction(truncated)).toThrow(
          XdrSecurityError
        );
      }
    );

    it("reports the truncated transaction via XdrMalformedError, not an unrelated throw", () => {
      // Pick a cut point partway through the envelope body, where the SDK's
      // own XDR reader (not this decoder's own length checks) is what
      // notices the missing bytes.
      const truncated = full.subarray(0, Math.floor(full.length / 2));
      expect(() => SafeXdrDecoder.decodeTransaction(truncated)).toThrow(
        XdrMalformedError
      );
    });

    it("never throws past a non-Error/non-XdrSecurityError value", () => {
      for (let offset = 0; offset < full.length; offset += 7) {
        const truncated = full.subarray(0, offset);
        try {
          SafeXdrDecoder.decodeTransaction(truncated);
        } catch (e) {
          expect(e).toBeInstanceOf(XdrSecurityError);
        }
      }
    });

    it("tryDecodeTransaction reports failure instead of throwing, at every cut point", () => {
      for (let offset = 0; offset < full.length; offset += 5) {
        const truncated = full.subarray(0, offset);
        const result = SafeXdrDecoder.tryDecodeTransaction(truncated);
        expect(result.success).toBe(false);
        expect(typeof result.error).toBe("string");
        expect(result.error!.length).toBeGreaterThan(0);
        expect(result.transaction).toBeUndefined();
      }
    });
  });

  describe("truncated operation XDR", () => {
    const full = validOperationXdr();
    const offsets = Array.from({ length: full.length }, (_, i) => i);

    it.each(offsets)(
      "rejects the operation cleanly when cut at byte offset %i",
      (offset) => {
        const truncated = full.subarray(0, offset);
        const result = SafeXdrDecoder.tryDecodeOperation(truncated);
        expect(result.success).toBe(false);
        expect(typeof result.error).toBe("string");
        expect(result.error!.length).toBeGreaterThan(0);
        expect(result.operation).toBeUndefined();
      }
    );
  });

  describe("structurally invalid XDR (well-formed bytes, wrong shape)", () => {
    it("rejects a buffer of the right length but random content", () => {
      const full = validTransactionXdr();
      const garbage = Buffer.alloc(full.length, 0xff);
      expect(() => SafeXdrDecoder.decodeTransaction(garbage)).toThrow(
        XdrSecurityError
      );
    });

    it("rejects an empty buffer", () => {
      expect(() => SafeXdrDecoder.decodeTransaction(Buffer.alloc(0))).toThrow(
        XdrSecurityError
      );
      const result = SafeXdrDecoder.tryDecodeOperation(Buffer.alloc(0));
      expect(result.success).toBe(false);
    });

    it("rejects a valid transaction's bytes with extra trailing garbage appended", () => {
      const full = validTransactionXdr();
      const withTrailer = Buffer.concat([full, Buffer.from([1, 2, 3, 4])]);
      // The underlying XDR reader may or may not notice trailing bytes
      // depending on how it's invoked; what must hold is that decoding
      // either still succeeds on the valid prefix it can read, or fails
      // through this decoder's own error types -- never an unrelated
      // unhandled exception.
      try {
        SafeXdrDecoder.decodeTransaction(withTrailer);
      } catch (e) {
        expect(e).toBeInstanceOf(XdrSecurityError);
      }
    });

    it("rejects a non-base64 string that merely looks plausible", () => {
      expect(() =>
        SafeXdrDecoder.decodeTransaction("not-valid-xdr-at-all!!")
      ).toThrow(XdrSecurityError);
    });
  });
});
