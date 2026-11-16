import { expect, layer } from "@effect/vitest";
import { Effect, FileSystem, Layer, Path } from "effect";
import * as ChildProcess from "effect/unstable/process/ChildProcess";
import * as ChildProcessSpawner from "effect/unstable/process/ChildProcessSpawner";
import { makeMainLayer } from "../src/internal/InternalLayer";
import { ProjectContextState } from "../src/internal/project-context/ProjectContextState";
import { ProjectContextStatus } from "../src/internal/project-context/ProjectContextStatus";
import { ProjectContextSync } from "../src/internal/project-context/ProjectContextSync";
import { Registry } from "../src/internal/registry/Registry";
import { RegistryMaintenance } from "../src/internal/registry/RegistryMaintenance";
import { CoreConfig as RuntimeDirectories } from "../src/CoreConfig";
import { SourceWorkspace } from "../src/internal/source/SourceWorkspace";
import {
  bunCoreLayer,
  createBareGitSkillSource,
  initializeGitRepository,
  makeDotaiFixturePaths,
  makeDotaiTestLayer,
  writeSkillFixture,
} from "./dotai-test-kit";
type Fixture = import("./dotai-test-kit").DotaiFixturePaths;
const withContext = <A, E, R>(fixture: Fixture, effect: Effect.Effect<A, E, R>) =>
  Effect.scoped(
    Layer.build(
      ProjectContextState.layer.pipe(Layer.provideMerge(makeDotaiTestLayer(fixture))),
    ).pipe(Effect.flatMap((context) => Effect.provideContext(effect, context))),
  );
const manifest = (name: string) => ({ name, description: name + " full description" });

