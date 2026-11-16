import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
type PlatformError = import("effect/PlatformError").PlatformError;
import { Context, Effect, Layer, Schema } from "effect";

type DotaiLockfile = import("./Lockfile").DotaiLockfile;
import { LockfileParseError, LockfileWriteError } from "./Lockfile";
import { makeSchemaJsonCodec, replaceFile } from "../persistence/SchemaJsonFile";
import { NormalizedSourceSchema } from "../source/Source";

const LockEntrySchema = Schema.Struct({
  implicit: Schema.optionalKey(Schema.Literal(true)),
  requiredBy: Schema.Array(Schema.String),
  source: NormalizedSourceSchema,
});

const DotaiLockfileSchema = Schema.Struct({
  skills: Schema.Record(Schema.String, LockEntrySchema),
  version: Schema.Literal(1),
});

const lockfileJson = makeSchemaJsonCodec({ schema: DotaiLockfileSchema });

const emptyLockfile = (): DotaiLockfile => ({
  skills: {},
  version: 1,
});

const formatPlatformError = (error: PlatformError): string => error.reason.message;

const formatSchemaError = (error: Schema.SchemaError): string => error.message;

export class LockfileStore extends Context.Service<
  LockfileStore,
  {
    readonly read: (
      lockfilePath: string,
    ) => Effect.Effect<DotaiLockfile, PlatformError | LockfileParseError>;
    readonly write: (
      lockfilePath: string,
      lockfile: DotaiLockfile,
    ) => Effect.Effect<void, PlatformError | LockfileWriteError>;
  }
>()("@urban/dotai-core/internal/skills/LockfileStore") {
  static readonly layer = Layer.effect(
    LockfileStore,
    Effect.gen(function* () {
      const fileSystem = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;

      const read = Effect.fnUntraced(function* (
        lockfilePath: string,
      ): Effect.fn.Return<DotaiLockfile, PlatformError | LockfileParseError> {
        const exists = yield* fileSystem.exists(lockfilePath);

        if (!exists) {
          return emptyLockfile();
        }

        const content = yield* fileSystem.readFileString(lockfilePath);

        return yield* lockfileJson.decode(content).pipe(
          Effect.mapError((error) =>
            LockfileParseError.make({
              lockfilePath,
              reason: formatSchemaError(error),
            }),
          ),
        );
      });

      const write = Effect.fnUntraced(function* (
        lockfilePath: string,
        lockfile: DotaiLockfile,
      ): Effect.fn.Return<void, PlatformError | LockfileWriteError> {
        const directoryPath = path.dirname(lockfilePath);
        yield* fileSystem.makeDirectory(directoryPath, {
          recursive: true,
        });

        const json = yield* lockfileJson.encode(lockfile).pipe(
          Effect.mapError((error) =>
            LockfileWriteError.make({
              lockfilePath,
              reason: formatSchemaError(error),
            }),
          ),
        );

        return yield* replaceFile({
          contents: json,
          filePath: lockfilePath,
          fileSystem,
        }).pipe(
          Effect.catchTag("PlatformError", (error) =>
            Effect.fail(
              LockfileWriteError.make({
                lockfilePath,
                reason: formatPlatformError(error),
              }),
            ),
          ),
        );
      });

      return LockfileStore.of({
        read,
        write,
      });
    }),
  );
}
