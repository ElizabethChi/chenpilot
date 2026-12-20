/**
 * Recovery Prompts for Interrupted Multi-Step Commands (#1247)
 *
 * When a user re-invokes a command while they already have an active
 * StateMachineEngine instance for it (StateMachineEngine.startOrOfferRecovery
 * returned `kind: 'recoverable'`), offer a safe resume-or-cancel choice
 * instead of silently starting a second, conflicting instance.
 */

import { DiscordResponse, State, StateMachineInstance } from './core.js';
import { StateMachineEngine } from './engine.js';

export const RECOVERY_RESUME_PREFIX = 'recovery_resume:';
export const RECOVERY_CANCEL_PREFIX = 'recovery_cancel:';

/**
 * Build the Discord response offering to resume or cancel an interrupted
 * instance. Ephemeral so the choice is private to the user who owns it.
 */
export function buildRecoveryPrompt<TState extends State>(
  instance: StateMachineInstance<TState>
): DiscordResponse {
  return {
    type: 'reply',
    content:
      `You have an interrupted \`${instance.machineId}\` command still in progress ` +
      `(step: \`${instance.currentState}\`). Resume it, or cancel and start over?`,
    components: [
      [
        {
          type: 'button',
          custom_id: `${RECOVERY_RESUME_PREFIX}${instance.id}`,
          style: 1,
          label: 'Resume',
        },
        {
          type: 'button',
          custom_id: `${RECOVERY_CANCEL_PREFIX}${instance.id}`,
          style: 4,
          label: 'Cancel',
        },
      ],
    ],
    ephemeral: true,
  };
}

export type RecoveryChoice =
  | { action: 'resume'; instanceId: string }
  | { action: 'cancel'; instanceId: string }
  | { action: 'none' };

/**
 * Parse a button interaction's custom_id into a recovery choice. Returns
 * `{ action: 'none' }` for any custom_id this module didn't generate, so
 * callers can safely pass through every button interaction without first
 * checking whether it's recovery-related.
 */
export function parseRecoveryChoice(customId: string): RecoveryChoice {
  if (customId.startsWith(RECOVERY_RESUME_PREFIX)) {
    return { action: 'resume', instanceId: customId.slice(RECOVERY_RESUME_PREFIX.length) };
  }
  if (customId.startsWith(RECOVERY_CANCEL_PREFIX)) {
    return { action: 'cancel', instanceId: customId.slice(RECOVERY_CANCEL_PREFIX.length) };
  }
  return { action: 'none' };
}

export interface RecoveryHandlingResult {
  readonly handled: boolean;
  readonly response?: DiscordResponse;
}

/**
 * Apply a recovery button choice. `resume` leaves the existing instance
 * exactly as it is (the caller re-enters the normal command flow using
 * `instanceId`); `cancel` cancels it via the engine, freeing the user to
 * start a fresh instance of the same command.
 */
export async function handleRecoveryChoice(
  engine: StateMachineEngine,
  customId: string
): Promise<RecoveryHandlingResult> {
  const choice = parseRecoveryChoice(customId);

  if (choice.action === 'none') {
    return { handled: false };
  }

  if (choice.action === 'cancel') {
    await engine.cancel(choice.instanceId);
    return {
      handled: true,
      response: { type: 'reply', content: 'Cancelled. You can start the command again.', ephemeral: true },
    };
  }

  // resume
  const instance = engine.getInstance(choice.instanceId);
  if (!instance) {
    return {
      handled: true,
      response: {
        type: 'reply',
        content: 'That interrupted command could no longer be found. Please start again.',
        ephemeral: true,
      },
    };
  }

  return {
    handled: true,
    response: {
      type: 'reply',
      content: `Resumed. You're back at step \`${instance.currentState}\`.`,
      ephemeral: true,
    },
  };
}
