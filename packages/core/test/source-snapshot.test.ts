import { expect, layer } from "@effect/vitest";
import { Effect, FileSystem, Layer, Path } from "effect";
import { SourceWorkspace } from "../src/internal/source/SourceWorkspace";
import { skillOriginFromStage } from "../src/internal/source/SkillSnapshot";
import {
  bunCoreLayer,
  createBareGitSkillSource,
  makeDotaiFixturePaths,
  makeDotaiTestLayer,
  writeSkillFixture,
} from "./dotai-test-kit";
layer(bunCoreLayer)("portable skill provenance", (platformIt) => {
  platformIt.effect("preserves selected Git namespace and rejects an escaping skill root", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const fixture = yield* makeDotaiFixturePaths("source-snapshot-");
      const url = yield* createBareGitSkillSource({
        fixtureRoot: fixture.fixtureRoot,
        repositoryName: "library",
        writeSkills: (root) =>
          writeSkillFixture(path.join(root, "namespace", "skills"), "alpha", {
            name: "alpha",
            description: "Alpha",
          }),
      });
      yield* Effect.scoped(
        makeDotaiTestLayer(fixture).pipe(
          Layer.build,
          Effect.flatMap((context) =>
            Effect.provideContext(
              Effect.scoped(
                Effect.gen(function* () {
                  const staged = yield* (yield* SourceWorkspace).stageNormalized({
                    _tag: "GitSource",
                    URL: url,
                    subpath: "namespace",
                  });
                  const origin = yield* skillOriginFromStage(
                    staged,
                    path.join(staged.selectionPath, "skills", "alpha"),
                    "alpha",
                  );
                  expect(origin.kind).toBe("git");
                  if (origin.kind === "git") {
                    expect(origin.namespacePath).toBe("namespace");
                    expect(origin.skillPath).toBe("skills/alpha");
                    expect(origin.requestedRef.kind).toBe("default");
                  }
                  const outside = yield* skillOriginFromStage(
                    staged,
                    yield* fs.realPath(fixture.projectRoot),
                    "alpha",
                  ).pipe(Effect.flip);
                  expect(outside._tag).toBe("SchemaError");
                }),
              ),
              context,
            ),
          ),
        ),
      );
    }),
  );
});
