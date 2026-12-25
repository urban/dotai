import { expect, layer } from "@effect/vitest";
import { Effect, FileSystem, Layer, Path, PlatformError } from "effect";
import { ProjectContextSync } from "../src/internal/project-context/ProjectContextSync.js";
import { decodeProjectContextRegistry } from "../src/internal/project-context/ProjectContextRegistry.js";
import { makeMainLayer } from "./internal-layer.js";
import { CoreConfig as RuntimeDirectories } from "../src/CoreConfig.js";
import { Registry } from "../src/internal/registry/Registry.js";
import { RegistryMaintenance } from "../src/internal/registry/RegistryMaintenance.js";
import {
  nodeCoreLayer,
  makeDotaiFixturePaths,
  makeDotaiTestLayer,
  writeSkillFixture,
} from "./dotai-test-kit.js";
type DotaiFixturePaths = import("./dotai-test-kit.js").DotaiFixturePaths;
const withContext = <A, E, R>(fixture: DotaiFixturePaths, effect: Effect.Effect<A, E, R>) =>
  Effect.scoped(
    makeDotaiTestLayer(fixture).pipe(
      Layer.build,
      Effect.flatMap((context) => Effect.provideContext(effect, context)),
    ),
  );
const manifest = (name: string) => ({ name, description: `${name} complete description` });
layer(nodeCoreLayer)("project context add", (platformIt) => {
  platformIt.effect(
    "captures full registry toolboxes incrementally and keeps all ownership independent",
    () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const fixture = yield* makeDotaiFixturePaths("dotai-context-add-");
        yield* writeSkillFixture(fixture.sourceRoot, "alpha", manifest("alpha"));
        yield* writeSkillFixture(fixture.sourceRoot, "beta", manifest("beta"));
        yield* writeSkillFixture(fixture.sourceRoot, "hidden", {
          ...manifest("hidden"),
          internal: true,
        });
        const root = path.join(fixture.sourceRoot, "alpha");
        yield* fs.makeDirectory(path.join(root, ".hidden", "empty"), { recursive: true });
        const resourceBytes = new Uint8Array([0, 255, 10, 13, 0]);
        yield* fs.writeFile(path.join(root, ".hidden", "binary"), resourceBytes);
        yield* fs.symlink(".hidden/binary", path.join(root, "resource-link"));
        yield* fs.chmod(path.join(root, ".hidden", "binary"), 0o755);
        yield* withContext(
          fixture,
          Effect.scoped(
            Effect.gen(function* () {
              const registry = yield* Registry;
              yield* registry.register({
                source: fixture.sourceRoot,
                names: ["alpha", "beta", "hidden"],
              });
              const sync = yield* ProjectContextSync;
              const initial = yield* sync.preflight({
                invocationWorkingDirectory: fixture.projectRoot,
                catalog: { kind: "registry" },
                mode: "add",
              });
              expect(initial.currentSkills.map((skill) => skill.name)).toEqual(["alpha", "beta"]);
              expect((yield* initial.preview([])).noOp).toBe(true);
              expect(yield* fs.exists(path.join(fixture.projectRoot, ".agents", "context"))).toBe(
                false,
              );
              yield* initial.apply(["alpha"]);
              const next = yield* sync.preflight({
                invocationWorkingDirectory: fixture.projectRoot,
                catalog: { kind: "registry" },
                mode: "add",
              });
              expect(next.currentSkills.map((skill) => skill.name)).toEqual(["beta"]);
              yield* next.apply(["beta"]);
              expect((yield* (yield* RegistryMaintenance).unregister(["alpha"]))[0]?.status).toBe(
                "unregistered",
              );
            }),
          ),
        );
        const installed = path.join(fixture.projectRoot, ".agents", "context", "project-skills");
        expect(
          Array.from(yield* fs.readFile(path.join(installed, "alpha", ".hidden", "binary"))),
        ).toEqual(Array.from(resourceBytes));
        expect(yield* fs.readLink(path.join(installed, "alpha", "resource-link"))).toBe(
          ".hidden/binary",
        );
        expect(
          (yield* fs.stat(path.join(installed, "alpha", ".hidden", "binary"))).mode & 0o111,
        ).not.toBe(0);
        expect(yield* fs.exists(path.join(installed, "alpha", ".hidden", "empty"))).toBe(true);
        expect(yield* fs.exists(path.join(fixture.projectRoot, "dotai-lock.json"))).toBe(false);
        expect(yield* fs.exists(path.join(fixture.localSkillsRoot, "alpha"))).toBe(false);
        const encoded = yield* fs.readFileString(
          path.join(path.dirname(installed), "project-skills.json"),
        );
        const owned = yield* decodeProjectContextRegistry(encoded);
        expect(owned.version).toBe(2);
        expect(owned.skills.map((skill) => [skill.name, skill.catalog])).toEqual([
          ["alpha", "registry"],
          ["beta", "registry"],
        ]);
        expect(yield* fs.readFileString(path.join(fixture.projectRoot, "AGENTS.md"))).toContain(
          "project-skills/alpha/SKILL.md",
        );
      }),
  );
  platformIt.effect(
    "preserves per-entry provenance when adding from a recursive direct source",
    () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const fixture = yield* makeDotaiFixturePaths("dotai-context-direct-");
        yield* writeSkillFixture(fixture.sourceRoot, "alpha", manifest("alpha"));
        const other = path.join(fixture.fixtureRoot, "other-source");
        yield* writeSkillFixture(path.join(other, "skills", "in-progress", "engineering"), "beta", {
          ...manifest("beta"),
          dependencies: ["external-helper"],
        });
        yield* withContext(
          fixture,
          Effect.scoped(
            Effect.gen(function* () {
              yield* (yield* Registry).register({ source: fixture.sourceRoot, names: ["alpha"] });
              const sync = yield* ProjectContextSync;
              yield* (yield* sync.preflight({
                invocationWorkingDirectory: fixture.projectRoot,
                catalog: { kind: "registry" },
                mode: "add",
              })).apply(["alpha"]);
              const alphaBefore = yield* fs.readFileString(
                path.join(
                  fixture.projectRoot,
                  ".agents",
                  "context",
                  "project-skills",
                  "alpha",
                  "SKILL.md",
                ),
              );
              const direct = yield* sync.preflight({
                invocationWorkingDirectory: fixture.projectRoot,
                catalog: { kind: "source", source: other },
                mode: "add",
              });
              expect(
                direct.currentSkills.map((skill) => [skill.name, skill.category, skill.draft]),
              ).toEqual([["beta", "engineering", true]]);
              const receipt = yield* direct.apply(["beta"]);
              expect(receipt.registry.skills.map((skill) => [skill.name, skill.catalog])).toEqual([
                ["alpha", "registry"],
                ["beta", "source"],
              ]);
              expect(
                yield* fs.readFileString(
                  path.join(
                    fixture.projectRoot,
                    ".agents",
                    "context",
                    "project-skills",
                    "alpha",
                    "SKILL.md",
                  ),
                ),
              ).toBe(alphaBefore);
            }),
          ),
        );
      }),
  );
  platformIt.effect("rejects old/corrupt manifests and changed ownership before publishing", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const fixture = yield* makeDotaiFixturePaths("dotai-context-preflight-");
      yield* writeSkillFixture(fixture.sourceRoot, "alpha", manifest("alpha"));
      const contextRoot = path.join(fixture.projectRoot, ".agents", "context");
      yield* fs.makeDirectory(contextRoot, { recursive: true });
      const old = '{"version":1,"skills":[]}';
      yield* fs.writeFileString(path.join(contextRoot, "project-skills.json"), old);
      yield* withContext(
        fixture,
        Effect.scoped(
          Effect.gen(function* () {
            const sync = yield* ProjectContextSync;
            const failure = yield* sync
              .preflight({
                invocationWorkingDirectory: fixture.projectRoot,
                catalog: { kind: "source", source: fixture.sourceRoot },
                mode: "add",
              })
              .pipe(Effect.flip);
            expect(failure.reason).toContain("Only context v2");
            expect(yield* fs.readFileString(path.join(contextRoot, "project-skills.json"))).toBe(
              old,
            );
            yield* fs.remove(path.join(contextRoot, "project-skills.json"));
            const prepared = yield* sync.preflight({
              invocationWorkingDirectory: fixture.projectRoot,
              catalog: { kind: "source", source: fixture.sourceRoot },
              mode: "add",
            });
            yield* fs.writeFileString(
              path.join(fixture.projectRoot, "AGENTS.md"),
              "Concurrent user edit\n",
            );
            const changed = yield* prepared.apply(["alpha"]).pipe(Effect.flip);
            expect(changed._tag).toBe("ProjectContextApplicationError");
            if (changed._tag === "ProjectContextApplicationError") {
              expect(changed.partialState).toBe(false);
            }
            expect(yield* fs.exists(path.join(contextRoot, "project-skills", "alpha"))).toBe(false);
            expect(yield* fs.readFileString(path.join(fixture.projectRoot, "AGENTS.md"))).toBe(
              "Concurrent user edit\n",
            );
          }),
        ),
      );
    }),
  );
  platformIt.effect(
    "rejects registry identity replacement after preview even for identical content",
    () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const fixture = yield* makeDotaiFixturePaths("dotai-context-identity-");
        yield* writeSkillFixture(fixture.sourceRoot, "alpha", manifest("alpha"));
        const other = path.join(fixture.fixtureRoot, "other");
        yield* writeSkillFixture(other, "alpha", manifest("alpha"));
        yield* withContext(
          fixture,
          Effect.scoped(
            Effect.gen(function* () {
              const registry = yield* Registry;
              const maintenance = yield* RegistryMaintenance;
              const sync = yield* ProjectContextSync;
              yield* registry.register({ source: fixture.sourceRoot, names: ["alpha"] });
              const prepared = yield* sync.preflight({
                invocationWorkingDirectory: fixture.projectRoot,
                catalog: { kind: "registry" },
                mode: "add",
              });
              yield* maintenance.unregister(["alpha"]);
              yield* registry.register({ source: other, names: ["alpha"] });
              const failure = yield* prepared.apply(["alpha"]).pipe(Effect.flip);
              expect(failure._tag).toBe("ProjectContextApplicationError");
              expect(
                yield* fs.exists(
                  path.join(fixture.projectRoot, ".agents", "context", "project-skills", "alpha"),
                ),
              ).toBe(false);
            }),
          ),
        );
      }),
  );
  platformIt.effect(
    "retains published toolboxes and reports scoped recovery after a manifest save failure",
    () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const fixture = yield* makeDotaiFixturePaths("dotai-context-failure-");
        yield* writeSkillFixture(fixture.sourceRoot, "alpha", manifest("alpha"));
        const failing = FileSystem.FileSystem.of({
          ...fs,
          rename: (from, to) =>
            to.endsWith("project-skills.json")
              ? Effect.fail(
                  PlatformError.systemError({
                    _tag: "PermissionDenied",
                    module: "FileSystem",
                    method: "rename",
                    pathOrDescriptor: to,
                  }),
                )
              : fs.rename(from, to),
        });
        const injectedLayer = makeMainLayer(
          RuntimeDirectories.layerForPaths({
            platform: process.platform,
            currentWorkingDirectory: fixture.projectRoot,
            homeDirectory: fixture.homeRoot,
          }),
        ).pipe(
          Layer.provide(
            Layer.mergeAll(nodeCoreLayer, Layer.succeed(FileSystem.FileSystem, failing)),
          ),
        );
        const failure = yield* Effect.scoped(
          injectedLayer.pipe(
            Layer.build,
            Effect.flatMap((context) =>
              Effect.provideContext(
                Effect.scoped(
                  Effect.gen(function* () {
                    const sync = yield* ProjectContextSync;
                    const prepared = yield* sync.preflight({
                      invocationWorkingDirectory: fixture.projectRoot,
                      catalog: { kind: "source", source: fixture.sourceRoot },
                      mode: "add",
                    });
                    return yield* prepared.apply(["alpha"]);
                  }),
                ),
                context,
              ),
            ),
          ),
        ).pipe(Effect.flip);
        expect(failure._tag).toBe("ProjectContextApplicationError");
        if (failure._tag === "ProjectContextApplicationError") {
          expect(failure.partialState).toBe(true);
          expect(failure.reason).toContain("Review Git changes");
          expect(failure.reason).toContain("project-skills.json");
        }
        expect(
          yield* fs.exists(
            path.join(
              fixture.projectRoot,
              ".agents",
              "context",
              "project-skills",
              "alpha",
              "SKILL.md",
            ),
          ),
        ).toBe(true);
        expect(
          yield* fs.exists(
            path.join(fixture.projectRoot, ".agents", "context", "project-skills.json"),
          ),
        ).toBe(false);
      }),
  );

  platformIt.effect("rejects a direct source root retarget after preview", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const fixture = yield* makeDotaiFixturePaths("context-source-retarget-");
      yield* writeSkillFixture(fixture.sourceRoot, "alpha", manifest("alpha"));
      const other = path.join(fixture.fixtureRoot, "other");
      yield* writeSkillFixture(other, "alpha", manifest("alpha"));
      yield* withContext(
        fixture,
        Effect.scoped(
          Effect.gen(function* () {
            const prepared = yield* (yield* ProjectContextSync).preflight({
              invocationWorkingDirectory: fixture.projectRoot,
              catalog: { kind: "source", source: fixture.sourceRoot },
              mode: "add",
            });
            yield* fs.rename(
              path.join(fixture.sourceRoot, "alpha"),
              path.join(fixture.sourceRoot, "previous-alpha"),
            );
            yield* fs.symlink(path.join(other, "alpha"), path.join(fixture.sourceRoot, "alpha"));
            const failure = yield* prepared.apply(["alpha"]).pipe(Effect.flip);
            expect(failure._tag).toBe("ProjectContextApplicationError");
            expect(
              yield* fs.exists(
                path.join(fixture.projectRoot, ".agents", "context", "project-skills", "alpha"),
              ),
            ).toBe(false);
          }),
        ),
      );
    }),
  );
  platformIt.effect("rejects a physically replaced target after preview before publishing", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const fixture = yield* makeDotaiFixturePaths("context-target-retarget-");
      yield* writeSkillFixture(fixture.sourceRoot, "alpha", manifest("alpha"));
      yield* withContext(
        fixture,
        Effect.scoped(
          Effect.gen(function* () {
            const prepared = yield* (yield* ProjectContextSync).preflight({
              invocationWorkingDirectory: fixture.projectRoot,
              catalog: { kind: "source", source: fixture.sourceRoot },
              mode: "add",
            });
            yield* fs.rename(
              fixture.projectRoot,
              path.join(fixture.fixtureRoot, "original-project"),
            );
            yield* fs.makeDirectory(fixture.projectRoot);
            const failure = yield* prepared.apply(["alpha"]).pipe(Effect.flip);
            expect(failure._tag).toBe("ProjectContextApplicationError");
            if (failure._tag === "ProjectContextApplicationError") {
              expect(failure.partialState).toBe(false);
            }
            expect(
              yield* fs.exists(
                path.join(fixture.projectRoot, ".agents", "context", "project-skills", "alpha"),
              ),
            ).toBe(false);
          }),
        ),
      );
    }),
  );
  platformIt.effect(
    "keeps valid additions usable beside an unrouteable registered description",
    () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const fixture = yield* makeDotaiFixturePaths("context-invalid-sibling-");
        yield* writeSkillFixture(fixture.sourceRoot, "alpha", manifest("alpha"));
        const poison = path.join(fixture.sourceRoot, "poison");
        yield* fs.makeDirectory(poison);
        yield* fs.writeFileString(
          path.join(poison, "SKILL.md"),
          "---\nname: poison\ndescription: |\n  Safe introduction\n  <!-- dotai context start -->\n---\n",
        );
        yield* withContext(
          fixture,
          Effect.scoped(
            Effect.gen(function* () {
              yield* (yield* Registry).register({
                source: fixture.sourceRoot,
                names: ["alpha", "poison"],
              });
              const prepared = yield* (yield* ProjectContextSync).preflight({
                invocationWorkingDirectory: fixture.projectRoot,
                catalog: { kind: "registry" },
                mode: "add",
              });
              expect(prepared.currentSkills.map((skill) => skill.name)).toEqual(["alpha"]);
              expect(prepared.diagnostics.map((diagnostic) => diagnostic.name)).toEqual(["poison"]);
              yield* prepared.apply(["alpha"]);
            }),
          ),
        );
        expect(
          yield* fs.exists(
            path.join(
              fixture.projectRoot,
              ".agents",
              "context",
              "project-skills",
              "alpha",
              "SKILL.md",
            ),
          ),
        ).toBe(true);
      }),
  );
  platformIt.effect(
    "preserves recursive direct discovery beneath a toolbox without following resource links",
    () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const fixture = yield* makeDotaiFixturePaths("context-recursive-source-");
        yield* writeSkillFixture(fixture.sourceRoot, "outer", manifest("outer"));
        const outer = path.join(fixture.sourceRoot, "outer");
        yield* writeSkillFixture(path.join(outer, "references"), "inner", manifest("inner"));
        yield* fs.symlink("references/inner", path.join(outer, "linked-resource"));
        yield* withContext(
          fixture,
          Effect.scoped(
            Effect.gen(function* () {
              const prepared = yield* (yield* ProjectContextSync).preflight({
                invocationWorkingDirectory: fixture.projectRoot,
                catalog: { kind: "source", source: fixture.sourceRoot },
                mode: "add",
              });
              expect(prepared.currentSkills.map((skill) => skill.name)).toEqual(["inner", "outer"]);
              const receipt = yield* prepared.apply(["outer"]);
              expect(receipt.registry.skills.map((skill) => skill.name)).toEqual(["outer"]);
            }),
          ),
        );
        const copied = path.join(
          fixture.projectRoot,
          ".agents",
          "context",
          "project-skills",
          "outer",
        );
        expect(yield* fs.exists(path.join(copied, "references", "inner", "SKILL.md"))).toBe(true);
        expect(yield* fs.readLink(path.join(copied, "linked-resource"))).toBe("references/inner");
      }),
  );
});
