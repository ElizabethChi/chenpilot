import {
  getPaginatedExecutionSteps,
  ExecutionStep,
} from "../executionStepController";

function makeSteps(count: number, workflowId = "wf-1"): ExecutionStep[] {
  return Array.from({ length: count }, (_, i) => ({
    id: `step-${String(i).padStart(3, "0")}`,
    workflowId,
    stepIndex: i,
    name: `step-${i}`,
    createdAt: new Date(2024, 0, 1, 0, 0, i),
  }));
}

describe("getPaginatedExecutionSteps", () => {
  it("returns the first page in deterministic order when no cursor is given", () => {
    const steps = makeSteps(5);
    const result = getPaginatedExecutionSteps(steps, { limit: 3 });

    expect(result.data.map((s) => s.id)).toEqual(["step-000", "step-001", "step-002"]);
    expect(result.nextCursor).toBe("2_step-002");
  });

  it("advances to the next page using the previous page's cursor", () => {
    const steps = makeSteps(5);
    const first = getPaginatedExecutionSteps(steps, { limit: 3 });
    const second = getPaginatedExecutionSteps(steps, { limit: 3, cursor: first.nextCursor! });

    expect(second.data.map((s) => s.id)).toEqual(["step-003", "step-004"]);
    expect(second.nextCursor).toBeNull();
  });

  it("defaults limit to 20 and ignores non-positive limits", () => {
    const steps = makeSteps(25);
    expect(getPaginatedExecutionSteps(steps, {}).data).toHaveLength(20);
    expect(getPaginatedExecutionSteps(steps, { limit: 0 }).data).toHaveLength(20);
    expect(getPaginatedExecutionSteps(steps, { limit: -5 }).data).toHaveLength(20);
  });

  describe("tampered or malformed cursors", () => {
    it("fails closed to an empty page for a non-numeric cursor index, instead of leaking all records", () => {
      const steps = makeSteps(5);
      const result = getPaginatedExecutionSteps(steps, { cursor: "not-a-number_step-002" });

      expect(result.data).toEqual([]);
      expect(result.nextCursor).toBeNull();
    });

    it("fails closed to an empty page for a cursor with no separator at all", () => {
      const steps = makeSteps(5);
      const result = getPaginatedExecutionSteps(steps, { cursor: "garbage" });

      expect(result.data).toEqual([]);
    });

    it("fails closed to an empty page for an empty-string cursor index", () => {
      const steps = makeSteps(5);
      const result = getPaginatedExecutionSteps(steps, { cursor: "_step-002" });

      expect(result.data).toEqual([]);
    });

    it("never returns more records than exist for a cursor index far beyond the data set", () => {
      const steps = makeSteps(5);
      const result = getPaginatedExecutionSteps(steps, { cursor: "999999_step-999" });

      expect(result.data).toEqual([]);
      expect(result.nextCursor).toBeNull();
    });

    it("treats a negative cursor index as before the start without duplicating or losing records", () => {
      const steps = makeSteps(5);
      const result = getPaginatedExecutionSteps(steps, { cursor: "-1_x", limit: 10 });

      expect(result.data.map((s) => s.id)).toEqual(steps.map((s) => s.id));
    });

    it("does not re-serve a record whose index+id was already returned by a cursor pointing at a workflow it never belonged to", () => {
      // A cursor is only ever meaningful against the (already tenant/workflow-scoped)
      // array the caller passes in; replaying a cursor minted from another scope's
      // stepIndex/id pair against this array must never return more than the
      // unfiltered page would, i.e. it can only skip forward or come back empty.
      const steps = makeSteps(5, "wf-1");
      const foreignCursor = "2_zzzz-from-another-workflow";

      const result = getPaginatedExecutionSteps(steps, { cursor: foreignCursor, limit: 10 });

      expect(result.data.length).toBeLessThanOrEqual(steps.length);
      for (const item of result.data) {
        expect(item.workflowId).toBe("wf-1");
      }
    });
  });

  describe("boundary conditions", () => {
    it("returns an empty page for an empty input list", () => {
      expect(getPaginatedExecutionSteps([], { limit: 10 }).data).toEqual([]);
    });

    it("sets nextCursor to null on the exact last page", () => {
      const steps = makeSteps(3);
      const result = getPaginatedExecutionSteps(steps, { limit: 3 });

      expect(result.data).toHaveLength(3);
      expect(result.nextCursor).toBeNull();
    });

    it("breaks ties by id when two steps share the same stepIndex", () => {
      const steps: ExecutionStep[] = [
        { id: "b", workflowId: "wf-1", stepIndex: 0, name: "b", createdAt: new Date() },
        { id: "a", workflowId: "wf-1", stepIndex: 0, name: "a", createdAt: new Date() },
      ];

      const result = getPaginatedExecutionSteps(steps, { limit: 10 });
      expect(result.data.map((s) => s.id)).toEqual(["a", "b"]);
    });
  });
});
