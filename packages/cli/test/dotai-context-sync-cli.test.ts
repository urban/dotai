import { Effect, FileSystem, Layer, ManagedRuntime, Path } from "effect";
import { expect, layer } from "@effect/vitest";
import { runDotaiCli } from "../src/cli/commands/root";
import { Registry } from "../src/registry/Registry";
import {
  bunCliTestLayer,
  bunCoreLayer,
  makeDotaiCommandTestLayer,
  makeDotaiFixturePaths,
  makeDotaiTestLayer,
  makePromptTerminalLayer,
  promptInput,
  writeSkillFixture,
} from "./dotai-test-kit";
type DotaiFixturePaths = import("./dotai-test-kit").DotaiFixturePaths;
const captureConsoleLog = (run: () => Promise<void>) => {
  const output: Array<string> = [];
  const original = console.log;

  return Effect.acquireUseRelease(
    Effect.sync(() => {
      console.log = (...args: ReadonlyArray<unknown>) => {
        output.push(args.map((value) => String(value)).join(" "));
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
      makeDotaiCommandTestLayer(fixture).pipe(
        Layer.provideMerge(
          Layer.mergeAll(bunCliTestLayer, makePromptTerminalLayer(inputs, terminal)),
        ),
      ),
    );
    const output = yield* captureConsoleLog(() => runtime.runPromise(runDotaiCli(args))).pipe(
      Effect.ensuring(Effect.promise(() => runtime.dispose())),
    );
    return { output, terminal: terminal.join("") };
  });
layer(bunCoreLayer)("dotai context add CLI", (platformIt) => {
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
        expect(result.terminal).toContain("Select project skills to add");
        expect(result.terminal).toContain("Unselected entries remain unchanged");
        expect(result.terminal).toContain("Alpha complete description");
        expect(result.output).toContain("Skills to add:\n- alpha");
        expect(result.output).toContain("Review and commit");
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
        expect(empty.output).toContain("No changes");
        expect(empty.terminal).not.toContain("Apply these");
        const declined = yield* run(fixture, args, [
          promptInput.space(),
          promptInput.enter(),
          promptInput.enter(),
        ]);
        expect(declined.output).toContain("declined");
        const cancelled = yield* run(fixture, args, []);
        expect(cancelled.output).toContain("cancelled");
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
      expect(result.output).toContain("No changes");
      expect(result.terminal).not.toContain("Select project skills");
    }),
  );
});
