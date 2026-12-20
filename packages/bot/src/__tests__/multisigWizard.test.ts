import { MultisigWizard } from "../multisigWizard";
import { WorkflowState } from "../services/workflowService";

function makeState(step: number, data: Record<string, unknown> = {}): WorkflowState {
  return {
    workflowId: "msig_test",
    userId: "user-1",
    platform: "discord",
    type: "multisig_wizard",
    step,
    data: { signers: [], ...data },
    isComplete: false,
  };
}

const VALID_KEY_A = "G" + "A".repeat(55);
const VALID_KEY_B = "G" + "B".repeat(55);
const VALID_KEY_C = "G" + "C".repeat(55);

describe("MultisigWizard ambiguous numeric input (#1316)", () => {
  const wizard = new MultisigWizard();

  describe("step 1: threshold", () => {
    it("accepts a valid whole number", async () => {
      const state = makeState(1);
      const result = await wizard.processInput(state, "3");
      expect(state.data.threshold).toBe(3);
      expect(result.nextStep).toBe(2);
    });

    it("rejects a fraction without mutating state", async () => {
      const state = makeState(1);
      const result = await wizard.processInput(state, "3.5");
      expect(state.data.threshold).toBeUndefined();
      expect(result.message).toMatch(/invalid threshold/i);
    });

    it("rejects a signed number", async () => {
      const state = makeState(1);
      const result = await wizard.processInput(state, "+3");
      expect(result.message).toMatch(/invalid threshold/i);
    });

    it("rejects trailing garbage", async () => {
      const state = makeState(1);
      const result = await wizard.processInput(state, "3abc");
      expect(result.message).toMatch(/invalid threshold/i);
    });

    it("rejects a value outside the bounded range", async () => {
      const state = makeState(1);
      const result = await wizard.processInput(state, "999");
      expect(result.message).toMatch(/invalid threshold/i);
    });
  });

  describe("step 2: number of signers", () => {
    it("accepts a valid whole number at least the threshold", async () => {
      const state = makeState(2, { threshold: 2 });
      const result = await wizard.processInput(state, "3");
      expect(state.data.signerCount).toBe(3);
      expect(result.nextStep).toBe(3);
    });

    it("rejects a fraction", async () => {
      const state = makeState(2, { threshold: 2 });
      const result = await wizard.processInput(state, "2.5");
      expect(result.message).toMatch(/invalid number of signers/i);
    });

    it("rejects an unsafe-magnitude digit string", async () => {
      const state = makeState(2, { threshold: 2 });
      const result = await wizard.processInput(state, "999999999999999999");
      expect(result.message).toMatch(/invalid number of signers/i);
    });
  });

  describe("step 4: signer weight assignment", () => {
    function stateAtStep4() {
      return makeState(4, {
        threshold: 2,
        signers: [
          { key: VALID_KEY_A, weight: 1 },
          { key: VALID_KEY_B, weight: 1 },
          { key: VALID_KEY_C, weight: 1 },
        ],
      });
    }

    it("accepts valid signer number and weight", async () => {
      const state = stateAtStep4();
      const result = await wizard.processInput(state, "2 5");
      const signers = state.data.signers as Array<{ weight: number }>;
      expect(signers[1].weight).toBe(5);
      expect(result.message).toMatch(/weight set to 5/i);
    });

    it("rejects a fractional signer number", async () => {
      const state = stateAtStep4();
      const result = await wizard.processInput(state, "1.5 5");
      expect(result.message).toMatch(/invalid signer number/i);
    });

    it("rejects a fractional weight", async () => {
      const state = stateAtStep4();
      const result = await wizard.processInput(state, "1 5.5");
      expect(result.message).toMatch(/invalid weight/i);
    });

    it("rejects a signed signer number", async () => {
      const state = stateAtStep4();
      const result = await wizard.processInput(state, "-1 5");
      expect(result.message).toMatch(/invalid signer number/i);
    });

    it("rejects a signer number out of range", async () => {
      const state = stateAtStep4();
      const result = await wizard.processInput(state, "99 5");
      expect(result.message).toMatch(/invalid signer number/i);
    });

    it("rejects trailing garbage in the weight field", async () => {
      const state = stateAtStep4();
      const result = await wizard.processInput(state, "1 5abc");
      expect(result.message).toMatch(/invalid weight/i);
    });
  });
});
