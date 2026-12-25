import { Effect, FileSystem, Layer, ManagedRuntime, Path } from "effect";
import { expect, layer } from "@effect/vitest";
import { stripVTControlCharacters } from "node:util";
import { runDotaiCli } from "../src/commands/root.js";
import { WorkIndicator } from "../src/runtime/WorkIndicator.js";
import { ProjectContext as ProjectContextSync } from "@urban/dotai-core/ProjectContext";
import { Registry } from "@urban/dotai-core/Registry";
import {
  nodeCliTestLayer,
  nodeCoreLayer,
  makeDotaiCommandTestLayer,
  makeDotaiFixturePaths,
  makeDotaiTestLayer,
  makePromptTerminalLayer,
  promptInput,
  writeSkillFixture,
} from "./dotai-test-kit.js";
type DotaiFixturePaths = import("./dotai-test-kit.js").DotaiFixturePaths;
const captureConsoleLog = (run: () => Promise<void>) => {
  const output: Array<string> = [];
  const original = console.log;

  return Effect.acquireUseRelease(
    Effect.sync(() => {
      console.log = (...args: ReadonlyArray<unknown>) => {
        output.push(args.map(String).join(" "));
      };
    }),
    () => Effect.promise(run).pipe(Effect.as(output)),
    () =>
      Effect.sync(() => {
        console.log = original;
      }),
  ).pipe(Effect.map((lines) => lines.join("\n")));
};

const run = (
  fixture: DotaiFixturePaths,
  args: ReadonlyArray<string>,
  inputs: ReadonlyArray<ReturnType<typeof promptInput.enter>>,
) =>
  Effect.gen(function* () {
    const terminal: Array<string> = [];
    const runtime = ManagedRuntime.make(
      makeDotaiCommandTestLayer(fixture, { workIndicatorLayer: WorkIndicator.layer }).pipe(
        Layer.provideMerge(
          Layer.mergeAll(nodeCliTestLayer, makePromptTerminalLayer(inputs, terminal)),
        ),
      ),
    );
    const output = yield* captureConsoleLog(() => runtime.runPromise(runDotaiCli(args))).pipe(
      Effect.ensuring(Effect.promise(() => runtime.dispose())),
    );
    return { output, terminal: terminal.join("") };
  });
