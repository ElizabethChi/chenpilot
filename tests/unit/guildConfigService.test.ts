/**
 * Tests for per-guild configuration export and deletion (#1246).
 *
 * Covers:
 * - Upserting creates a new row when none exists, and replaces (not merges)
 *   an existing one
 * - Exporting returns null when no configuration was ever set
 * - Exporting returns the full record when one exists
 * - Deleting reports whether a row actually existed
 * - Platform and guildId scope lookups independently (same guildId on two
 *   platforms are two different configs)
 */

import { describe, it, expect, beforeEach, jest } from "@jest/globals";

const mockGuildConfigRepo = {
  findOne: jest.fn(),
  create: jest.fn(),
  save: jest.fn(),
  delete: jest.fn(),
};

jest.mock("../../src/config/Datasource", () => ({
  __esModule: true,
  default: {
    getRepository: jest.fn(() => mockGuildConfigRepo),
  },
}));

jest.mock("../../src/config/logger", () => ({
  __esModule: true,
  default: {
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    debug: jest.fn(),
  },
}));

import { GuildConfigService } from "../../src/Bot/guildConfig.service";
import { BotPlatform } from "../../src/Bot/botSession.entity";

function makeRecord(overrides: Partial<Record<string, unknown>> = {}) {
  return {
    id: "config-1",
    platform: BotPlatform.DISCORD,
    guildId: "guild-1",
    config: { welcomeMessage: "hi" },
    createdAt: new Date("2026-01-01T00:00:00Z"),
    updatedAt: new Date("2026-01-02T00:00:00Z"),
    ...overrides,
  };
}

describe("GuildConfigService (#1246)", () => {
  let service: GuildConfigService;

  beforeEach(() => {
    jest.clearAllMocks();
    service = new GuildConfigService();
  });

  describe("get", () => {
    it("returns null when no configuration has ever been set", async () => {
      mockGuildConfigRepo.findOne.mockResolvedValue(null);

      const result = await service.get({
        platform: BotPlatform.DISCORD,
        guildId: "guild-1",
      });

      expect(result).toBeNull();
      expect(mockGuildConfigRepo.findOne).toHaveBeenCalledWith({
        where: { platform: BotPlatform.DISCORD, guildId: "guild-1" },
      });
    });
  });

  describe("upsert", () => {
    it("creates a new row when none exists", async () => {
      mockGuildConfigRepo.findOne.mockResolvedValue(null);
      const created = makeRecord({ config: { x: 1 } });
      mockGuildConfigRepo.create.mockReturnValue(created);
      mockGuildConfigRepo.save.mockResolvedValue(created);

      const result = await service.upsert({
        platform: BotPlatform.DISCORD,
        guildId: "guild-1",
        config: { x: 1 },
      });

      expect(mockGuildConfigRepo.create).toHaveBeenCalledWith({
        platform: BotPlatform.DISCORD,
        guildId: "guild-1",
        config: { x: 1 },
      });
      expect(result).toBe(created);
    });

    it("replaces, rather than merges, an existing row's config", async () => {
      const existing = makeRecord({ config: { welcomeMessage: "hi", old: true } });
      mockGuildConfigRepo.findOne.mockResolvedValue(existing);
      mockGuildConfigRepo.save.mockImplementation(async (r) => r);

      const result = await service.upsert({
        platform: BotPlatform.DISCORD,
        guildId: "guild-1",
        config: { welcomeMessage: "updated" },
      });

      expect(mockGuildConfigRepo.create).not.toHaveBeenCalled();
      expect(result.config).toEqual({ welcomeMessage: "updated" });
      expect(result.config).not.toHaveProperty("old");
    });
  });

  describe("exportConfig", () => {
    it("returns null when no configuration exists for the guild", async () => {
      mockGuildConfigRepo.findOne.mockResolvedValue(null);

      const result = await service.exportConfig({
        platform: BotPlatform.TELEGRAM,
        guildId: "guild-404",
      });

      expect(result).toBeNull();
    });

    it("returns the full record when a configuration exists", async () => {
      const record = makeRecord();
      mockGuildConfigRepo.findOne.mockResolvedValue(record);

      const result = await service.exportConfig({
        platform: BotPlatform.DISCORD,
        guildId: "guild-1",
      });

      expect(result).toEqual({
        platform: record.platform,
        guildId: record.guildId,
        config: record.config,
        createdAt: record.createdAt,
        updatedAt: record.updatedAt,
      });
    });

    it("scopes by platform: the same guildId on a different platform is a different config", async () => {
      mockGuildConfigRepo.findOne.mockResolvedValue(null);

      await service.exportConfig({
        platform: BotPlatform.TELEGRAM,
        guildId: "guild-1",
      });

      expect(mockGuildConfigRepo.findOne).toHaveBeenCalledWith({
        where: { platform: BotPlatform.TELEGRAM, guildId: "guild-1" },
      });
    });
  });

  describe("deleteConfig", () => {
    it("reports true when a row actually existed and was deleted", async () => {
      mockGuildConfigRepo.delete.mockResolvedValue({ affected: 1, raw: {} });

      const result = await service.deleteConfig({
        platform: BotPlatform.DISCORD,
        guildId: "guild-1",
      });

      expect(result).toBe(true);
      expect(mockGuildConfigRepo.delete).toHaveBeenCalledWith({
        platform: BotPlatform.DISCORD,
        guildId: "guild-1",
      });
    });

    it("reports false (not an error) when no row existed to delete", async () => {
      mockGuildConfigRepo.delete.mockResolvedValue({ affected: 0, raw: {} });

      const result = await service.deleteConfig({
        platform: BotPlatform.DISCORD,
        guildId: "guild-nonexistent",
      });

      expect(result).toBe(false);
    });

    it("treats an undefined `affected` count as zero deletions, not a crash", async () => {
      mockGuildConfigRepo.delete.mockResolvedValue({ raw: {} });

      const result = await service.deleteConfig({
        platform: BotPlatform.DISCORD,
        guildId: "guild-1",
      });

      expect(result).toBe(false);
    });
  });
});
