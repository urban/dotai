import { expect, layer } from "@effect/vitest";
import { Effect, FileSystem, Layer, Path, Schema } from "effect";
import { expectTypeOf } from "vitest";
import { SourceWorkspace } from "../src/internal/source/SourceWorkspace.js";
import {
  ProvenanceSchema,
  SkillNameSchema,
  skillProvenanceFromStage,
} from "../src/internal/source/SkillSnapshot.js";
import {
  nodeCoreLayer,
  createBareGitSkillSource,
  makeDotaiFixturePaths,
  makeDotaiTestLayer,
  writeSkillFixture,
} from "./dotai-test-kit.js";

type StagedSource = import("../src/internal/source/Source.js").StagedSource;
type VerifiedCommit = import("../src/internal/source/Source.js").VerifiedCommit;
type CanonicalPath = import("../src/internal/source/SkillSnapshot.js").CanonicalPath;
type SkillName = typeof SkillNameSchema.Type;
type SkillProvenance = typeof ProvenanceSchema.Type;
type GitProvenance = Extract<SkillProvenance, { readonly kind: "git" }>;
type LocalProvenance = Extract<SkillProvenance, { readonly kind: "local" }>;
type CommitRef = Extract<GitProvenance["requestedRef"], { readonly kind: "commit" }>;

expectTypeOf<VerifiedCommit>().not.toExtend<SkillName | CanonicalPath>();
expectTypeOf<SkillName>().not.toExtend<VerifiedCommit | CanonicalPath>();
expectTypeOf<CanonicalPath>().not.toExtend<VerifiedCommit | SkillName>();
expectTypeOf<string>().not.toExtend<VerifiedCommit | SkillName | CanonicalPath>();
expectTypeOf<
  Extract<StagedSource, { readonly commit: string }>["commit"]
>().toEqualTypeOf<VerifiedCommit>();
expectTypeOf<GitProvenance["commit"]>().toEqualTypeOf<VerifiedCommit>();
expectTypeOf<CommitRef["value"]>().toEqualTypeOf<VerifiedCommit>();
expectTypeOf<Omit<GitProvenance, "commit">>().not.toExtend<SkillProvenance>();
expectTypeOf<SkillProvenance["skillName"]>().toEqualTypeOf<SkillName>();
expectTypeOf<LocalProvenance["path"]>().toEqualTypeOf<CanonicalPath>();

layer(nodeCoreLayer)("portable skill provenance", (platformIt) => {
  platformIt.effect("round-trips both full Git commit lengths and rejects unverified commits", () =>
    Effect.gen(function* () {
      const origin = {
        kind: "git",
        url: "https://example.com/library.git",
        requestedRef: { kind: "default" },
        namespacePath: ".",
        skillPath: "alpha",
        skillName: "alpha",
      };
      const decode = Schema.decodeUnknownEffect(ProvenanceSchema);
      for (const commit of ["a".repeat(40), "b".repeat(64)]) {
        const pinned = { ...origin, commit, requestedRef: { kind: "commit", value: commit } };
        expect(yield* Schema.encodeEffect(ProvenanceSchema)(yield* decode(pinned))).toEqual(pinned);
      }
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
                  const name = SkillNameSchema.make("alpha");
                  const origin = yield* skillProvenanceFromStage(
                    staged,
                    path.join(staged.selectionPath, "skills", "alpha"),
                    name,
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
                    name,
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
