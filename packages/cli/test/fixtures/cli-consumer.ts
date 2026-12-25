import { strict as assert } from "node:assert";
import { cliVersion, dotaiCommand, runDotaiCli } from "@urban/dotai";
import manifest from "@urban/dotai/package.json" with { type: "json" };

assert.equal(cliVersion, manifest.version);
assert.equal(dotaiCommand.name, "dotai");
assert.equal(typeof runDotaiCli, "function");
assert.throws(() => import.meta.resolve("@urban/dotai/commands/root"), {
  code: "ERR_PACKAGE_PATH_NOT_EXPORTED",
});
