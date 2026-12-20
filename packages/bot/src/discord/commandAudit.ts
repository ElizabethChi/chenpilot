/**
 * Privacy-safe audit trail for role-gated command decisions (#1312)
 *
 * Role-gated commands already return a denial response to the user, but
 * nothing previously recorded a structured event a security reviewer
 * could later inspect. Fields are limited to what's needed to review a
 * decision: command name, guild id, the decision itself, and a
 * correlation id (the interaction id) -- deliberately never message
 * content, option values, or credentials.
 */

export type CommandAuditDecision = "allowed" | "denied";

export interface CommandAuditEntry {
  commandName: string;
  guildId: string;
  decision: CommandAuditDecision;
  userId: string;
  correlationId: string;
  timestamp: string;
}

export interface CommandAuditSink {
  record(entry: CommandAuditEntry): void | Promise<void>;
}

/** Simple bounded in-memory audit sink. Default sink and used in tests. */
export class InMemoryCommandAuditSink implements CommandAuditSink {
  private readonly entries: CommandAuditEntry[] = [];

  constructor(private readonly maxEntries: number = 500) {}

  record(entry: CommandAuditEntry): void {
    this.entries.push(entry);
    if (this.entries.length > this.maxEntries) {
      this.entries.splice(0, this.entries.length - this.maxEntries);
    }
  }

  getEntries(): readonly CommandAuditEntry[] {
    return this.entries;
  }
}

/**
 * Records a command decision, never throwing: an audit sink failure must
 * never change the denial it's recording, only be swallowed after a best
 * effort to log it.
 */
export async function recordCommandDecision(
  sink: CommandAuditSink,
  entry: Omit<CommandAuditEntry, "timestamp">,
  now: () => number = Date.now
): Promise<void> {
  try {
    await sink.record({ ...entry, timestamp: new Date(now()).toISOString() });
  } catch (error) {
    console.error("[CommandAudit] Failed to record command decision", error);
  }
}
