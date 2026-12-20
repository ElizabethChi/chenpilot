/**
 * Button Handler
 * Handles button interactions in Discord
 */

import {
  DiscordInteraction,
  InteractionResult,
} from './types';
import { parseComponentId } from '../../componentId';
import { safeErrorMessage } from '../../../observability/redaction';

type ButtonCallback = (interaction: DiscordInteraction, data: any) => Promise<InteractionResult<any>>;

export class ButtonHandler {
  private handlers: Map<string, ButtonCallback>;
  private rateLimits: Map<string, { count: number; resetTime: number }>;

  constructor() {
    this.handlers = new Map();
    this.rateLimits = new Map();
  }

  /**
   * Register a button handler
   */
  registerButton(customId: string, callback: ButtonCallback): void {
    this.handlers.set(customId, callback);
  }

  /**
   * Unregister a button handler
   */
  unregisterButton(customId: string): void {
    this.handlers.delete(customId);
  }

  /**
   * Handle a button interaction
   */
  async handleButton(interaction: DiscordInteraction): Promise<InteractionResult<any>> {
    const customId = interaction.data?.customId;

    if (!customId) {
      return {
        success: false,
        error: {
          code: 'INVALID_INTERACTION',
          message: 'Button interaction missing customId',
          recoverable: false,
        },
      };
    }

    // Reject a malformed or unsupported-version component ID before any
    // handler is invoked (#1311). A plain, unversioned ID is "legacy" --
    // every ID registered before this scheme existed -- and is accepted
    // as-is for backward compatibility.
    const parsed = parseComponentId(customId);
    if (parsed.kind === 'malformed') {
      return {
        success: false,
        error: {
          code: 'INVALID_INTERACTION',
          message: `Malformed component id: ${customId}`,
          recoverable: false,
        },
      };
    }
    if (parsed.kind === 'unsupported') {
      return {
        success: false,
        error: {
          code: 'INVALID_INTERACTION',
          message: `Unsupported component id version ${parsed.version}: ${customId}`,
          recoverable: false,
          userMessage: 'This button is from an older or unsupported version and can no longer be used.',
        },
      };
    }

    const action = parsed.action;
    const handler = this.handlers.get(action);
    if (!handler) {
      return {
        success: false,
        error: {
          code: 'INVALID_INTERACTION',
          message: `No handler registered for button: ${action}`,
          recoverable: false,
        },
      };
    }

    // Check rate limit
    if (!this.checkRateLimit(interaction.userId)) {
      return {
        success: false,
        error: {
          code: 'RATE_LIMIT_EXCEEDED',
          message: 'Button interaction rate limit exceeded',
          recoverable: true,
          userMessage: 'Please wait before clicking again',
        },
      };
    }

    try {
      return await handler(interaction, interaction.data);
    } catch (error) {
      return {
        success: false,
        error: {
          code: 'BACKEND_ERROR',
          message: safeErrorMessage(error),
          recoverable: true,
        },
      };
    }
  }

  /**
   * Check rate limit for user
   */
  private checkRateLimit(userId: string): boolean {
    const now = Date.now();
    const entry = this.rateLimits.get(userId);

    if (!entry || now > entry.resetTime) {
      this.rateLimits.set(userId, { count: 1, resetTime: now + 5000 }); // 5 second window
      return true;
    }

    if (entry.count >= 10) {
      return false;
    }

    entry.count++;
    return true;
  }

  /**
   * Clear all rate limits
   */
  clearRateLimits(): void {
    this.rateLimits.clear();
  }

  /** Number of users currently tracked by the rate limiter. Mainly for tests. */
  get rateLimitedUserCount(): number {
    return this.rateLimits.size;
  }
}