layer(nodeCoreLayer)("dotai context add CLI", (platformIt) => {
  platformIt.effect(
    "selects registered skills unchecked, previews full descriptions, and confirms additions",
    () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const fixture = yield* makeDotaiFixturePaths("context-cli-add-");
        yield* writeSkillFixture(fixture.sourceRoot, "alpha", {
          name: "alpha",
          description: "Alpha complete description",
        });
        yield* writeSkillFixture(fixture.sourceRoot, "beta", {
          name: "beta",
          description: "Beta complete description",
        });
        const runtime = ManagedRuntime.make(makeDotaiTestLayer(fixture));
        yield* Effect.promise(() =>
          runtime.runPromise(
            Effect.scoped(
              Effect.gen(function* () {
                yield* (yield* Registry).register({
                  source: fixture.sourceRoot,
                  names: ["alpha", "beta"],
                });
              }),
            ),
          ),
        ).pipe(Effect.ensuring(Effect.promise(() => runtime.dispose())));
        const result = yield* run(
          fixture,
          ["context", "add", "--registry"],
          [
            promptInput.down(),
            promptInput.down(),
            promptInput.space(),
            promptInput.enter(),
            promptInput.yes(),
          ],
        );
        expect(result.terminal).toContain("Add project guidance");
        expect(result.terminal).toContain("Checking project context…\r\u001B[2K\r");
        expect(result.terminal).toContain("Preparing preview…\r\u001B[2K\r");
        expect(result.terminal).toMatch(/Apply these changes\?[\s\S]*Applying context changes…/);
        expect(result.terminal.endsWith("\r\u001B[2K\r")).toBe(true);
        expect(result.terminal).toContain("Unselected skills stay unchanged");
        expect(result.terminal).toContain("Alpha complete description");
        expect(result.output).toContain("ADD  1\n  alpha");
        expect(result.output).toContain("Review and commit");
        expect(result.output).toContain("✓ alpha    Added\n\n  Updated AGENTS.md.");
        expect(result.output).toContain("git status --short -- AGENTS.md .agents/context");
        expect(result.output).not.toContain("UPDATE  0");
        const root = path.join(fixture.projectRoot, ".agents", "context", "project-skills");
        expect(yield* fs.exists(path.join(root, "alpha"))).toBe(true);
        expect(yield* fs.exists(path.join(root, "beta"))).toBe(false);
      }),
  );
  platformIt.effect(
    "empty selection, declined preview, and cancellation leave context untouched",
    () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const fixture = yield* makeDotaiFixturePaths("context-cli-noops-");
        yield* writeSkillFixture(fixture.sourceRoot, "alpha", {
          name: "alpha",
          description: "Alpha",
        });
        const args = ["context", "add", "--source", fixture.sourceRoot];
        const empty = yield* run(fixture, args, [promptInput.enter()]);
        expect(empty.output).toContain("NO CHANGES");
        expect(empty.terminal).not.toContain("Apply these");
        const declined = yield* run(fixture, args, [
          promptInput.space(),
          promptInput.enter(),
          promptInput.enter(),
        ]);
        expect(declined.output).toContain("declined");
        expect(declined.terminal).not.toContain("Applying context changes");
        const cancelled = yield* run(fixture, args, []);
        expect(cancelled.terminal).not.toContain("Preparing preview");
        expect(cancelled.output).toContain("Cancelled. No changes made.");
        expect(yield* fs.exists(path.join(fixture.projectRoot, ".agents", "context"))).toBe(false);
      }),
  );
  platformIt.effect("sync never offers additions to empty context", () =>
    Effect.gen(function* () {
      const fixture = yield* makeDotaiFixturePaths("context-cli-sync-empty-");
      yield* writeSkillFixture(fixture.sourceRoot, "alpha", {
        name: "alpha",
        description: "Alpha",
      });
      const result = yield* run(fixture, ["context", "sync", "--source", fixture.sourceRoot], []);
      expect(result.output).toContain("NO CHANGES");
      expect(result.terminal).not.toContain("Update project guidance");
    }),
  );
  platformIt.effect(
    "sync summarizes revisions and offers exact versions in verbose status, preserves skipped updates, and remove needs no catalog",
    () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const fixture = yield* makeDotaiFixturePaths("context-cli-maintenance-");
        for (const name of ["alpha", "beta"]) {
          yield* writeSkillFixture(fixture.sourceRoot, name, {
            name,
            description: name + " complete description",
          });
        }
        const runtime = ManagedRuntime.make(makeDotaiTestLayer(fixture));
        yield* Effect.promise(() =>
          runtime.runPromise(
            Effect.scoped(
              Effect.gen(function* () {
                yield* (yield* Registry).register({
                  source: fixture.sourceRoot,
                  names: ["alpha", "beta"],
                });
                yield* (yield* (yield* ProjectContextSync).prepare({
                  mode: "add",
                  catalog: { kind: "registry" },
                })).apply(["alpha", "beta"]);
              }),
            ),
          ),
        ).pipe(Effect.ensuring(Effect.promise(() => runtime.dispose())));
        for (const name of ["alpha", "beta"]) {
          yield* fs.writeFileString(path.join(fixture.sourceRoot, name, "resource"), name + " new");
        }
        const installed = path.join(fixture.projectRoot, ".agents", "context", "project-skills");
        const empty = yield* run(fixture, ["context", "sync", "--registry"], [promptInput.enter()]);
        expect(empty.output).toContain("NO CHANGES");
        expect(yield* fs.exists(path.join(installed, "alpha", "resource"))).toBe(false);
        const updated = yield* run(
          fixture,
          ["context", "sync", "--registry"],
          [
            promptInput.down(),
            promptInput.down(),
            promptInput.space(),
            promptInput.enter(),
            promptInput.yes(),
          ],
        );
        const details = stripVTControlCharacters(updated.terminal).replaceAll(/\n {4}/g, " ");
        expect(details).toContain("Newer source content available.");
        expect(details).not.toContain("sha256:");
        const report = yield* run(fixture, ["context", "status"], []);
        expect(report.output).toMatch(/alpha +Copy intact +Source matches/);
        expect(report.output).toMatch(/beta +Copy intact +Update available/);
        expect(report.output).not.toContain("sha256:");
        const verbose = yield* run(fixture, ["context", "status", "--verbose"], []);
        expect(verbose.output).toMatch(/Installed +sha256:[a-f0-9]{64}/);
        expect(verbose.output).toMatch(/Available +sha256:[a-f0-9]{64}/);
        expect(stripVTControlCharacters(updated.terminal).replaceAll(/\n {4}/g, "")).toContain(
          fixture.sourceRoot,
        );
        expect(updated.terminal).toContain("alpha complete description");
        expect(updated.output).toContain("UPDATE  1\n  alpha");
        expect(updated.output).toContain("✓ alpha    Updated");
        expect(updated.output).not.toContain("✓ beta");
        expect(yield* fs.readFileString(path.join(installed, "alpha", "resource"))).toBe(
          "alpha new",
        );
        expect(yield* fs.exists(path.join(installed, "beta", "resource"))).toBe(false);
        const skipped = yield* run(
          fixture,
          ["context", "sync", "--registry"],
          [promptInput.down(), promptInput.down()],
        );
        expect(skipped.output).toContain("Cancelled. No changes made.");
        expect(skipped.terminal).toContain("beta complete description");
        expect(skipped.terminal).not.toContain("alpha complete description");
        yield* fs.remove(fixture.sourceRoot, { recursive: true });
        const removed = yield* run(
          fixture,
          ["context", "remove"],
          [
            promptInput.down(),
            promptInput.down(),
            promptInput.space(),
            promptInput.enter(),
            promptInput.yes(),
          ],
        );
        expect(removed.output).toContain("REMOVE  1\n  alpha");
        expect(removed.output).toContain("✓ alpha    Removed");
        expect(yield* fs.exists(path.join(installed, "alpha"))).toBe(false);
        expect(yield* fs.exists(path.join(installed, "beta"))).toBe(true);
      }),
  );
});
