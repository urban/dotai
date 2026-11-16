import { describe, expect, layer } from "@effect/vitest";
import { Effect, FileSystem, Layer, ManagedRuntime } from "effect";

import { runDotaiCli } from "../src/commands/root";
import {
  bunCoreLayer,
  bunCommandLayer,
  makeDotaiCommandTestLayer,
  makeDotaiFixturePaths,
  writeSkillFixture,
} from "./dotai-test-kit";

describe("registry maintenance", () => {
  layer(bunCoreLayer)("Bun platform", (platformIt) => {
    platformIt.effect("runs list/update/unregister CLI and rejects invalid discard selection", () =>
      Effect.gen(function* () {
        const paths = yield* makeDotaiFixturePaths("registry-maintenance-cli-");
        const fs = yield* FileSystem.FileSystem;
        yield* writeSkillFixture(paths.sourceRoot, "alpha", {
          name: "alpha",
          description: "alpha",
        });
        const runtime = ManagedRuntime.make(
          makeDotaiCommandTestLayer(paths).pipe(Layer.provideMerge(bunCommandLayer)),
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
  });
});
