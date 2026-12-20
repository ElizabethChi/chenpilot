/**
 * Discord → CommandContext adapters.
 *
 * Two factory functions:
 *   - fromSlashInteraction  — for slash commands (ChatInputCommandInteraction)
 *   - fromMessage           — for legacy ! prefix messages (kept as a shim while
 *                             the deprecation notice is in place)
 *
 * Both produce a CommandContext that the shared CommandRegistry can consume.
 */

import type { ChatInputCommandInteraction, Message, GuildMember, ChannelType } from "discord.js";
import type { CommandContext } from "../types";
import { PLATFORM_LIMITS } from "../../notification/messageSplitter";

// ─── Slash interaction ────────────────────────────────────────────────────────

/**
 * Build a CommandContext from a Discord slash-command interaction.
 *
 * @param interaction  The raw ChatInputCommandInteraction from discord.js
 * @param args         Pre-parsed argument strings (adapters pull these with
 *                     interaction.options.getString / getNumber etc. and pass
 *                     them as a plain array so the handler stays framework-neutral)
 */
export function fromSlashInteraction(
  interaction: ChatInputCommandInteraction,
  args: string[] = []
): CommandContext {
  const roles =
    interaction.member instanceof Object && "roles" in interaction.member
      ? getRoleNames(interaction.member as GuildMember)
      : [];

  // Determine if this is a DM channel
  const isDM = !interaction.guildId;

  return {
    command: interaction.commandName,
    args,
    userId: interaction.user.id,
    platform: "discord",
    isDM,
    roles,
    raw: interaction,

    async reply(text: string) {
      const formatted = truncateForDiscord(applyDiscordFormatting(text));
      try {
        if (interaction.deferred) {
          await interaction.editReply(formatted);
        } else if (interaction.replied) {
          await interaction.followUp({ content: formatted, ephemeral: true });
        } else {
          await interaction.reply({ content: formatted, ephemeral: true });
        }
      } catch (error) {
        if (isExpiredInteractionError(error)) {
          // The acknowledgement/followup window closed before this reply
          // could be sent. Discord has already discarded the interaction,
          // so there is nothing left to reply to -- do not retry with a
          // different reply method, which would fail the same way.
          console.warn("[discordContext] Interaction expired before reply could be sent", {
            correlationId: interaction.id,
            commandName: interaction.commandName,
            wasDeferred: interaction.deferred,
            wasReplied: interaction.replied,
          });
          return;
        }
        throw error;
      }
    },
  };
}

// ─── Expired-interaction classification ──────────────────────────────────────

/**
 * Discord API error codes that mean the interaction itself is no longer
 * usable, as distinct from any other reply failure:
 *   - 10062 Unknown interaction: the ack/followup window has fully elapsed.
 *   - 40060 Interaction has already been acknowledged: a race between two
 *     reply attempts on the same interaction.
 */
const EXPIRED_INTERACTION_CODES = new Set<number>([10062, 40060]);

/**
 * True when `error` is a Discord API error whose code identifies an
 * interaction that can no longer be replied to (expired or already
 * acknowledged), as opposed to a transient or unrelated failure.
 */
export function isExpiredInteractionError(error: unknown): boolean {
  if (typeof error !== "object" || error === null || !("code" in error)) {
    return false;
  }
  const { code } = error as { code: unknown };
  return typeof code === "number" && EXPIRED_INTERACTION_CODES.has(code);
}

// ─── Legacy message (! prefix) ───────────────────────────────────────────────

/**
 * Build a CommandContext from a Discord legacy message.
 * The command name is extracted from the first word (stripping the ! prefix).
 */
export function fromMessage(message: Message): CommandContext {
  const parts = message.content.trim().split(/\s+/);
  const rawCmd = parts[0] ?? "";
  const command = rawCmd.replace(/^[!/]/, "").toLowerCase();
  const args = parts.slice(1);

  // Determine DM
  const { ChannelType: CT } = require("discord.js") as typeof import("discord.js");
  const isDM = message.channel.type === CT.DM;

  const roles =
    message.member ? getRoleNames(message.member) : [];

  return {
    command,
    args,
    userId: message.author.id,
    platform: "discord",
    isDM,
    roles,
    raw: message,

    async reply(text: string) {
      await message.reply(applyDiscordFormatting(text));
    },
  };
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

function getRoleNames(member: GuildMember): string[] {
  return member.roles.cache.map((r) => r.name);
}

/**
 * Convert plain-text command output to Discord markdown.
 *
 * Commands intentionally return neutral text (no platform-specific bold or
 * italics markers) so they are testable without any Discord SDK.  This
 * function adds Discord markdown bold/italic/code decorators based on simple
 * heuristics:
 *   - Lines that start with a keyword followed by a colon → bold the key
 *   - Stellar addresses (56-char uppercase) → inline code
 *
 * Adapters that need finer-grained control can override ctx.reply before
 * passing the context to dispatch().
 */
export function applyDiscordFormatting(text: string): string {
  return (
    text
      // Wrap bare Stellar addresses in backticks
      .replace(/\b([A-Z]{1}[A-Z0-9]{55})\b/g, "`$1`")
      // Bold "Key: value" patterns (e.g. "Asset: XLM")
      .replace(/^([A-Z][A-Za-z ]+):/gm, "**$1:**")
  );
}

// ─── Output length limit (#1306) ─────────────────────────────────────────────

const TRUNCATION_SUFFIX = "\n… (truncated)";

/**
 * Truncate `text` so it fits within Discord's message-size limit (2000
 * characters by default, shared with the notification path via
 * `PLATFORM_LIMITS.discord`).
 *
 * Command results are built from arbitrary serialized data (balances,
 * transaction lists, error dumps) with no inherent length bound, and a reply
 * that exceeds the platform limit is rejected outright by Discord's API
 * rather than delivered truncated. Applying this here, after
 * `applyDiscordFormatting`, guarantees the string actually sent never
 * exceeds the limit regardless of what formatting added.
 *
 * Cuts on a UTF-16 code-unit boundary are avoided so a surrogate pair (e.g.
 * an emoji) is never split in half.
 */
export function truncateForDiscord(
  text: string,
  limit: number = PLATFORM_LIMITS.discord
): string {
  if (text.length <= limit) {
    return text;
  }

  let cut = Math.max(0, limit - TRUNCATION_SUFFIX.length);
  if (cut > 0) {
    const codeBeforeCut = text.charCodeAt(cut - 1);
    const isHighSurrogate = codeBeforeCut >= 0xd800 && codeBeforeCut <= 0xdbff;
    if (isHighSurrogate) {
      cut -= 1;
    }
  }

  return text.slice(0, cut) + TRUNCATION_SUFFIX;
}
