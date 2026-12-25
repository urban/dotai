import { expect, layer } from "@effect/vitest";
import { Effect, FileSystem, Layer, Path } from "effect";
import { CoreConfig } from "../src/CoreConfig.js";
import { makeCoreLayer } from "../src/CoreLayer.js";
import { Registry } from "../src/Registry.js";
import {
  nodeCoreLayer,
  createBareGitSkillSource,
  makeDotaiFixturePaths,
  writeSkillFixture,
} from "./dotai-test-kit.js";

layer(nodeCoreLayer)("registration eligibility", (it) => {
  it.effect("previews conflicts without writing and rechecks eligibility when registering", () =>
    Effect.scoped(
      Effect.gen(function* () {
        const fixture = yield* makeDotaiFixturePaths("registration-choices-");
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        yield* Effect.addFinalizer(() =>
          fs
            .remove(fixture.fixtureRoot, { recursive: true })
            .pipe(Effect.catchTag("PlatformError", (error) => Effect.die(error))),
        );
        const other = path.join(fixture.fixtureRoot, "other");
        yield* writeSkillFixture(other, "alpha", { name: "alpha", description: "Original alpha" });
        for (const name of ["alpha", "beta"]) {
          yield* writeSkillFixture(fixture.sourceRoot, name, { name, description: name });
        }
        yield* writeSkillFixture(fixture.sourceRoot, "dependent", {
          name: "dependent",
          description: "Requires beta",
          dependencies: ["beta"],
        });
        yield* Effect.gen(function* () {
          const registry = yield* Registry;
          const initial = yield* registry.registrationChoices({ source: fixture.sourceRoot });
          expect(initial.map(({ name, availability }) => [name, availability.state])).toEqual([
            ["alpha", "ready"],
            ["beta", "ready"],
            ["dependent", "blocked"],
          ]);
          expect(yield* registry.list).toEqual([]);
          yield* registry.register({ source: other, names: ["alpha"] });
          const before = yield* registry.list;
          const choices = yield* registry.registrationChoices({ source: fixture.sourceRoot });
          expect(choices.find((choice) => choice.name === "alpha")?.availability).toEqual({
            state: "blocked",
            reason:
              "Registered name alpha belongs to a different source. Choose an explicit managed Git rename or a distinct upstream name.",
          });
          expect(choices.find((choice) => choice.name === "beta")?.availability.state).toBe(
            "ready",
          );
          expect(yield* registry.list).toEqual(before);
          const failure = yield* Effect.flip(
            registry.register({ source: fixture.sourceRoot, names: ["alpha"] }),
          );
          expect(failure.reason).toContain("belongs to a different source");
          expect(
            (yield* registry.registrationChoices({ source: other }))[0]?.availability.state,
          ).toBe("ready");
          const invalidRename = yield* registry.registrationChoices({
            source: other,
            renames: { alpha: "new-alpha" },
          });
          expect(invalidRename[0]?.availability).toEqual({
            state: "blocked",
            reason:
              "--rename is only supported for managed Git skills. Deliberately rename the live development source outside Dotai.",
          });
        }).pipe(
          Effect.provideContext(
            yield* Layer.build(
              makeCoreLayer().pipe(
                Layer.provide(
                  CoreConfig.layerForPaths({
                    currentWorkingDirectory: fixture.projectRoot,
                    homeDirectory: fixture.homeRoot,
                    platform: process.platform,
                  }),
                ),
                Layer.provide(nodeCoreLayer),
              ),
            ),
          ),
        );
      }),
    ),
  );
  it.effect("honors managed Git renames and existing source identities in previews", () =>
    Effect.scoped(
      Effect.gen(function* () {
        const fixture = yield* makeDotaiFixturePaths("registration-git-choices-");
        const fs = yield* FileSystem.FileSystem;
        yield* Effect.addFinalizer(() =>
          fs
            .remove(fixture.fixtureRoot, { recursive: true })
            .pipe(Effect.catchTag("PlatformError", (error) => Effect.die(error))),
        );
        yield* writeSkillFixture(fixture.sourceRoot, "alpha", {
          name: "alpha",
          description: "Local alpha",
        });
        const source = yield* createBareGitSkillSource({
          fixtureRoot: fixture.fixtureRoot,
          repositoryName: "git-source",
          writeSkills: (root) =>
            writeSkillFixture(root, "alpha", { name: "alpha", description: "Git alpha" }),
        });
        yield* Effect.gen(function* () {
          const registry = yield* Registry;
          yield* registry.register({ source: fixture.sourceRoot, names: ["alpha"] });
          expect((yield* registry.registrationChoices({ source }))[0]?.availability.state).toBe(
            "blocked",
          );
          const renames = { alpha: "git-alpha" };
          expect(
            (yield* registry.registrationChoices({ source, renames }))[0]?.availability.state,
          ).toBe("ready");
          yield* registry.register({ source, names: ["alpha"], renames });
          expect((yield* registry.registrationChoices({ source }))[0]?.availability.state).toBe(
            "ready",
          );
          expect(yield* registry.register({ source, names: ["alpha"] })).toEqual([
            { name: "git-alpha", status: "unchanged" },
          ]);
        }).pipe(
          Effect.provideContext(
            yield* Layer.build(
              makeCoreLayer().pipe(
                Layer.provide(
                  CoreConfig.layerForPaths({
                    currentWorkingDirectory: fixture.projectRoot,
                    homeDirectory: fixture.homeRoot,
                    platform: process.platform,
                  }),
                ),
                Layer.provide(nodeCoreLayer),
              ),
            ),
          ),
        );
      }),
    ),
  );
});
