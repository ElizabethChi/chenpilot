import { AbuseTelemetry } from "../telemetry";
import { AbuseEvent } from "../types";

const baseEvent: AbuseEvent = {
  type: "denied",
  surface: "api",
  action: "withdraw",
  subjectKey: "user:u1",
  policyId: "rule-1",
  reason: "Too many recent failures; additional verification required",
  at: 1000,
};

describe("AbuseTelemetry.getRecent redaction", () => {
  it("redacts secret-looking values in free-text event fields", () => {
    const telemetry = new AbuseTelemetry();
    telemetry.record({
      ...baseEvent,
      reason: "Bearer eyJhbGciOiJIUzI1NiJ9.e30.ZmFrZXNpZw rejected for user:u1",
    });

    const [event] = telemetry.getRecent();
    expect(event.reason).not.toContain("eyJhbGciOiJIUzI1NiJ9.e30.ZmFrZXNpZw");
    expect(event.reason).toContain("[REDACTED_JWT]");
  });

  it("leaves ordinary, non-secret fields untouched", () => {
    const telemetry = new AbuseTelemetry();
    telemetry.record(baseEvent);

    const [event] = telemetry.getRecent();
    expect(event).toMatchObject({
      type: "denied",
      surface: "api",
      action: "withdraw",
      subjectKey: "user:u1",
      policyId: "rule-1",
      reason: baseEvent.reason,
      at: 1000,
    });
  });

  it("respects the limit and most-recent-first ordering after redaction", () => {
    const telemetry = new AbuseTelemetry();
    telemetry.record({ ...baseEvent, at: 1 });
    telemetry.record({ ...baseEvent, at: 2 });
    telemetry.record({ ...baseEvent, at: 3 });

    const events = telemetry.getRecent(2);
    expect(events.map((e) => e.at)).toEqual([3, 2]);
  });

  it("redacts every buffered event, not just the most recent", () => {
    const telemetry = new AbuseTelemetry();
    telemetry.record({ ...baseEvent, at: 1, reason: "sk-aaaaaaaaaaaaaaaaaaaa" });
    telemetry.record({ ...baseEvent, at: 2, reason: "sk-bbbbbbbbbbbbbbbbbbbb" });

    const events = telemetry.getRecent();
    expect(events.every((e) => !e.reason?.startsWith("sk-"))).toBe(true);
  });
});
