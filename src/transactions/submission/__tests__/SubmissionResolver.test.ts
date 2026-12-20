import { SubmissionResolver, ResolvableSubmission } from "../SubmissionResolver";
import {
  SubmissionGateway,
  LedgerTransaction,
  ProviderUnavailableError,
} from "../SubmissionGateway";
import { SubmissionState } from "../SubmissionState";

function makeGateway(overrides: Partial<SubmissionGateway> = {}): jest.Mocked<SubmissionGateway> {
  return {
    submit: jest.fn(),
    findTransactionByHash: jest.fn().mockResolvedValue(null),
    getAccountSequence: jest.fn().mockResolvedValue("0"),
    getLatestLedgerCloseTime: jest.fn().mockResolvedValue(0),
    ...overrides,
  } as jest.Mocked<SubmissionGateway>;
}

const submission = (overrides: Partial<ResolvableSubmission> = {}): ResolvableSubmission => ({
  id: "sub-1",
  transactionHash: "hash-1",
  sourceAccount: "GACCOUNT",
  sequenceNumber: "10",
  maxTime: "1000",
  ...overrides,
});

describe("SubmissionResolver", () => {
  describe("a timed-out submission later reconciling to its real ledger result", () => {
    it("finalizes once the provider later reports the transaction as successful", async () => {
      const ledgerTx: LedgerTransaction = {
        hash: "hash-1",
        ledger: 555,
        successful: true,
        resultXdr: "AAAA",
      };
      const gateway = makeGateway({
        findTransactionByHash: jest.fn().mockResolvedValue(ledgerTx),
      });
      const resolver = new SubmissionResolver(gateway);

      await expect(resolver.resolve(submission())).resolves.toEqual({
        state: SubmissionState.FINALIZED,
        reason: "found_by_hash",
        ledger: 555,
        resultXdr: "AAAA",
      });
    });

    it("marks the submission rejected when it later surfaces as a failed-in-ledger transaction", async () => {
      const ledgerTx: LedgerTransaction = {
        hash: "hash-1",
        ledger: 555,
        successful: false,
        resultXdr: "BBBB",
      };
      const gateway = makeGateway({
        findTransactionByHash: jest.fn().mockResolvedValue(ledgerTx),
      });
      const resolver = new SubmissionResolver(gateway);

      await expect(resolver.resolve(submission())).resolves.toEqual({
        state: SubmissionState.REJECTED,
        reason: "failed_in_ledger",
        ledger: 555,
        resultXdr: "BBBB",
      });
    });

    it("marks the submission rejected when another envelope consumed the sequence slot", async () => {
      const gateway = makeGateway({
        findTransactionByHash: jest.fn().mockResolvedValue(null),
        getAccountSequence: jest.fn().mockResolvedValue("11"),
      });
      const resolver = new SubmissionResolver(gateway);

      await expect(
        resolver.resolve(submission({ sequenceNumber: "10" }))
      ).resolves.toEqual({
        state: SubmissionState.REJECTED,
        reason: "sequence_consumed_by_another_transaction",
      });
    });

    it("expires the submission once close time passes maxTime plus the grace window", async () => {
      const gateway = makeGateway({
        findTransactionByHash: jest.fn().mockResolvedValue(null),
        getAccountSequence: jest.fn().mockResolvedValue("5"),
        getLatestLedgerCloseTime: jest.fn().mockResolvedValue(1061),
      });
      const resolver = new SubmissionResolver(gateway);

      await expect(
        resolver.resolve(submission({ sequenceNumber: "10", maxTime: "1000" }))
      ).resolves.toEqual({ state: SubmissionState.EXPIRED, reason: "time_bounds_elapsed" });
    });

    it("stays unknown right at the edge of the expiry grace window (boundary)", async () => {
      const gateway = makeGateway({
        findTransactionByHash: jest.fn().mockResolvedValue(null),
        getAccountSequence: jest.fn().mockResolvedValue("5"),
        getLatestLedgerCloseTime: jest.fn().mockResolvedValue(1060),
      });
      const resolver = new SubmissionResolver(gateway);

      await expect(
        resolver.resolve(submission({ sequenceNumber: "10", maxTime: "1000" }))
      ).resolves.toEqual({ state: SubmissionState.UNKNOWN, reason: "within_time_bounds" });
    });

    it("stays unknown while still within time bounds, so callers can poll again later", async () => {
      const gateway = makeGateway({
        findTransactionByHash: jest.fn().mockResolvedValue(null),
        getAccountSequence: jest.fn().mockResolvedValue("5"),
        getLatestLedgerCloseTime: jest.fn().mockResolvedValue(500),
      });
      const resolver = new SubmissionResolver(gateway);

      await expect(
        resolver.resolve(submission({ sequenceNumber: "10", maxTime: "1000" }))
      ).resolves.toEqual({ state: SubmissionState.UNKNOWN, reason: "within_time_bounds" });
    });

    it("cannot prove expiry for a submission with no time bounds", async () => {
      const gateway = makeGateway({
        findTransactionByHash: jest.fn().mockResolvedValue(null),
        getAccountSequence: jest.fn().mockResolvedValue("5"),
      });
      const resolver = new SubmissionResolver(gateway);

      await expect(
        resolver.resolve(submission({ sequenceNumber: "10", maxTime: null }))
      ).resolves.toEqual({ state: SubmissionState.UNKNOWN, reason: "no_time_bounds" });

      await expect(
        resolver.resolve(submission({ sequenceNumber: "10", maxTime: "0" }))
      ).resolves.toEqual({ state: SubmissionState.UNKNOWN, reason: "no_time_bounds" });
    });
  });

  describe("provider failure and boundary conditions", () => {
    it("defers resolution as unknown when the provider is unavailable", async () => {
      const gateway = makeGateway({
        findTransactionByHash: jest
          .fn()
          .mockRejectedValue(new ProviderUnavailableError("horizon down")),
      });
      const resolver = new SubmissionResolver(gateway);

      await expect(resolver.resolve(submission())).resolves.toEqual({
        state: SubmissionState.UNKNOWN,
        reason: "provider_unavailable",
      });
    });

    it("treats an unexpected error as an unknown resolution rather than throwing", async () => {
      const gateway = makeGateway({
        findTransactionByHash: jest.fn().mockRejectedValue(new Error("boom")),
      });
      const resolver = new SubmissionResolver(gateway);

      await expect(resolver.resolve(submission())).resolves.toEqual({
        state: SubmissionState.UNKNOWN,
        reason: "resolution_error",
      });
    });

    it("prefers hash evidence over sequence-consumption evidence when both are available", async () => {
      const ledgerTx: LedgerTransaction = {
        hash: "hash-1",
        ledger: 42,
        successful: true,
      };
      const gateway = makeGateway({
        findTransactionByHash: jest.fn().mockResolvedValue(ledgerTx),
        getAccountSequence: jest.fn().mockResolvedValue("999"),
      });
      const resolver = new SubmissionResolver(gateway);

      const result = await resolver.resolve(submission({ sequenceNumber: "10" }));
      expect(result.state).toBe(SubmissionState.FINALIZED);
      expect(gateway.getAccountSequence).not.toHaveBeenCalled();
    });
  });
});
