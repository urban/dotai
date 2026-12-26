import { expect, layer } from "@effect/vitest";
import { stripVTControlCharacters, styleText } from "node:util";
import { Effect, FileSystem, Layer, ManagedRuntime, Path } from "effect";
import { runDotaiCli } from "../src/commands/root.js";
import { Registry } from "@urban/dotai-core/Registry";
import { Skills } from "@urban/dotai-core/Skills";
import { Prompt } from "effect/cli";
import { SkillSelection } from "../src/prompts/SkillSelection.js";
import { ProjectContextSelection } from "../src/prompts/ProjectContextSelection.js";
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
type Fixture = import("./dotai-test-kit.js").DotaiFixturePaths;
type UserInput = import("effect/Terminal").UserInput;
const runSelection = (
  fixture: Fixture,
  args: ReadonlyArray<string>,
  inputs: ReadonlyArray<UserInput> = [promptInput.down(), promptInput.down(), promptInput.enter()],
) =>
  Effect.gen(function* () {
    const output: Array<string> = [];
    const runtime = ManagedRuntime.make(
      makeDotaiCommandTestLayer(fixture).pipe(
        Layer.provideMerge(
          Layer.mergeAll(nodeCliTestLayer, makePromptTerminalLayer(inputs, output)),
        ),
      ),
    );
    yield* Effect.promise(() =>
      runtime.runPromise(
        runDotaiCli(args).pipe(
          Effect.provideService(Prompt.Theme, Prompt.makeTheme({ colors: true })),
        ),
      ),
    ).pipe(Effect.ensuring(Effect.promise(() => runtime.dispose())));
    return output.join("");
  });
const withoutColors = (text: string) =>
  text
    .split("\u001b[")
    .map((part, index) => {
      if (index === 0) {
        return part;
      }
      const style = part.match(/^[\d;]*m/)?.[0];
      return style === undefined ? `\u001b[${part}` : part.slice(style.length);
    })
    .join("");

