import { expect, layer } from "@effect/vitest";
import { Effect, FileSystem, Layer, ManagedRuntime, Path } from "effect";
import { runDotaiCli } from "../src/commands/root";
import { Registry } from "@urban/dotai-core/Registry";
import { Skills } from "@urban/dotai-core/Skills";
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
type Fixture = import("./dotai-test-kit").DotaiFixturePaths;
const runSelection = (fixture: Fixture, args: ReadonlyArray<string>) =>
  Effect.gen(function* () {
    const output: Array<string> = [];
    const runtime = ManagedRuntime.make(
      makeDotaiCommandTestLayer(fixture).pipe(
        Layer.provideMerge(
          Layer.mergeAll(
            bunCliTestLayer,
            makePromptTerminalLayer(
              [promptInput.down(), promptInput.down(), promptInput.enter()],
              output,
            ),
          ),
        ),
      ),
    );
    yield* Effect.promise(() => runtime.runPromise(runDotaiCli(args))).pipe(
      Effect.ensuring(Effect.promise(() => runtime.dispose())),
    );
    return output.join("");
  });
layer(bunCoreLayer)("registry and activation selection", (platformIt) => {
  platformIt.effect(
    "shows the all-targets removal picker unchecked with every matching target",
    () =>
      Effect.scoped(
        Effect.gen(function* () {
          const fixture = yield* makeDotaiFixturePaths("cli-remove-picker-");
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          const other = path.join(fixture.fixtureRoot, "other-project");
          yield* fs.makeDirectory(other);
          for (const name of ["alpha", "hidden"])
            yield* writeSkillFixture(fixture.sourceRoot, name, {
              name,
              description: `${name} description`,
              internal: name === "hidden",
            });
          const runtime = yield* Effect.acquireRelease(
            Effect.sync(() =>
              ManagedRuntime.make(
                makeDotaiTestLayer(fixture).pipe(Layer.provideMerge(bunCoreLayer)),
              ),
            ),
            (runtime) => Effect.promise(() => runtime.dispose()),
          );
          yield* Effect.promise(() =>
            runtime.runPromise(
              Effect.gen(function* () {
                yield* (yield* Registry).register({
                  source: fixture.sourceRoot,
                  names: ["alpha", "hidden"],
                });
                const skills = yield* Skills;
                yield* skills.add({ names: ["alpha", "hidden"], mode: "link" });
                yield* skills.add({ names: ["alpha"], mode: "copy", target: other });
              }),
            ),
          );
          const output = yield* runSelection(fixture, ["skills", "remove", "--all-targets"]);
          expect(output).toContain("Select skills to remove from all known targets:");
          expect(output).toContain(fixture.projectRoot);
          expect(output).toContain(other);
          expect(output).not.toContain("hidden");
          yield* Effect.promise(() =>
            runtime.runPromise(
              Effect.gen(function* () {
                const targets = yield* (yield* Skills).listAllTargets;
                expect(
                  targets.flatMap((target) => target.entries.map((entry) => entry.name)).sort(),
                ).toEqual(["alpha", "alpha", "hidden"]);
              }),
            ),
          );
          yield* fs.remove(fixture.fixtureRoot, { recursive: true });
        }),
      ),
  );
  platformIt.effect(
    "starts register and add unchecked, shows lexical choices with full descriptions/source/mode, and preserves empty selections",
    () =>
      Effect.gen(function* () {
        const fixture = yield* makeDotaiFixturePaths("cli-picker-");
        const fs = yield* FileSystem.FileSystem;
        for (const name of ["beta", "alpha", "hidden"])
          yield* writeSkillFixture(fixture.sourceRoot, name, {
            name,
            description: name + " complete description, including the final words",
            internal: name === "hidden",
          });
        const registering = yield* runSelection(fixture, [
          "registry",
          "register",
          fixture.sourceRoot,
        ]);
        expect(registering.indexOf("alpha")).toBeLessThan(registering.indexOf("beta"));
        expect(registering).toContain("alpha complete description, including the final words");
        expect(registering).toContain(fixture.sourceRoot);
        expect(registering).not.toContain("hidden");
        const runtime = ManagedRuntime.make(
          makeDotaiTestLayer(fixture).pipe(Layer.provideMerge(bunCoreLayer)),
        );
        yield* Effect.promise(() =>
          runtime.runPromise(
            Effect.gen(function* () {
              const registry = yield* Registry;
              expect(yield* registry.catalog).toEqual([]);
              yield* registry.register({
                source: fixture.sourceRoot,
                names: ["alpha", "beta", "hidden"],
              });
            }),
          ),
        ).pipe(Effect.ensuring(Effect.promise(() => runtime.dispose())));
        const adding = yield* runSelection(fixture, ["skills", "add", "--copy"]);
        expect(adding).toContain("copy; live local");
        expect(adding.indexOf("alpha")).toBeLessThan(adding.indexOf("beta"));
        expect(adding).toContain("alpha complete description, including the final words");
        expect(adding).toContain(fixture.sourceRoot);
        expect(adding).not.toContain("hidden");
        expect(yield* fs.exists(fixture.lockfilePath)).toBe(false);
        yield* fs.remove(fixture.fixtureRoot, { recursive: true });
      }),
  );
});
