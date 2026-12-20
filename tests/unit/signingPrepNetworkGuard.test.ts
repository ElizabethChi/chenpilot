/**
 * Covers mainnet/testnet configuration mismatch failures (#1261).
 *
 * `prepareSignedTransaction`'s network guard (`assertNetworkMatches` in
 * signingPrep.ts) is the only place in this codebase that refuses to sign a
 * transaction outright because its embedded network passphrase disagrees
 * with the client's configured network -- exactly the "cross-network inputs
 * rejected before signing" property this issue asks for. It had no test
 * coverage before this change.
 */
import * as StellarSdk from "@stellar/stellar-sdk";
import {
  prepareSignedTransaction,
  SigningContext,
} from "../../src/services/soroban/signingPrep";
import { NetworkMismatchError } from "../../src/services/soroban/errors";
import { NETWORK_PASSPHRASES, SorobanNetwork } from "../../src/services/soroban/sdkAdapter";
import type { SimulationSuccess } from "../../src/services/soroban/sdkAdapter";

/** Builds a minimal, real signed-nothing transaction for the given network. */
function buildTransaction(network: SorobanNetwork): StellarSdk.Transaction {
  const source = StellarSdk.Keypair.random();
  const account = new StellarSdk.Account(source.publicKey(), "100");
  const tx = new StellarSdk.TransactionBuilder(account, {
    fee: StellarSdk.BASE_FEE,
    networkPassphrase: NETWORK_PASSPHRASES[network],
  })
    .addOperation(
      StellarSdk.Operation.payment({
        destination: source.publicKey(),
        asset: StellarSdk.Asset.native(),
        amount: "1",
      })
    )
    .setTimeout(30)
    .build();
  return tx;
}

const EMPTY_SIM: SimulationSuccess = { result: { auth: [] } };

function contextFor(network: SorobanNetwork): SigningContext {
  return { network, secretKey: StellarSdk.Keypair.random().secret() };
}

describe("signingPrep network mismatch guard (#1261)", () => {
  it("refuses to sign a mainnet-built transaction against a testnet context", () => {
    const tx = buildTransaction("mainnet");

    expect(() =>
      prepareSignedTransaction(tx, EMPTY_SIM, contextFor("testnet"))
    ).toThrow(NetworkMismatchError);
  });

  it("refuses to sign a testnet-built transaction against a mainnet context", () => {
    const tx = buildTransaction("testnet");

    expect(() =>
      prepareSignedTransaction(tx, EMPTY_SIM, contextFor("mainnet"))
    ).toThrow(NetworkMismatchError);
  });

  it("reports both the expected and the transaction's actual network on mismatch", () => {
    const tx = buildTransaction("mainnet");

    try {
      prepareSignedTransaction(tx, EMPTY_SIM, contextFor("testnet"));
      fail("expected prepareSignedTransaction to throw");
    } catch (err) {
      expect(err).toBeInstanceOf(NetworkMismatchError);
      const mismatch = err as NetworkMismatchError;
      expect(mismatch.expectedNetwork).toBe("testnet");
      expect(mismatch.transactionNetwork).toBe(NETWORK_PASSPHRASES.mainnet);
    }
  });

  it("never reaches signing when the network is mismatched (no XDR is produced)", () => {
    const tx = buildTransaction("mainnet");
    const spy = jest.spyOn(tx, "sign" as never);

    expect(() =>
      prepareSignedTransaction(tx, EMPTY_SIM, contextFor("testnet"))
    ).toThrow(NetworkMismatchError);
    expect(spy).not.toHaveBeenCalled();

    spy.mockRestore();
  });

  it("boundary: does not raise a network-mismatch error for a transaction with no embedded passphrase", () => {
    // TransactionBuilder always stamps a networkPassphrase, so to exercise the
    // "transactionPassphrase is empty/undefined" boundary in assertNetworkMatches
    // directly, decode the envelope without a network context and re-wrap it.
    const tx = buildTransaction("testnet");
    const xdr = tx.toEnvelope().toXDR("base64");
    const untaggedTx = new StellarSdk.Transaction(xdr, "");

    expect((untaggedTx as unknown as { networkPassphrase?: string }).networkPassphrase).toBe("");

    // The network guard must not be what rejects this -- whatever error (or
    // success) comes from the rest of prepareSignedTransaction's pipeline,
    // it must not be a NetworkMismatchError.
    try {
      prepareSignedTransaction(untaggedTx, EMPTY_SIM, contextFor("mainnet"));
    } catch (err) {
      expect(err).not.toBeInstanceOf(NetworkMismatchError);
    }
  });
});
