import { describe, expect, layer } from "@effect/vitest";
import { Effect, FileSystem, Layer, ManagedRuntime, Path } from "effect";

import { runDotaiCli } from "../src/commands/root.js";
import {
  nodeCoreLayer,
  nodeCommandLayer,
  makeDotaiCommandTestLayer,
  makeDotaiFixturePaths,
  writeSkillFixture,
} from "./dotai-test-kit.js";

describe("registry maintenance", () => {
  layer(nodeCoreLayer)("Node platform", (platformIt) => {
    platformIt.effect("runs list/update/unregister CLI and rejects invalid discard selection", () =>
      Effect.gen(function* () {
        const paths = yield* makeDotaiFixturePaths("registry-maintenance-cli-");
        const fs = yield* FileSystem.FileSystem;
        yield* writeSkillFixture(paths.sourceRoot, "alpha", {
          name: "alpha",
          description: "alpha",
        });
        const runtime = ManagedRuntime.make(
          makeDotaiCommandTestLayer(paths).pipe(Layer.provideMerge(nodeCommandLayer)),
        );
        yield* Effect.promise(() =>
          runtime.runPromise(
            Effect.gen(function* () {
              yield* runDotaiCli(["registry", "register", paths.sourceRoot, "alpha"]);
              yield* runDotaiCli(["registry", "list"]);
              yield* runDotaiCli(["registry", "update", "alpha", "--non-interactive"]);
              expect(
                (yield* Effect.flip(
                  runDotaiCli(["registry", "update", "--all", "--discard-local-changes"]),
                )).exitCode,
              ).toBe(2);
              yield* runDotaiCli(["registry", "unregister", "alpha", "--non-interactive"]);
              yield* runDotaiCli(["registry", "unregister", "alpha", "--non-interactive"]);
            }),
          ),
        ).pipe(Effect.ensuring(Effect.promise(() => runtime.dispose())));
        yield* fs.remove(paths.fixtureRoot, { recursive: true });
      }),
    );

    platformIt.effect(
      "relocates one explicit local name and rejects unsupported path selections",
      () =>
        Effect.gen(function* () {
          const paths = yield* makeDotaiFixturePaths("registry-relocation-cli-");
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          yield* writeSkillFixture(paths.sourceRoot, "alpha", {
            name: "alpha",
            description: "alpha",
            extraFiles: { resource: "one" },
          });
          const destination = path.join(paths.fixtureRoot, "moved/alpha");
          const runtime = ManagedRuntime.make(
            makeDotaiCommandTestLayer(paths).pipe(Layer.provideMerge(nodeCommandLayer)),
          );
          yield* Effect.promise(() =>
            runtime.runPromise(
              Effect.gen(function* () {
                yield* runDotaiCli(["registry", "register", paths.sourceRoot, "alpha"]);
                yield* runDotaiCli(["skills", "add", "alpha"]);
                yield* fs.makeDirectory(path.dirname(destination));
                yield* fs.rename(path.join(paths.sourceRoot, "alpha"), destination);
                for (const selection of [
                  [],
                  ["--all"],
                  ["alpha", "--all"],
                  ["alpha", "beta"],
                  ["alpha", "alpha"],
                  ["alpha", "--discard-local-changes"],
                ]) {
                  expect(
                    (yield* Effect.flip(
                      runDotaiCli(["registry", "update", ...selection, "--path", destination]),
                    )).exitCode,
                  ).toBe(2);
                }
                yield* runDotaiCli([
                  "registry",
                  "update",
                  "alpha",
                  "--path",
                  destination,
                  "--non-interactive",
                ]);
                expect(
                  yield* fs.readFileString(path.join(paths.localSkillsRoot, "alpha/resource")),
                ).toBe("one");
                yield* runDotaiCli(["registry", "list"]);
              }),
            ),
          ).pipe(Effect.ensuring(Effect.promise(() => runtime.dispose())));
          yield* fs.remove(paths.fixtureRoot, { recursive: true });
        }),
    );
  });
});
