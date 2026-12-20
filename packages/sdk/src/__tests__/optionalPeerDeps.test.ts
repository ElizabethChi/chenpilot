// packages/sdk/src/__tests__/optionalPeerDeps.test.ts
//
// #1239: the published SDK ships compiled JS (`dist/index.js`) and never
// needs `typescript` at runtime -- it is only a build-time tool for
// consumers who happen to author in TypeScript. Declaring it as a *required*
// peer dependency (no `peerDependenciesMeta`) means a plain-JS consumer, or
// any install run with strict peer-dependency resolution, sees an unmet-peer
// warning or failure for a package that was never actually needed. This
// locks in the fix (`peerDependenciesMeta.typescript.optional = true`) and
// the invariant it depends on: nothing under `src` actually imports
// `typescript` at runtime.

import * as fs from "fs";
import * as path from "path";

const packageJsonPath = path.join(__dirname, "..", "..", "package.json");
const packageJson = JSON.parse(fs.readFileSync(packageJsonPath, "utf8"));

describe("optional peer dependencies (#1239)", () => {
  it("still declares typescript as a peer dependency, for consumers who do use it", () => {
    expect(packageJson.peerDependencies).toHaveProperty("typescript");
  });

  it("marks typescript optional, so a clean install without it does not warn or fail", () => {
    expect(packageJson.peerDependenciesMeta).toBeDefined();
    expect(packageJson.peerDependenciesMeta.typescript).toEqual({
      optional: true,
    });
  });

  it("has no runtime source file that actually imports typescript", () => {
    const srcDir = path.join(__dirname, "..");
    const offenders: string[] = [];

    function walk(dir: string) {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        if (entry.name === "__tests__" || entry.name === "__fixtures__") {
          continue;
        }
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          walk(full);
          continue;
        }
        if (!entry.name.endsWith(".ts")) continue;
        const contents = fs.readFileSync(full, "utf8");
        if (
          /from\s+["']typescript["']/.test(contents) ||
          /require\(\s*["']typescript["']\s*\)/.test(contents)
        ) {
          offenders.push(path.relative(srcDir, full));
        }
      }
    }
    walk(srcDir);

    expect(offenders).toEqual([]);
  });

  it("lists only runtime-necessary packages in dependencies", () => {
    // A regression guard: every entry here is something the compiled
    // dist/index.js actually needs at runtime. If this grows, whoever adds
    // an entry should ask whether it belongs here or as an optional peer
    // dependency instead, the same way typescript was moved.
    expect(Object.keys(packageJson.dependencies).sort()).toEqual(
      ["@stellar/stellar-sdk", "bip39", "ed25519-hd-key"].sort()
    );
  });
});
