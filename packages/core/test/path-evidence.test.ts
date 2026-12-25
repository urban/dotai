import { expect, layer } from "@effect/vitest";
import { Effect, FileSystem, Layer, Option } from "effect";
import { CoreConfig } from "../src/CoreConfig.js";
import { PathEvidence } from "../src/internal/filesystem/PathEvidence.js";
import { nodeCoreLayer } from "./dotai-test-kit.js";

type Metadata = Pick<FileSystem.File.Info, "dev" | "ino">;

const inspectWithMetadata = (metadata: Metadata) =>
  Effect.scoped(
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const directory = yield* fs.makeTempDirectoryScoped({ prefix: "path-evidence-" });
      const filename = `${directory}/resource`;
      yield* fs.writeFileString(filename, "contents");
      const filesystem = FileSystem.FileSystem.of({
        ...fs,
        lstat: (location) =>
          fs.lstat(location).pipe(Effect.map((info) => ({ ...info, ...metadata }))),
      });
      const services = yield* Layer.build(
        PathEvidence.layer.pipe(
          Layer.provide(
            CoreConfig.layerForPaths({
              currentWorkingDirectory: directory,
              homeDirectory: directory,
              platform: process.platform,
            }),
          ),
          Layer.provideMerge(
            Layer.mergeAll(nodeCoreLayer, Layer.succeed(FileSystem.FileSystem, filesystem)),
          ),
        ),
      );
      return yield* PathEvidence.use((evidence) => evidence.inspect(filename)).pipe(
        Effect.provideContext(services),
      );
    }),
  );

layer(nodeCoreLayer)("filesystem ownership identity", (it) => {
  it.effect("preserves exact device and inode values beyond the safe integer range", () =>
    Effect.gen(function* () {
      const identity = yield* inspectWithMetadata({
        dev: 9_007_199_254_740_993n,
        ino: Option.some(18_446_744_073_709_551_615n),
      });
      expect(identity.dev).toBe("9007199254740993");
      expect(identity.ino).toBe("18446744073709551615");
    }),
  );
  it.effect("refuses ownership evidence when the filesystem omits an inode", () =>
    Effect.gen(function* () {
      const failure = yield* inspectWithMetadata({ dev: 1n, ino: Option.none() }).pipe(Effect.flip);
      expect(failure._tag).toBe("PathEvidenceError");
      expect(failure.message).toContain("Incomplete filesystem identity");
    }),
  );
});
