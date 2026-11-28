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
    "explains unavailable sources and missing links without exposing internal errors in removal choices",
    () =>
      Effect.scoped(
        Effect.gen(function* () {
          const fixture = yield* makeDotaiFixturePaths("cli-remove-unavailable-");
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          yield* Effect.addFinalizer(() =>
            fs
              .remove(fixture.fixtureRoot, { recursive: true })
              .pipe(Effect.catchTag("PlatformError", (error) => Effect.die(error))),
          );
          for (const name of ["broken", "copied", "invalid", "missing"])
            yield* writeSkillFixture(fixture.sourceRoot, name, {
              name,
              description: `${name} description`,
            });
          const runtime = yield* Effect.acquireRelease(
            Effect.sync(() =>
              ManagedRuntime.make(
                makeDotaiTestLayer(fixture).pipe(Layer.provideMerge(bunCoreLayer)),
              ),
            ),
            (runtime) => runtime.disposeEffect,
          );
          yield* Effect.promise(() =>
            runtime.runPromise(
              Effect.gen(function* () {
                yield* (yield* Registry).register({
                  source: fixture.sourceRoot,
                  names: ["broken", "copied", "invalid", "missing"],
                });
                const skills = yield* Skills;
                yield* skills.add({ names: ["broken", "invalid", "missing"], mode: "link" });
                yield* skills.add({ names: ["copied"], mode: "copy" });
                for (const name of ["broken", "copied"])
                  yield* fs.remove(path.join(fixture.sourceRoot, name), { recursive: true });
                yield* fs.writeFileString(
                  path.join(fixture.sourceRoot, "invalid", "SKILL.md"),
                  "invalid skill content",
                );
                yield* fs.remove(path.join(fixture.localSkillsRoot, "missing"));
                const entries = (yield* skills.list({})).entries;
                expect(entries.map(({ name, state }) => ({ name, state }))).toEqual([
                  { name: "broken", state: "source unavailable" },
                  { name: "copied", state: "source unavailable" },
                  { name: "invalid", state: "source unavailable" },
                  { name: "missing", state: "missing" },
                ]);
                expect(entries.find((entry) => entry.name === "broken")?.detail).toContain(
                  "The registered source files could not be found.",
                );
                expect(entries.find((entry) => entry.name === "copied")?.detail).toContain(
                  "The installed copy is still usable",
                );
                expect(entries.find((entry) => entry.name === "missing")?.detail).toContain(
                  "The target link is missing",
                );
                expect(entries.find((entry) => entry.name === "invalid")?.detail).toContain(
                  "could not be read or validated",
                );
                for (const entry of entries) {
                  expect(entry.detail).not.toMatch(
                    /PlatformError|RegistryError|FileSystem\.|\/Users\/|Invalid SKILL\.md/,
                  );
                  expect(entry.detail).not.toContain(fixture.fixtureRoot);
                }
              }),
            ),
          );
          const output = yield* runSelection(fixture, ["skills", "remove"]);
          expect(output).toContain("broken (link: source unavailable)");
          expect(output).toContain("missing (link: missing)");
          expect(output).toContain("Removing it detaches this target without deleting the source");
          expect(output).not.toMatch(/PlatformError|RegistryError|FileSystem\./);
          yield* Effect.promise(() =>
            runtime.runPromise(
              Effect.gen(function* () {
                const skills = yield* Skills;
                expect((yield* Effect.flip(skills.remove({ names: ["missing"] })))._tag).toBe(
                  "RegistryError",
                );
                expect((yield* skills.remove({ names: ["broken"] })).outcomes).toEqual([
                  { name: "broken", status: "removed" },
                ]);
                expect((yield* skills.list({})).entries.map((entry) => entry.name)).toEqual([
                  "copied",
                  "invalid",
                  "missing",
                ]);
                expect(
                  (yield* (yield* Registry).list).some(
                    (entry) => entry.state === "unavailable" && entry.name === "broken",
                  ),
                ).toBe(true);
                yield* (yield* Registry).unregister(["copied"]);
                expect(
                  (yield* skills.list({})).entries.find((entry) => entry.name === "copied")?.detail,
                ).toContain("This skill is no longer registered.");
                expect(
                  yield* fs.readFileString(
                    path.join(fixture.localSkillsRoot, "copied", "SKILL.md"),
                  ),
                ).toContain("copied description");
              }),
            ),
          );
        }),
      ),
  );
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