layer(bunCoreLayer)("selected context maintenance", (platformIt) => {
  platformIt.effect(
    "updates one stale registry entry while skipped content, routes, and catalog provenance stay eligible",
    () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const fixture = yield* makeDotaiFixturePaths("context-selected-registry-");
        for (const name of ["alpha", "beta", "gamma"])
          yield* writeSkillFixture(fixture.sourceRoot, name, manifest(name));
        yield* fs.writeFileString(
          path.join(fixture.projectRoot, "AGENTS.md"),
          "Unmanaged guidance\n",
        );
        yield* withContext(
          fixture,
          Effect.scoped(
            Effect.gen(function* () {
              const registry = yield* Registry;
              const sync = yield* ProjectContextSync;
              const state = yield* ProjectContextState;
              const options = { invocationWorkingDirectory: fixture.projectRoot };
              yield* registry.register({
                source: fixture.sourceRoot,
                names: ["alpha", "beta", "gamma"],
              });
              yield* (yield* sync.preflight({
                ...options,
                mode: "add",
                catalog: { kind: "registry" },
              })).apply(["alpha"]);
              yield* (yield* sync.preflight({
                ...options,
                mode: "add",
                catalog: { kind: "source", source: fixture.sourceRoot },
              })).apply(["beta"]);
              const before = yield* state.read(options);
              const beta = before.registry.skills.find((entry) => entry.name === "beta");
              const betaBytes = yield* fs.readFile(
                path.join(before.target.skillsPath, "beta", "SKILL.md"),
              );
              yield* fs.writeFileString(
                path.join(fixture.sourceRoot, "alpha", "resource"),
                "alpha next",
              );
              yield* fs.writeFileString(
                path.join(fixture.sourceRoot, "beta", "resource"),
                "beta next",
              );
              const prepared = yield* sync.preflight({
                ...options,
                mode: "sync",
                catalog: { kind: "registry" },
              });
              expect(prepared.currentSkills.map((entry) => entry.name)).toEqual(["alpha", "beta"]);
              expect(
                prepared.currentSkills.every((entry) => entry.comparison.kind === "update"),
              ).toBe(true);
              expect(prepared.currentSkills[0]?.sourceLabel).toContain(fixture.sourceRoot);
              expect(
                (yield* prepared.preview(["alpha"])).plan.steps.map((step) => [
                  step._tag,
                  step.skill.name,
                ]),
              ).toEqual([["Replace", "alpha"]]);
              yield* prepared.apply(["alpha"]);
              const after = yield* state.read(options);
              expect(after.registry.skills.find((entry) => entry.name === "beta")).toEqual(beta);
              expect(
                Array.from(
                  yield* fs.readFile(path.join(after.target.skillsPath, "beta", "SKILL.md")),
                ),
              ).toEqual(Array.from(betaBytes));
              expect(yield* fs.exists(path.join(after.target.skillsPath, "beta", "resource"))).toBe(
                false,
              );
              expect(
                yield* fs.readFileString(path.join(after.target.skillsPath, "alpha", "resource")),
              ).toBe("alpha next");
              expect(after.routing).toBe(before.routing);
              const next = yield* sync.preflight({
                ...options,
                mode: "sync",
                catalog: { kind: "registry" },
              });
              expect(next.currentSkills.map((entry) => entry.name)).toEqual(["beta"]);
              expect((yield* next.preview([])).noOp).toBe(true);
              yield* next.apply([]);
              expect((yield* state.read(options)).encoded).toBe(after.encoded);
            }),
          ),
        );
      }),
  );

  platformIt.effect(
    "direct sync excludes current and never-added skills and updates an owned internal skill only when selected",
    () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const fixture = yield* makeDotaiFixturePaths("context-selected-direct-");
        for (const name of ["alpha", "beta", "hidden"])
          yield* writeSkillFixture(fixture.sourceRoot, name, manifest(name));
        yield* withContext(
          fixture,
          Effect.scoped(
            Effect.gen(function* () {
              const sync = yield* ProjectContextSync;
              const state = yield* ProjectContextState;
              const options = { invocationWorkingDirectory: fixture.projectRoot };
              const catalog = { kind: "source", source: fixture.sourceRoot };
              yield* (yield* sync.preflight({
                ...options,
                mode: "add",
                catalog: { kind: "source", source: fixture.sourceRoot },
              })).apply(["alpha", "beta", "hidden"]);
              yield* writeSkillFixture(fixture.sourceRoot, "hidden", {
                ...manifest("hidden"),
                internal: true,
              });
              yield* fs.writeFileString(path.join(fixture.sourceRoot, "beta", "resource"), "next");
              yield* writeSkillFixture(fixture.sourceRoot, "new-skill", manifest("new-skill"));
              const prepared = yield* sync.preflight({
                ...options,
                mode: "sync",
                catalog: { kind: "source", source: catalog.source },
              });
              expect(prepared.currentSkills.map((entry) => entry.name)).toEqual(["beta", "hidden"]);
              const before = yield* state.read(options);
              yield* prepared.apply(["hidden"]);
              const next = yield* sync.preflight({
                ...options,
                mode: "sync",
                catalog: { kind: "source", source: fixture.sourceRoot },
              });
              expect(next.currentSkills.map((entry) => entry.name)).toEqual(["beta"]);
              expect(
                (yield* state.read(options)).registry.skills.find((entry) => entry.name === "beta"),
              ).toEqual(before.registry.skills.find((entry) => entry.name === "beta"));
            }),
          ),
        );
      }),
  );

  platformIt.effect(
    "isolates drifted, missing, and unavailable siblings while a valid selected update succeeds",
    () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const fixture = yield* makeDotaiFixturePaths("context-blocked-siblings-");
        for (const name of ["alpha", "beta", "gamma", "delta"])
          yield* writeSkillFixture(fixture.sourceRoot, name, manifest(name));
        yield* withContext(
          fixture,
          Effect.scoped(
            Effect.gen(function* () {
              const registry = yield* Registry;
              const sync = yield* ProjectContextSync;
              const state = yield* ProjectContextState;
              const options = { invocationWorkingDirectory: fixture.projectRoot };
              yield* registry.register({
                source: fixture.sourceRoot,
                names: ["alpha", "beta", "gamma", "delta"],
              });
              yield* (yield* sync.preflight({
                ...options,
                mode: "add",
                catalog: { kind: "registry" },
              })).apply(["alpha", "beta", "gamma", "delta"]);
              const before = yield* state.read(options);
              yield* fs.writeFileString(
                path.join(before.target.skillsPath, "beta", "user-edit"),
                "preserve me",
              );
              yield* fs.remove(path.join(before.target.skillsPath, "delta"), { recursive: true });
              yield* fs.remove(path.join(fixture.sourceRoot, "gamma"), { recursive: true });
              for (const name of ["alpha", "beta", "delta"])
                yield* fs.writeFileString(path.join(fixture.sourceRoot, name, "resource"), "new");
              const prepared = yield* sync.preflight({
                ...options,
                mode: "sync",
                catalog: { kind: "registry" },
              });
              expect(prepared.currentSkills.map((entry) => entry.name)).toEqual(["alpha"]);
              expect(new Set(prepared.diagnostics.map((item) => item.name))).toEqual(
                new Set(["beta", "delta", "gamma"]),
              );
              yield* prepared.apply(["alpha"]);
              expect(
                yield* fs.readFileString(path.join(before.target.skillsPath, "beta", "user-edit")),
              ).toBe("preserve me");
              expect(yield* fs.exists(path.join(before.target.skillsPath, "delta"))).toBe(false);
              const after = yield* state.read(options);
              expect(after.registry.skills.filter((entry) => entry.name !== "alpha")).toEqual(
                before.registry.skills.filter((entry) => entry.name !== "alpha"),
              );
            }),
          ),
        );
      }),
  );

  platformIt.effect(
    "retirement preserves snapshots, matching re-registration restores updates, and another origin conflicts",
    () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const fixture = yield* makeDotaiFixturePaths("context-retirement-");
        yield* writeSkillFixture(fixture.sourceRoot, "alpha", manifest("alpha"));
        const other = path.join(fixture.fixtureRoot, "other-source");
        yield* writeSkillFixture(other, "alpha", manifest("alpha"));
        yield* withContext(
          fixture,
          Effect.scoped(
            Effect.gen(function* () {
              const registry = yield* Registry;
              const maintenance = yield* RegistryMaintenance;
              const sync = yield* ProjectContextSync;
              const state = yield* ProjectContextState;
              const status = yield* ProjectContextStatus;
              const options = { invocationWorkingDirectory: fixture.projectRoot };
              yield* registry.register({ source: fixture.sourceRoot, names: ["alpha"] });
              yield* (yield* sync.preflight({
                ...options,
                mode: "add",
                catalog: { kind: "registry" },
              })).apply(["alpha"]);
              const before = yield* state.read(options);
              yield* maintenance.unregister(["alpha"]);
              expect((yield* status.inspect(options)).sources[0]?.state).toBe("retired");
              expect(
                (yield* sync.preflight({ ...options, mode: "sync", catalog: { kind: "registry" } }))
                  .currentSkills,
              ).toEqual([]);
              expect((yield* state.read(options)).encoded).toBe(before.encoded);
              yield* fs.writeFileString(path.join(fixture.sourceRoot, "alpha", "resource"), "new");
              yield* registry.register({ source: fixture.sourceRoot, names: ["alpha"] });
              expect(
                (yield* sync.preflight({
                  ...options,
                  mode: "sync",
                  catalog: { kind: "registry" },
                })).currentSkills.map((entry) => entry.name),
              ).toEqual(["alpha"]);
              yield* maintenance.unregister(["alpha"]);
              yield* registry.register({ source: other, names: ["alpha"] });
              const conflict = yield* sync.preflight({
                ...options,
                mode: "sync",
                catalog: { kind: "registry" },
              });
              expect(conflict.currentSkills).toEqual([]);
              expect(conflict.diagnostics[0]?.reason).toContain("different original source");
              expect((yield* status.inspect(options)).sources[0]?.state).toBe("identity-conflict");
              expect((yield* state.read(options)).encoded).toBe(before.encoded);
            }),
          ),
        );
      }),
  );

  platformIt.effect(
    "removes only selected clean owned context offline and protects edited or missing memberships",
    () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const fixture = yield* makeDotaiFixturePaths("context-explicit-remove-");
        for (const name of ["alpha", "beta", "gamma"])
          yield* writeSkillFixture(fixture.sourceRoot, name, manifest(name));
        yield* fs.writeFileString(path.join(fixture.projectRoot, "AGENTS.md"), "Unmanaged notes\n");
        yield* withContext(
          fixture,
          Effect.scoped(
            Effect.gen(function* () {
              const sync = yield* ProjectContextSync;
              const state = yield* ProjectContextState;
              const options = { invocationWorkingDirectory: fixture.projectRoot };
              yield* (yield* sync.preflight({
                ...options,
                mode: "add",
                catalog: { kind: "source", source: fixture.sourceRoot },
              })).apply(["alpha", "beta", "gamma"]);
              const before = yield* state.read(options);
              yield* fs.remove(fixture.sourceRoot, { recursive: true });
              const prepared = yield* sync.preflight({ ...options, mode: "remove" });
              expect(
                (yield* prepared.preview(["alpha"])).plan.steps.map((step) => [
                  step._tag,
                  step.skill.name,
                ]),
              ).toEqual([["Delete", "alpha"]]);
              yield* prepared.apply(["alpha"]);
              const after = yield* state.read(options);
              expect(after.registry.skills.map((entry) => entry.name)).toEqual(["beta", "gamma"]);
              expect(after.registry.skills).toEqual(
                before.registry.skills.filter((entry) => entry.name !== "alpha"),
              );
              expect(after.routing).toContain("Unmanaged notes");
              expect(after.routing).not.toContain("project-skills/alpha/SKILL.md");
              expect(yield* fs.exists(path.join(after.target.skillsPath, "alpha"))).toBe(false);
              yield* fs.writeFileString(
                path.join(after.target.skillsPath, "beta", "user-edit"),
                "keep",
              );
              yield* fs.remove(path.join(after.target.skillsPath, "gamma"), { recursive: true });
              const blocked = yield* sync.preflight({ ...options, mode: "remove" });
              expect(blocked.currentSkills).toEqual([]);
              expect(blocked.diagnostics.map((item) => item.name)).toEqual(["beta", "gamma"]);
              expect((yield* blocked.apply(["beta"]).pipe(Effect.flip))._tag).toBe(
                "ProjectContextDesiredSetInvalidError",
              );
              expect((yield* state.read(options)).encoded).toBe(after.encoded);
              expect(
                yield* fs.readFileString(path.join(after.target.skillsPath, "beta", "user-edit")),
              ).toBe("keep");
            }),
          ),
        );
      }),
  );

  platformIt.effect(
    "retains the previous owned copy if a removed destination reappears during metadata saving",
    () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const fixture = yield* makeDotaiFixturePaths("context-remove-interference-");
        yield* writeSkillFixture(fixture.sourceRoot, "alpha", manifest("alpha"));
        yield* withContext(
          fixture,
          Effect.scoped(
            Effect.gen(function* () {
              yield* (yield* (yield* ProjectContextSync).preflight({
                invocationWorkingDirectory: fixture.projectRoot,
                mode: "add",
                catalog: { kind: "source", source: fixture.sourceRoot },
              })).apply(["alpha"]);
            }),
          ),
        );
        const root = yield* fs.realPath(fixture.projectRoot);
        const destination = path.join(root, ".agents", "context", "project-skills", "alpha");
        const ownership = path.join(root, ".agents", "context", "project-skills.json");
        let retained: string | undefined;
        const interfering = FileSystem.FileSystem.of({
          ...fs,
          rename: Effect.fnUntraced(function* (from, to) {
            yield* fs.rename(from, to);
            if (from === destination) retained = to;
            if (to === ownership) {
              yield* fs.makeDirectory(destination);
              yield* fs.writeFileString(path.join(destination, "user-reappearance"), "user bytes");
            }
          }),
        });
        const injected = makeMainLayer(
          RuntimeDirectories.layerForPaths({
            platform: process.platform,
            currentWorkingDirectory: fixture.projectRoot,
            homeDirectory: fixture.homeRoot,
          }),
        ).pipe(
          Layer.provide(
            Layer.mergeAll(bunCoreLayer, Layer.succeed(FileSystem.FileSystem, interfering)),
          ),
        );
        const failure = yield* Effect.scoped(
          Layer.build(injected).pipe(
            Effect.flatMap((context) =>
              Effect.provideContext(
                Effect.gen(function* () {
                  return yield* (yield* (yield* ProjectContextSync).preflight({
                    invocationWorkingDirectory: fixture.projectRoot,
                    mode: "remove",
                  })).apply(["alpha"]);
                }),
                context,
              ),
            ),
          ),
        ).pipe(Effect.flip);
        expect(failure._tag).toBe("ProjectContextApplicationError");
        if (failure._tag === "ProjectContextApplicationError")
          expect(failure.partialState).toBe(true);
        expect(yield* fs.readFileString(path.join(destination, "user-reappearance"))).toBe(
          "user bytes",
        );
        expect(retained).toBeDefined();
        if (retained !== undefined)
          expect(yield* fs.readFileString(path.join(retained, "SKILL.md"))).toContain(
            "alpha full description",
          );
      }),
  );

  platformIt.effect(
    "does not offer content-identical Git commits and status does not acquire direct Git sources",
    () =>
      Effect.gen(function* () {
        const processes = yield* ChildProcessSpawner.ChildProcessSpawner;
        const fixture = yield* makeDotaiFixturePaths("context-git-status-");
        const workingTrees: Array<string> = [];
        const locator = yield* createBareGitSkillSource({
          fixtureRoot: fixture.fixtureRoot,
          repositoryName: "catalog",
          writeSkills: (root) =>
            Effect.gen(function* () {
              workingTrees.push(root);
              yield* writeSkillFixture(root, "alpha", manifest("alpha"));
            }),
        });
        const tree = workingTrees[0];
        if (tree === undefined)
          return yield* Effect.fail("Fixture did not supply its working tree");
        yield* withContext(
          fixture,
          Effect.scoped(
            Effect.gen(function* () {
              const sync = yield* ProjectContextSync;
              const options = { invocationWorkingDirectory: fixture.projectRoot };
              yield* (yield* sync.preflight({
                ...options,
                mode: "add",
                catalog: { kind: "source", source: locator },
              })).apply(["alpha"]);
              for (const args of [
                ["commit", "--allow-empty", "-m", "same delivered bytes"],
                ["push", "origin", "HEAD"],
              ])
                yield* processes.string(ChildProcess.make("git", args, { cwd: tree }));
              const prepared = yield* sync.preflight({
                ...options,
                mode: "sync",
                catalog: { kind: "source", source: locator },
              });
              expect(prepared.currentSkills).toEqual([]);
              const workspace = yield* SourceWorkspace;
              const calls: Array<string> = [];
              const observed = SourceWorkspace.of({
                ...workspace,
                stage: Effect.fnUntraced(function* (source) {
                  calls.push(source);
                  return yield* workspace.stage(source);
                }),
              });
              const statusContext = yield* Layer.build(
                Layer.fresh(ProjectContextStatus.layer).pipe(
                  Layer.provide(Layer.succeed(SourceWorkspace, observed)),
                ),
              );
              const report = yield* Effect.provideContext(
                Effect.gen(function* () {
                  return yield* (yield* ProjectContextStatus).inspect(options);
                }),
                statusContext,
              );
              expect(report.toolboxes[0]?._tag).toBe("Current");
              expect(report.sources[0]?.state).toBe("unverified");
              expect(calls).toEqual([]);
              expect(report.sources[0]?.snapshot.kind).toBe("git");
            }),
          ),
        );
      }),
  );

  platformIt.effect(
    "reports source updates separately from local drift and Git ignore/tracking advisories without writing",
    () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const processes = yield* ChildProcessSpawner.ChildProcessSpawner;
        const fixture = yield* makeDotaiFixturePaths("context-source-status-");
        yield* fs.writeFileString(path.join(fixture.projectRoot, "README.md"), "project");
        yield* initializeGitRepository(fixture.projectRoot);
        yield* writeSkillFixture(fixture.sourceRoot, "alpha", manifest("alpha"));
        yield* withContext(
          fixture,
          Effect.scoped(
            Effect.gen(function* () {
              const sync = yield* ProjectContextSync;
              const state = yield* ProjectContextState;
              const status = yield* ProjectContextStatus;
              const options = { invocationWorkingDirectory: fixture.projectRoot };
              yield* (yield* sync.preflight({
                ...options,
                mode: "add",
                catalog: { kind: "source", source: fixture.sourceRoot },
              })).apply(["alpha"]);
              const before = yield* state.read(options);
              yield* fs.writeFileString(
                path.join(fixture.projectRoot, ".gitignore"),
                "/.agents/\n",
              );
              yield* fs.makeDirectory(path.join(before.target.skillsPath, "unmanaged"));
              yield* fs.writeFileString(path.join(fixture.sourceRoot, "alpha", "resource"), "next");
              yield* fs.writeFileString(
                path.join(before.target.skillsPath, "alpha", "user-edit"),
                "keep",
              );
              const gitBefore = yield* processes.string(
                ChildProcess.make("git", ["status", "--porcelain", "--untracked-files=all"], {
                  cwd: fixture.projectRoot,
                }),
              );
              const report = yield* status.inspect(options);
              expect(report.toolboxes[0]?._tag).toBe("Drifted");
              expect(report.sources[0]?.state).toBe("update-available");
              expect(report.conflicts).toEqual(["unmanaged"]);
              expect(report.git.state).toBe("repository");
              if (report.git.state === "repository") {
                expect(report.git.ignoredPaths).toContain(".agents/context/project-skills.json");
                expect(report.git.untrackedPaths).toContain("AGENTS.md");
              }
              expect((yield* state.read(options)).encoded).toBe(before.encoded);
              expect(
                yield* processes.string(
                  ChildProcess.make("git", ["status", "--porcelain", "--untracked-files=all"], {
                    cwd: fixture.projectRoot,
                  }),
                ),
              ).toBe(gitBefore);
            }),
          ),
        );
      }),
  );
});