layer(nodeCoreLayer)("registry and activation selection", (platformIt) => {
  platformIt.effect(
    "recomposes context selection with a customized skill picker and real confirmation",
    () =>
      Effect.scoped(
        Effect.gen(function* () {
          const fixture = yield* makeDotaiFixturePaths("cli-context-picker-composition-");
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          yield* Effect.addFinalizer(() =>
            fs
              .remove(fixture.fixtureRoot, { recursive: true })
              .pipe(Effect.catchTag("PlatformError", (error) => Effect.die(error))),
          );
          yield* writeSkillFixture(fixture.sourceRoot, "alpha", {
            name: "alpha",
            description: "Alpha context description",
          });
          const customizedPicker = Layer.effect(
            SkillSelection,
            SkillSelection.pipe(
              Effect.map((selection) =>
                SkillSelection.of({
                  choose: (input) =>
                    selection.choose({ ...input, message: `Project review: ${input.message}` }),
                }),
              ),
            ),
          ).pipe(Layer.provide(SkillSelection.layer));
          const output: Array<string> = [];
          const runtime = yield* Effect.acquireRelease(
            Effect.sync(() =>
              ManagedRuntime.make(
                Layer.mergeAll(makeDotaiTestLayer(fixture), ProjectContextSelection.layer).pipe(
                  Layer.provideMerge(customizedPicker),
                  Layer.provideMerge(
                    Layer.mergeAll(
                      nodeCliTestLayer,
                      makePromptTerminalLayer(
                        [
                          promptInput.down(),
                          promptInput.down(),
                          promptInput.space(),
                          promptInput.enter(),
                          promptInput.enter(),
                        ],
                        output,
                      ),
                    ),
                  ),
                ),
              ),
            ),
            (runtime) => runtime.disposeEffect,
          );
          yield* Effect.promise(() =>
            runtime.runPromise(runDotaiCli(["context", "add", "--source", fixture.sourceRoot])),
          );
          const rendered = stripVTControlCharacters(output.join(""));
          expect(rendered).toContain("Project review: Add project guidance");
          expect(rendered).toContain("Alpha context description");
          expect(rendered).toContain("Apply these changes?");
          expect(yield* fs.exists(path.join(fixture.projectRoot, ".agents", "context"))).toBe(
            false,
          );
        }),
      ),
  );
  platformIt.effect(
    "shows registration conflicts before submission and excludes them from bulk selection",
    () =>
      Effect.scoped(
        Effect.gen(function* () {
          const fixture = yield* makeDotaiFixturePaths("cli-registration-conflict-");
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          yield* Effect.addFinalizer(() =>
            fs
              .remove(fixture.fixtureRoot, { recursive: true })
              .pipe(Effect.catchTag("PlatformError", (error) => Effect.die(error))),
          );
          const other = path.join(fixture.fixtureRoot, "other");
          yield* writeSkillFixture(other, "alpha", {
            name: "alpha",
            description: "Original alpha",
          });
          for (const name of ["alpha", "beta"]) {
            yield* writeSkillFixture(fixture.sourceRoot, name, {
              name,
              description: `${name} description`,
            });
          }
          const runtime = yield* Effect.acquireRelease(
            Effect.sync(() => ManagedRuntime.make(makeDotaiTestLayer(fixture))),
            (runtime) => runtime.disposeEffect,
          );
          yield* Effect.promise(() =>
            runtime.runPromise(
              Effect.gen(function* () {
                yield* (yield* Registry).register({ source: other, names: ["alpha"] });
              }),
            ),
          );
          for (const inputs of [
            [promptInput.down(), promptInput.down(), promptInput.space(), promptInput.enter()],
            [promptInput.space(), promptInput.down(), promptInput.down(), promptInput.enter()],
            [promptInput.down(), promptInput.space(), promptInput.down(), promptInput.enter()],
          ]) {
            const output = yield* runSelection(
              fixture,
              ["registry", "register", fixture.sourceRoot],
              inputs,
            );
            const text = stripVTControlCharacters(output);
            expect(output).toContain("alpha (\u001b[31mblocked\u001b[39m)");
            expect(output).toContain(
              "\u001b[31mRegistered name alpha belongs to a different source.",
            );
            expect(text).toMatch(/alpha \(blocked\) *\n {4}alpha description/);
            expect(text).not.toContain("☒ alpha");
          }
          yield* Effect.promise(() =>
            runtime.runPromise(
              Effect.gen(function* () {
                const entries = yield* (yield* Registry).list;
                expect(
                  entries.map((entry) =>
                    entry.state === "available" ? entry.skill.name : entry.name,
                  ),
                ).toEqual(["alpha", "beta"]);
                const alpha = entries.find(
                  (entry) => entry.state === "available" && entry.skill.name === "alpha",
                );
                expect(alpha?.state === "available" ? alpha.skill.description : undefined).toBe(
                  "Original alpha",
                );
              }),
            ),
          );
        }),
      ),
  );
  platformIt.effect(
    "uses the same error status and detail layout for registry maintenance and project context",
    () =>
      Effect.scoped(
        Effect.gen(function* () {
          const fixture = yield* makeDotaiFixturePaths("cli-picker-consistency-");
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          yield* Effect.addFinalizer(() =>
            fs
              .remove(fixture.fixtureRoot, { recursive: true })
              .pipe(Effect.catchTag("PlatformError", (error) => Effect.die(error))),
          );
          for (const name of ["alpha", "beta"]) {
            yield* writeSkillFixture(fixture.sourceRoot, name, {
              name,
              description: `${name} description`,
            });
          }
          const runtime = yield* Effect.acquireRelease(
            Effect.sync(() => ManagedRuntime.make(makeDotaiTestLayer(fixture))),
            (runtime) => runtime.disposeEffect,
          );
          yield* Effect.promise(() =>
            runtime.runPromise(
              Effect.gen(function* () {
                yield* (yield* Registry).register({
                  source: fixture.sourceRoot,
                  names: ["alpha", "beta"],
                });
              }),
            ),
          );
          yield* fs.remove(path.join(fixture.sourceRoot, "alpha"), { recursive: true });
          for (const action of ["update", "unregister"]) {
            const output = yield* runSelection(fixture, ["registry", action]);
            expect(output).toContain("(\u001b[33munavailable\u001b[39m)");
            expect(stripVTControlCharacters(output)).toMatch(/alpha[^\n]*\n {4}/);
            expect(output).toContain("\u001b[33m");
          }
          const context = yield* runSelection(
            fixture,
            ["context", "add", "--registry"],
            [
              promptInput.down(),
              promptInput.down(),
              promptInput.down(),
              promptInput.space(),
              promptInput.enter(),
            ],
          );
          expect(context).toContain("alpha (\u001b[31mblocked\u001b[39m)");
          expect(stripVTControlCharacters(context)).toMatch(/alpha \(blocked\) *\n {4}/);
          expect(stripVTControlCharacters(context)).not.toContain("☒ alpha");
          expect(yield* fs.exists(path.join(fixture.projectRoot, ".agents", "context"))).toBe(
            false,
          );
        }),
      ),
  );
  platformIt.effect(
    "keeps blocked choices inspectable while excluding them from every selection action",
    () =>
      Effect.gen(function* () {
        for (const { inputs, expected } of [
          {
            inputs: [
              promptInput.down(),
              promptInput.down(),
              promptInput.space(),
              promptInput.enter(),
            ],
            expected: [],
          },
          {
            inputs: [
              promptInput.space(),
              promptInput.down(),
              promptInput.down(),
              promptInput.enter(),
            ],
            expected: ["healthy"],
          },
          {
            inputs: [
              promptInput.down(),
              promptInput.space(),
              promptInput.down(),
              promptInput.enter(),
            ],
            expected: ["healthy"],
          },
          {
            inputs: [
              promptInput.down(),
              promptInput.down(),
              promptInput.down(),
              promptInput.space(),
              promptInput.enter(),
            ],
            expected: ["healthy"],
          },
        ]) {
          const output: Array<string> = [];
          const runtime = ManagedRuntime.make(
            SkillSelection.layer.pipe(
              Layer.provideMerge(
                Layer.mergeAll(nodeCoreLayer, makePromptTerminalLayer(inputs, output)),
              ),
            ),
          );
          const selected = yield* Effect.promise((signal) =>
            runtime.runPromise(
              Effect.gen(function* () {
                return yield* (yield* SkillSelection).choose({
                  message: "Choose skills:",
                  guidance: "Choose one or more skills.",
                  submitLabel: "Continue",
                  choices: [
                    {
                      title: "broken (unavailable)",
                      description: "Source could not be found.",
                      value: "broken",
                      selected: true,
                      disabled: true,
                    },
                    {
                      title: "healthy",
                      description: "Healthy skill",
                      value: "healthy",
                      selected: false,
                    },
                  ],
                });
              }),
              { signal },
            ),
          ).pipe(Effect.ensuring(runtime.disposeEffect));
          expect(selected).not.toContain("broken");
          expect(selected).toEqual(expected);
          const text = stripVTControlCharacters(output.join(""));
          expect(text).toContain("Source could not be found.");
          expect(text).not.toContain("☒ broken");
        }
      }),
  );
  platformIt.effect("keeps warning colors from changing line wrapping and cursor movement", () => {
    const title = "broken (unavailable)";
    const description =
      "The source files could not be found. Restore the source to use this skill, or remove it from this target.";
    const render = (colored: boolean, colors = true) => {
      const output: Array<string> = [];
      const runtime = ManagedRuntime.make(
        SkillSelection.layer.pipe(
          Layer.provideMerge(
            Layer.mergeAll(
              nodeCoreLayer,
              makePromptTerminalLayer(
                [promptInput.down(), promptInput.down(), promptInput.down(), promptInput.enter()],
                output,
              ),
            ),
          ),
        ),
      );
      const program = Effect.gen(function* () {
        yield* (yield* SkillSelection).choose({
          message: "Choose skills:",
          guidance: "Choose one or more skills.",
          submitLabel: "Continue",
          choices: [
            {
              title: colored ? styleText("red", title, { validateStream: false }) : title,
              description: colored
                ? styleText("red", description, { validateStream: false })
                : description,
              value: "broken",
              selected: false,
              disabled: true,
            },
            { title: "next", description: "", value: "next", selected: false },
          ],
        });
        return output.join("");
      }).pipe(Effect.provideService(Prompt.Theme, Prompt.makeTheme({ colors })));
      return Effect.promise((signal) => runtime.runPromise(program, { signal })).pipe(
        Effect.ensuring(runtime.disposeEffect),
      );
    };
    return Effect.gen(function* () {
      const plain = yield* render(false);
      const colored = yield* render(true);
      expect(colored).toContain("\u001b[31m");
      expect(withoutColors(colored)).toBe(withoutColors(plain));
      const monochrome = yield* render(true, false);
      expect(withoutColors(monochrome)).toBe(monochrome);
      expect(monochrome).toContain(">Select all");
      expect(monochrome).toContain(title);
    });
  });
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
          for (const name of ["broken", "copied", "healthy", "invalid", "missing"]) {
            yield* writeSkillFixture(fixture.sourceRoot, name, {
              name,
              description: `${name} description`,
            });
          }
          const runtime = yield* Effect.acquireRelease(
            Effect.sync(() =>
              ManagedRuntime.make(
                makeDotaiTestLayer(fixture).pipe(Layer.provideMerge(nodeCoreLayer)),
              ),
            ),
            (runtime) => runtime.disposeEffect,
          );
          yield* Effect.promise(() =>
            runtime.runPromise(
              Effect.gen(function* () {
                yield* (yield* Registry).register({
                  source: fixture.sourceRoot,
                  names: ["broken", "copied", "healthy", "invalid", "missing"],
                });
                const skills = yield* Skills;
                yield* skills.add({
                  names: ["broken", "healthy", "invalid", "missing"],
                  mode: "link",
                });
                yield* skills.add({ names: ["copied"], mode: "copy" });
                for (const name of ["broken", "copied"]) {
                  yield* fs.remove(path.join(fixture.sourceRoot, name), { recursive: true });
                }
                yield* fs.writeFileString(
                  path.join(fixture.sourceRoot, "invalid", "SKILL.md"),
                  "invalid skill content",
                );
                yield* fs.remove(path.join(fixture.localSkillsRoot, "missing"));
                const entries = (yield* skills.list({})).entries;
                expect(entries.map(({ name, state }) => ({ name, state }))).toEqual([
                  { name: "broken", state: "unavailable" },
                  { name: "copied", state: "unavailable" },
                  { name: "healthy", state: "current" },
                  { name: "invalid", state: "unavailable" },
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
          const output = yield* runSelection(
            fixture,
            ["skills", "remove"],
            [...Array.from({ length: 6 }, () => promptInput.down()), promptInput.enter()],
          );
          const text = stripVTControlCharacters(output);
          expect(text).toContain("broken (unavailable)");
          expect(text).toContain("missing (missing)");
          expect(output).toContain("broken (\u001b[33munavailable\u001b[39m)");
          expect(output).toContain("missing (\u001b[33mmissing\u001b[39m)");
          expect(text).toContain("healthy description");
          expect(text).not.toContain("healthy (");
          expect(text).not.toMatch(
            /live local|managed Git|link:|copy:|Live registered content|Independent snapshot/,
          );
          expect(text).not.toContain(fixture.sourceRoot);
          expect(text).not.toContain("The link is still present");
          expect(text).not.toContain("Removal is blocked");
          expect(text).not.toContain("listing does not recreate");
          expect(text).not.toMatch(/PlatformError|RegistryError|FileSystem\./);
          expect(text).toMatch(
            /broken \(unavailable\) *\n {4}The registered source files could not be found\./,
          );
          expect(text).toMatch(
            /missing \(missing\) *\n {4}The target link is missing, but the skill is still recorded as installed\./,
          );
          expect(text).not.toMatch(/\) - The/);
          expect(output).toContain("\u001b[33mThe registered source files could not be found.");
          expect(text.replaceAll(/\n {4}/g, " ")).toContain(
            "Removing it detaches this target without deleting the source or unregistering the skill.",
          );
          expect(output).toContain(
            "\u001b[33mThe target link is missing, but the skill is still recorded as installed.\u001b[39m",
          );
          const selectingMissing = stripVTControlCharacters(
            yield* runSelection(
              fixture,
              ["skills", "remove"],
              [
                ...Array.from({ length: 6 }, () => promptInput.down()),
                promptInput.space(),
                promptInput.space(),
                promptInput.enter(),
              ],
            ),
          );
          expect(selectingMissing).toContain("☒ missing (missing)");
          const adding = stripVTControlCharacters(
            yield* runSelection(
              fixture,
              ["skills", "add"],
              [promptInput.down(), promptInput.down(), promptInput.space(), promptInput.enter()],
            ),
          );
          expect(adding).toContain("broken (unavailable)");
          expect(adding).not.toContain("☒ broken");
          expect(adding).toContain("before adding it");
          expect(adding).not.toMatch(/PlatformError|FileSystem\./);
          const removing = stripVTControlCharacters(
            yield* runSelection(
              fixture,
              ["skills", "remove"],
              [promptInput.down(), promptInput.down(), promptInput.space(), promptInput.enter()],
            ),
          );
          expect(removing).toContain("☒ broken (unavailable)");
          yield* Effect.promise(() =>
            runtime.runPromise(
              Effect.gen(function* () {
                const skills = yield* Skills;
                expect((yield* skills.remove({ names: ["missing"] })).outcomes).toEqual([
                  { name: "missing", status: "removed" },
                ]);
                expect((yield* skills.list({})).entries.map((entry) => entry.name)).toEqual([
                  "copied",
                  "healthy",
                  "invalid",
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
          for (const name of ["alpha", "hidden"]) {
            yield* writeSkillFixture(fixture.sourceRoot, name, {
              name,
              description: `${name} description`,
              internal: name === "hidden",
            });
          }
          const runtime = yield* Effect.acquireRelease(
            Effect.sync(() =>
              ManagedRuntime.make(
                makeDotaiTestLayer(fixture).pipe(Layer.provideMerge(nodeCoreLayer)),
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
          const state = path.join(fixture.homeRoot, ".dotai", "skills-state.json");
          const before = yield* fs.readFileString(state);
          const output = yield* runSelection(fixture, ["skills", "remove", "--all-targets"]);
          expect(yield* fs.readFileString(state)).toBe(before);
          expect(output).toContain("Remove skills across all known targets");
          const unwrapped = stripVTControlCharacters(output).replaceAll(/\n {4}/g, "");
          expect(unwrapped).toContain(fixture.projectRoot);
          expect(unwrapped).toContain(other);
          expect(output).not.toContain("hidden");
          yield* fs.remove(path.join(fixture.localSkillsRoot, "alpha"));
          const selectableOutput = stripVTControlCharacters(
            yield* runSelection(
              fixture,
              ["skills", "remove", "--all-targets"],
              [
                promptInput.space(),
                promptInput.down(),
                promptInput.down(),
                promptInput.space(),
                promptInput.enter(),
              ],
            ),
          );
          expect(selectableOutput).toContain("alpha (missing)");
          expect(selectableOutput).toContain("The target link is missing");
          expect(selectableOutput).toContain("☒ alpha");
          yield* runSelection(fixture, [
            "skills",
            "remove",
            "--all-targets",
            "--all",
            "--non-interactive",
          ]);
          yield* Effect.promise(() =>
            runtime.runPromise(
              Effect.gen(function* () {
                const targets = yield* (yield* Skills).listAllTargets;
                expect(
                  targets.flatMap((target) => target.entries.map((entry) => entry.name)).sort(),
                ).toEqual(["hidden"]);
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
        for (const name of ["beta", "alpha", "hidden"]) {
          yield* writeSkillFixture(fixture.sourceRoot, name, {
            name,
            description: name + " complete description, including the final words",
            internal: name === "hidden",
          });
        }
        const registering = yield* runSelection(fixture, [
          "registry",
          "register",
          fixture.sourceRoot,
        ]);
        expect(registering.indexOf("alpha")).toBeLessThan(registering.indexOf("beta"));
        expect(registering).toContain("alpha complete description, including the final words");
        expect(stripVTControlCharacters(registering).replaceAll(/\n {4}/g, "")).toContain(
          fixture.sourceRoot,
        );
        expect(registering).not.toContain("hidden");
        const runtime = ManagedRuntime.make(
          makeDotaiTestLayer(fixture).pipe(Layer.provideMerge(nodeCoreLayer)),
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
        expect(adding).toContain("Copy skills to this project");
        expect(adding).toContain("Copies stay independent.");
        expect(adding).toContain("Enter Copy");
        expect(adding).toContain("Ctrl+C Cancel");
        expect(adding).not.toContain("live local");
        expect(adding.indexOf("alpha")).toBeLessThan(adding.indexOf("beta"));
        expect(adding).toContain("alpha complete description, including the final words");
        expect(stripVTControlCharacters(adding).replaceAll(/\n {4}/g, "")).toContain(
          fixture.sourceRoot,
        );
        expect(adding).not.toContain("hidden");
        expect(yield* fs.exists(fixture.lockfilePath)).toBe(false);
        yield* fs.remove(fixture.fixtureRoot, { recursive: true });
      }),
  );
});
