import { describe, expect, it, jest } from "@jest/globals";
import {
  fromSlashInteraction,
  isExpiredInteractionError,
  truncateForDiscord,
} from "./discordContext";

function discordApiError(code: number): Error & { code: number } {
  const error = new Error(`DiscordAPIError[${code}]`) as Error & { code: number };
  error.code = code;
  return error;
}

function makeInteraction(overrides: Partial<Record<string, unknown>> = {}) {
  return {
    commandName: "status",
    user: { id: "user-1" },
    guildId: "guild-1",
    id: "interaction-1",
    member: null,
    deferred: false,
    replied: false,
    reply: jest.fn(async () => undefined),
    editReply: jest.fn(async () => undefined),
    followUp: jest.fn(async () => undefined),
    ...overrides,
  } as any;
}

describe("isExpiredInteractionError", () => {
  it("recognizes Unknown Interaction (10062)", () => {
    expect(isExpiredInteractionError(discordApiError(10062))).toBe(true);
  });

  it("recognizes Interaction Already Acknowledged (40060)", () => {
    expect(isExpiredInteractionError(discordApiError(40060))).toBe(true);
  });

  it("does not classify an unrelated Discord API error as expired", () => {
    expect(isExpiredInteractionError(discordApiError(50013))).toBe(false);
  });

  it("does not classify a plain Error without a code as expired", () => {
    expect(isExpiredInteractionError(new Error("network timeout"))).toBe(false);
  });

  it("handles non-object input safely", () => {
    expect(isExpiredInteractionError(null)).toBe(false);
    expect(isExpiredInteractionError(undefined)).toBe(false);
    expect(isExpiredInteractionError("string error")).toBe(false);
  });
});

describe("truncateForDiscord", () => {
  it("returns content unchanged when under the limit", () => {
    expect(truncateForDiscord("hello", 2000)).toBe("hello");
  });

  it("returns content unchanged at exactly the limit", () => {
    const exact = "x".repeat(2000);
    expect(truncateForDiscord(exact, 2000)).toBe(exact);
    expect(truncateForDiscord(exact, 2000).length).toBe(2000);
  });

  it("truncates content one character over the limit", () => {
    const over = "x".repeat(2001);
    const result = truncateForDiscord(over, 2000);
    expect(result.length).toBeLessThanOrEqual(2000);
    expect(result.endsWith("(truncated)")).toBe(true);
  });

  it("never produces a string longer than the limit for far-oversized input", () => {
    const huge = "y".repeat(50_000);
    const result = truncateForDiscord(huge, 2000);
    expect(result.length).toBeLessThanOrEqual(2000);
  });

  it("does not split a surrogate pair (emoji) at the cut boundary", () => {
    // Each emoji below is a single astral code point encoded as a UTF-16
    // surrogate pair (2 UTF-16 code units, string.length counts 2 per emoji).
    const emoji = "😀";
    const suffixLength = "\n… (truncated)".length;
    const limit = 20;
    // Build content so the cut point would land exactly between the two
    // surrogate halves of the final emoji before the suffix.
    const padding = "a".repeat(Math.max(0, limit - suffixLength));
    const content = padding + emoji + emoji + emoji;

    const result = truncateForDiscord(content, limit);

    // The result must not contain a lone unpaired surrogate.
    for (let i = 0; i < result.length; i++) {
      const code = result.charCodeAt(i);
      const isHighSurrogate = code >= 0xd800 && code <= 0xdbff;
      if (isHighSurrogate) {
        const next = result.charCodeAt(i + 1);
        expect(next >= 0xdc00 && next <= 0xdfff).toBe(true);
      }
    }
  });

  it("respects the shared default Discord limit of 2000 when no limit is passed", () => {
    const over = "z".repeat(2500);
    const result = truncateForDiscord(over);
    expect(result.length).toBeLessThanOrEqual(2000);
  });
});

describe("fromSlashInteraction reply() expiry handling", () => {
  it("swallows an expired unacknowledged interaction without throwing", async () => {
    const interaction = makeInteraction({
      deferred: false,
      replied: false,
      reply: jest.fn(async () => {
        throw discordApiError(10062);
      }),
    });
    const ctx = fromSlashInteraction(interaction);

    await expect(ctx.reply("hello")).resolves.toBeUndefined();
    expect(interaction.reply).toHaveBeenCalledTimes(1);
    expect(interaction.followUp).not.toHaveBeenCalled();
    expect(interaction.editReply).not.toHaveBeenCalled();
  });

  it("swallows an expired deferred interaction without throwing", async () => {
    const interaction = makeInteraction({
      deferred: true,
      replied: false,
      editReply: jest.fn(async () => {
        throw discordApiError(10062);
      }),
    });
    const ctx = fromSlashInteraction(interaction);

    await expect(ctx.reply("hello")).resolves.toBeUndefined();
    expect(interaction.editReply).toHaveBeenCalledTimes(1);
    expect(interaction.reply).not.toHaveBeenCalled();
    expect(interaction.followUp).not.toHaveBeenCalled();
  });

  it("swallows an already-acknowledged race on followUp", async () => {
    const interaction = makeInteraction({
      deferred: false,
      replied: true,
      followUp: jest.fn(async () => {
        throw discordApiError(40060);
      }),
    });
    const ctx = fromSlashInteraction(interaction);

    await expect(ctx.reply("hello")).resolves.toBeUndefined();
    expect(interaction.followUp).toHaveBeenCalledTimes(1);
  });

  it("re-throws a non-expiry error instead of swallowing it", async () => {
    const interaction = makeInteraction({
      deferred: false,
      replied: false,
      reply: jest.fn(async () => {
        throw discordApiError(50013);
      }),
    });
    const ctx = fromSlashInteraction(interaction);

    await expect(ctx.reply("hello")).rejects.toMatchObject({ code: 50013 });
  });

  it("re-throws a plain non-Discord error instead of swallowing it", async () => {
    const interaction = makeInteraction({
      deferred: false,
      replied: false,
      reply: jest.fn(async () => {
        throw new Error("network timeout");
      }),
    });
    const ctx = fromSlashInteraction(interaction);

    await expect(ctx.reply("hello")).rejects.toThrow("network timeout");
  });

  it("still delivers a reply normally when the interaction is not expired", async () => {
    const interaction = makeInteraction();
    const ctx = fromSlashInteraction(interaction);

    await ctx.reply("hello");
    expect(interaction.reply).toHaveBeenCalledWith({ content: "hello", ephemeral: true });
  });
});
