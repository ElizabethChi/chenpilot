import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  Index,
} from "typeorm";
import { BotPlatform } from "./botSession.entity";

/**
 * Per-guild (per-server) bot configuration (#1246).
 *
 * One row per (platform, guildId): a guild only ever has one configuration
 * record, so administrators have a single place to export or delete, rather
 * than configuration scattered across whatever keys individual commands
 * happened to write.
 */
@Entity()
@Index(["platform", "guildId"], { unique: true })
export class GuildConfig {
  @PrimaryGeneratedColumn("uuid")
  id!: string;

  @Column({ type: "enum", enum: BotPlatform })
  platform!: BotPlatform;

  @Column({ type: "varchar" })
  guildId!: string;

  @Column({ type: "jsonb", default: {} })
  config!: Record<string, unknown>;

  @CreateDateColumn()
  createdAt!: Date;

  @UpdateDateColumn()
  updatedAt!: Date;
}
