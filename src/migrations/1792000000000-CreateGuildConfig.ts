import { MigrationInterface, QueryRunner, Table, TableIndex } from "typeorm";

export class CreateGuildConfig1792000000000 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.createTable(
      new Table({
        name: "guild_config",
        columns: [
          {
            name: "id",
            type: "uuid",
            isPrimary: true,
            generationStrategy: "uuid",
            default: "uuid_generate_v4()",
          },
          {
            name: "platform",
            type: "enum",
            enum: ["telegram", "discord"],
          },
          {
            name: "guildId",
            type: "varchar",
          },
          {
            name: "config",
            type: "jsonb",
            default: "'{}'",
          },
          {
            name: "createdAt",
            type: "timestamp",
            default: "now()",
          },
          {
            name: "updatedAt",
            type: "timestamp",
            default: "now()",
          },
        ],
      }),
      true
    );

    await queryRunner.createIndex(
      "guild_config",
      new TableIndex({
        name: "IDX_guild_config_platform_guildId",
        columnNames: ["platform", "guildId"],
        isUnique: true,
      })
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.dropTable("guild_config");
  }
}
