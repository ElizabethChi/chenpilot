import { Repository } from "typeorm";
import AppDataSource from "../config/Datasource";
import { GuildConfig } from "./guildConfig.entity";
import { BotPlatform } from "./botSession.entity";
import logger from "../config/logger";

export interface GetOrCreateGuildConfigParams {
  platform: BotPlatform;
  guildId: string;
}

export interface UpdateGuildConfigParams extends GetOrCreateGuildConfigParams {
  config: Record<string, unknown>;
}

/** The shape returned by `exportConfig`, meant to be handed directly to an administrator. */
export interface GuildConfigExport {
  platform: BotPlatform;
  guildId: string;
  config: Record<string, unknown>;
  createdAt: Date;
  updatedAt: Date;
}

export class GuildConfigService {
  private guildConfigRepository: Repository<GuildConfig>;

  constructor() {
    this.guildConfigRepository = AppDataSource.getRepository(GuildConfig);
  }

  /** Reads a guild's configuration, or `null` if none has ever been set. */
  async get(params: GetOrCreateGuildConfigParams): Promise<GuildConfig | null> {
    return this.guildConfigRepository.findOne({
      where: { platform: params.platform, guildId: params.guildId },
    });
  }

  /**
   * Creates or replaces a guild's configuration.
   *
   * A full replace, not a merge: callers that want to change one key read
   * the current config via `get` first, merge in JS, then call `upsert`
   * with the result. Merging here would hide accidental key collisions
   * from whoever wrote the calling code.
   */
  async upsert(params: UpdateGuildConfigParams): Promise<GuildConfig> {
    const existing = await this.get(params);
    if (existing) {
      existing.config = params.config;
      return this.guildConfigRepository.save(existing);
    }
    const created = this.guildConfigRepository.create({
      platform: params.platform,
      guildId: params.guildId,
      config: params.config,
    });
    return this.guildConfigRepository.save(created);
  }

  /**
   * Exports a guild's configuration for an administrator to inspect.
   * Returns `null` if the guild has no configuration on file, rather than
   * an empty object, so a caller can distinguish "nothing set" from
   * "deliberately configured to be empty".
   */
  async exportConfig(
    params: GetOrCreateGuildConfigParams
  ): Promise<GuildConfigExport | null> {
    const record = await this.get(params);
    if (!record) return null;
    return {
      platform: record.platform,
      guildId: record.guildId,
      config: record.config,
      createdAt: record.createdAt,
      updatedAt: record.updatedAt,
    };
  }

  /**
   * Permanently deletes a guild's configuration.
   * Returns whether a row actually existed to delete, so a caller (and the
   * audit log entry it writes) can tell a real deletion from a no-op.
   */
  async deleteConfig(params: GetOrCreateGuildConfigParams): Promise<boolean> {
    const result = await this.guildConfigRepository.delete({
      platform: params.platform,
      guildId: params.guildId,
    });
    const deleted = (result.affected ?? 0) > 0;
    if (deleted) {
      logger.info("Guild configuration deleted", {
        platform: params.platform,
        guildId: params.guildId,
      });
    }
    return deleted;
  }
}

export const guildConfigService = new GuildConfigService();
