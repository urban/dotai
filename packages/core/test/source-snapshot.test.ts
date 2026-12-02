import { expect, layer } from "@effect/vitest";
import { Effect, FileSystem, Layer, Path, Schema } from "effect";
import { expectTypeOf } from "vitest";
import { SourceWorkspace } from "../src/internal/source/SourceWorkspace";
import { ProvenanceSchema, skillProvenanceFromStage } from "../src/internal/source/SkillSnapshot";
type SkillProvenance = import("../src/internal/source/SkillSnapshot").SkillProvenance;
type GitProvenance = Extract<SkillProvenance, { readonly kind: "git" }>;
import {
  bunCoreLayer,
  createBareGitSkillSource,
  makeDotaiFixturePaths,
  makeDotaiTestLayer,
  writeSkillFixture,
} from "./dotai-test-kit";
layer(bunCoreLayer)("portable skill provenance", (platformIt) => {
  platformIt.effect("requires a verified commit for Git provenance", () =>
    Effect.gen(function* () {
      expectTypeOf<GitProvenance>().toExtend<{ readonly commit: string }>();
      expectTypeOf<Omit<GitProvenance, "commit">>().not.toExtend<SkillProvenance>();
      const origin = {
        kind: "git",
        url: "https://example.com/library.git",
        requestedRef: { kind: "default" },
        namespacePath: ".",
        skillPath: "alpha",
        skillName: "alpha",
      };
      const decode = Schema.decodeUnknownEffect(ProvenanceSchema);
      expect((yield* decode(origin).pipe(Effect.flip))._tag).toBe("SchemaError");
      expect((yield* decode({ ...origin, commit: "main" }).pipe(Effect.flip))._tag).toBe(
        "SchemaError",
      );
    }),
  );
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
                  const origin = yield* skillProvenanceFromStage(
                    staged,
                    path.join(staged.selectionPath, "skills", "alpha"),
                    "alpha",
                  );
                  expect(origin.kind).toBe("git");
                  if (origin.kind === "git") {
                    expect(origin.commit).toMatch(/^[0-9a-f]{40}$/u);
                    expect(origin.namespacePath).toBe("namespace");
                    expect(origin.skillPath).toBe("skills/alpha");
                    expect(origin.requestedRef.kind).toBe("default");
                  }
                  const outside = yield* skillProvenanceFromStage(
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
