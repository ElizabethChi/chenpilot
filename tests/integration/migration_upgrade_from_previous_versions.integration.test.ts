/**
 * Tests upgrading from the previous two supported schema versions (#1260).
 *
 * The existing example-migration suite (migration_examples.integration.test.ts)
 * only ever applies migrations to a brand-new, empty database. That proves
 * each migration is individually well-formed, but not that the real
 * migration set in src/migrations applies cleanly when the database is
 * already sitting at an older, in-production schema version -- the gap this
 * issue calls out.
 *
 * "Previous schema version N" here means: every migration applied except
 * the most recent N. This suite seeds a real database at version-minus-1 and
 * version-minus-2, then runs the remaining migrations and asserts the
 * upgrade succeeds and leaves nothing pending, for both starting points.
 *
 * Needs a real PostgreSQL database and only runs when MIGRATION_UPGRADE_DB=1,
 * using the same DB_HOST/DB_PORT/DB_USERNAME/DB_PASSWORD/DB_NAME as
 * migration_examples.integration.test.ts:
 *
 *   MIGRATION_UPGRADE_DB=1 npx jest tests/integration/migration_upgrade_from_previous_versions --runInBand
 */
import "reflect-metadata";
import path from "node:path";
import { DataSource } from "typeorm";

const describeDb =
  process.env.MIGRATION_UPGRADE_DB === "1" ? describe : describe.skip;

const MIGRATIONS_GLOB = path.join(__dirname, "../../src/migrations/*.ts");
const MIGRATIONS_TABLE = "migration_upgrade_test";

async function freshDataSource(): Promise<DataSource> {
  return new DataSource({
    type: "postgres",
    host: process.env.DB_HOST,
    port: Number.parseInt(process.env.DB_PORT || "5432", 10),
    username: process.env.DB_USERNAME,
    password: process.env.DB_PASSWORD || undefined,
    database: process.env.DB_NAME,
    migrations: [MIGRATIONS_GLOB],
    migrationsTableName: MIGRATIONS_TABLE,
    logging: false,
  }).initialize();
}

describeDb("migration upgrade from a previous schema version (PostgreSQL)", () => {
  afterEach(async () => {
    // Full reset between cases: drop every table the real migration set
    // could have created plus the tracking table, so each case starts from
    // a genuinely empty database rather than leaking state between runs.
    const ds = await freshDataSource();
    try {
      await ds.query(
        `DO $$ DECLARE r RECORD; BEGIN
           FOR r IN (SELECT tablename FROM pg_tables WHERE schemaname = 'public') LOOP
             EXECUTE 'DROP TABLE IF EXISTS "' || r.tablename || '" CASCADE';
           END LOOP;
         END $$;`
      );
    } finally {
      await ds.destroy();
    }
  });

  /**
   * Applies every real migration except the last `stepsBack`, then opens a
   * fresh DataSource (simulating a deploy against an already-upgraded-once
   * database) and runs the remaining migrations, asserting the upgrade
   * completes and nothing is left pending.
   */
  async function upgradeFromVersionsBack(stepsBack: number) {
    const seedDs = await freshDataSource();
    let appliedCount: number;
    try {
      const all = await seedDs.runMigrations({ transaction: "each" });
      appliedCount = all.length;
      expect(appliedCount).toBeGreaterThan(stepsBack);

      for (let i = 0; i < stepsBack; i++) {
        await seedDs.undoLastMigration({ transaction: "each" });
      }
    } finally {
      await seedDs.destroy();
    }

    const upgradeDs = await freshDataSource();
    try {
      const applied = await upgradeDs.runMigrations({ transaction: "each" });
      expect(applied).toHaveLength(stepsBack);
      expect(await upgradeDs.showMigrations()).toBe(false);
    } finally {
      await upgradeDs.destroy();
    }
  }

  it("upgrades cleanly from one version behind the latest schema", async () => {
    await upgradeFromVersionsBack(1);
  });

  it("upgrades cleanly from two versions behind the latest schema", async () => {
    await upgradeFromVersionsBack(2);
  });
});
