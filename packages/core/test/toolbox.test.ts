import { describe, expect, layer } from "@effect/vitest";
import { Deferred, Effect, Fiber, FileSystem, Layer, ManagedRuntime, Path } from "effect";
import { digestToolbox, sameDigest, Toolbox } from "../src/internal/toolbox/Toolbox.js";
import { CoreConfig } from "../src/CoreConfig.js";
import { PathEvidence } from "../src/internal/filesystem/PathEvidence.js";
import { nodeCoreLayer } from "./dotai-test-kit.js";

const toolboxDependencies = PathEvidence.layer.pipe(
  Layer.provide(
    CoreConfig.layerForPaths({
      currentWorkingDirectory: "/",
      homeDirectory: "/",
      platform: process.platform,
    }),
  ),
  Layer.provideMerge(nodeCoreLayer),
);
const toolboxLayer = Toolbox.layer.pipe(Layer.provideMerge(toolboxDependencies));

describe("complete toolbox fingerprints and capture", () => {
  layer(toolboxLayer)("toolbox", (it) => {
    it.effect(
      "matches the specified raw-byte framing and includes hidden directories and literal links",
      () =>
        Effect.gen(function* () {
          const digest = yield* digestToolbox([
            { kind: "symlink", path: "z", target: "a" },
            { kind: "file", path: "a", mode: 0o644, content: new Uint8Array([0, 10, 255, 65]) },
            { kind: "directory", path: ".hidden" },
          ]);
          expect(digest).toEqual({
            format: "dotai-toolbox-v1",
            sha256: "c7b0f3670843f2ec26f457769e499ef673b41ee2866e99d125e1671b4301abdb",
          });
          const executable = yield* digestToolbox([
            { kind: "symlink", path: "z", target: "a" },
            { kind: "file", path: "a", mode: 0o755, content: new Uint8Array([0, 10, 255, 65]) },
            { kind: "directory", path: ".hidden" },
          ]);
          expect(sameDigest(digest, executable)).toBe(false);
          expect(
            (yield* Effect.flip(digestToolbox([{ kind: "directory", path: "../escape" }])))._tag,
          ).toBe("ToolboxError");
          expect(
            (yield* Effect.flip(
              digestToolbox([
                { kind: "directory", path: "same" },
                { kind: "directory", path: "same" },
              ]),
            ))._tag,
          ).toBe("ToolboxError");
        }),
    );

    it.effect(
      "captures complete toolboxes with internal relative links and rejects escapes, broken links and loops",
      () =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          const toolbox = yield* Toolbox;
          const directory = yield* fs.makeTempDirectory({ prefix: "dotai-toolbox-" });
          const root = path.join(directory, "alpha");
          yield* fs.makeDirectory(path.join(root, ".empty"), { recursive: true });
          yield* fs.writeFile(path.join(root, "data.bin"), new Uint8Array([0, 255, 13, 10]));
          yield* fs.chmod(path.join(root, "data.bin"), 0o755);
          yield* fs.symlink("data.bin", path.join(root, "resource"));
          const captured = yield* toolbox.capture(root, directory);
          expect(sameDigest(yield* toolbox.digest(root), captured.digest)).toBe(true);
          expect(yield* fs.readLink(path.join(captured.path, "resource"))).toBe("data.bin");
          expect(yield* fs.exists(path.join(captured.path, ".empty"))).toBe(true);
          yield* fs.writeFileString(path.join(directory, "outside"), "private");
          yield* fs.symlink("../outside", path.join(root, "escape"));
          expect((yield* Effect.flip(toolbox.capture(root, directory)))._tag).toBe("ToolboxError");
          yield* fs.remove(path.join(root, "escape"));
          yield* fs.symlink("missing", path.join(root, "broken"));
          expect((yield* Effect.flip(toolbox.read(root)))._tag).toBe("ToolboxError");
          yield* fs.remove(path.join(root, "broken"));
          yield* fs.symlink("loop", path.join(root, "loop"));
          expect((yield* Effect.flip(toolbox.read(root)))._tag).toBe("ToolboxError");
          yield* fs.remove(directory, { recursive: true });
        }),
    );

    it.effect("removes a partial capture when a filesystem write fails", () =>
      Effect.scoped(
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          const directory = yield* fs.makeTempDirectoryScoped({ prefix: "dotai-capture-failure-" });
          const root = path.join(directory, "source");
          yield* fs.makeDirectory(root);
          yield* fs.writeFileString(path.join(root, "resource"), "original");
          const failing = FileSystem.FileSystem.of({
            ...fs,
            writeFile: (location, data, options) =>
              fs.writeFile(path.join(location, "missing", "resource"), data, options),
          });
          const runtime = yield* Effect.acquireRelease(
            Effect.sync(() =>
              ManagedRuntime.make(
                Toolbox.layer.pipe(
                  Layer.provide(Layer.succeed(FileSystem.FileSystem, failing)),
                  Layer.provide(toolboxDependencies),
                ),
              ),
            ),
            (runtime) => runtime.disposeEffect,
          );
          const failure = yield* Fiber.join(
            runtime.runFork(
              Effect.gen(function* () {
                const toolbox = yield* Toolbox;
                return yield* Effect.flip(toolbox.capture(root, directory));
              }),
            ),
          );
          expect(failure._tag).toBe("PlatformError");
          expect(yield* fs.readDirectory(directory)).toEqual(["source"]);
          expect(yield* fs.readFileString(path.join(root, "resource"))).toBe("original");
        }),
      ),
    );

    it.effect("removes a partial capture when interrupted during a write", () =>
      Effect.scoped(
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const path = yield* Path.Path;
          const directory = yield* fs.makeTempDirectoryScoped({
            prefix: "dotai-capture-interrupt-",
          });
          const root = path.join(directory, "source");
          yield* fs.makeDirectory(root);
          yield* fs.writeFileString(path.join(root, "resource"), "original");
          const writing = yield* Deferred.make<void>();
          const blocked = FileSystem.FileSystem.of({
            ...fs,
            writeFile: () =>
              Deferred.succeed(writing, undefined).pipe(Effect.andThen(Effect.never)),
          });
          const runtime = yield* Effect.acquireRelease(
            Effect.sync(() =>
              ManagedRuntime.make(
                Toolbox.layer.pipe(
                  Layer.provide(Layer.succeed(FileSystem.FileSystem, blocked)),
                  Layer.provide(toolboxDependencies),
                ),
              ),
            ),
            (runtime) => runtime.disposeEffect,
          );
          const fiber = runtime.runFork(
            Effect.gen(function* () {
              const toolbox = yield* Toolbox;
              return yield* toolbox.capture(root, directory);
            }),
          );
          yield* Deferred.await(writing);
          yield* Fiber.interrupt(fiber);
          expect(yield* fs.readDirectory(directory)).toEqual(["source"]);
          expect(yield* fs.readFileString(path.join(root, "resource"))).toBe("original");
        }),
      ),
    );

    it.effect("bounds stable capture at three observed source changes", () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const directory = yield* fs.makeTempDirectory({ prefix: "dotai-toolbox-race-" });
        const root = path.join(directory, "alpha");
        yield* fs.makeDirectory(root);
        const filename = path.join(root, "resource");
        yield* fs.writeFileString(filename, "initial");
        const canonical = yield* fs.realPath(filename);
        let reads = 0;
        const changing = FileSystem.FileSystem.of({
          ...fs,
          readFile: (location) =>
            fs
              .readFile(location)
              .pipe(
                Effect.tap(() =>
                  location === canonical
                    ? fs.writeFileString(filename, `change ${++reads}`)
                    : Effect.void,
                ),
              ),
        });
        const layer = Toolbox.layer.pipe(
          Layer.provide(
            PathEvidence.layer.pipe(
              Layer.provide(
                CoreConfig.layerForPaths({
                  currentWorkingDirectory: "/",
                  homeDirectory: "/",
                  platform: process.platform,
                }),
              ),
            ),
          ),
          Layer.provideMerge(
            Layer.mergeAll(nodeCoreLayer, Layer.succeed(FileSystem.FileSystem, changing)),
          ),
        );
        const runtime = ManagedRuntime.make(layer);
        const failure = yield* Effect.promise(() =>
          runtime.runPromise(
            Effect.gen(function* () {
              const toolbox = yield* Toolbox;
              return yield* Effect.flip(toolbox.capture(root, directory));
            }),
          ),
        ).pipe(Effect.ensuring(Effect.promise(() => runtime.dispose())));
        expect(failure._tag).toBe("ToolboxError");
        expect(reads).toBe(6);
        expect(
          (yield* fs.readDirectory(directory)).filter((name) => name.startsWith(".dotai-capture-")),
        ).toEqual([]);
        yield* fs.remove(directory, { recursive: true });
      }),
    );
  });
});
