import { Context, Crypto, Effect, FileSystem, Layer, Path, Schema } from "effect";
import * as ChildProcess from "effect/unstable/process/ChildProcess";
import * as ChildProcessSpawner from "effect/unstable/process/ChildProcessSpawner";

type PlatformError = import("effect/PlatformError").PlatformError;
export class SafeWriteError extends Schema.TaggedError<SafeWriteError>()("SafeWriteError", {
  destination: Schema.String,
  retained: Schema.String,
  reason: Schema.String,
}) {
  override get message(): string {
    return `${this.destination}: ${this.reason}. Inspect retained temporary material, if present: ${this.retained}. Preserve edits and reconcile only the affected paths before retrying.`;
  }
}

export class SafeWrites extends Context.Service<
  SafeWrites,
  {
    readonly replaceFile: (
      destination: string,
      content: string,
    ) => Effect.Effect<void, PlatformError | SafeWriteError>;
    readonly publishLink: (
      destination: string,
      target: string,
    ) => Effect.Effect<void, PlatformError | SafeWriteError>;
    readonly retain: (destination: string) => Effect.Effect<string, PlatformError | SafeWriteError>;
    readonly removeEmptyDirectory: (
      directory: string,
    ) => Effect.Effect<void, PlatformError | SafeWriteError>;
  }
>()("@urban/dotai/filesystem/SafeWrites") {
  static readonly layer = Layer.effect(
    SafeWrites,
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const crypto = yield* Crypto.Crypto;
      const processes = yield* ChildProcessSpawner.ChildProcessSpawner;
      const replaceFile = Effect.fnUntraced(function* (destination: string, content: string) {
        const temporary = path.join(
          path.dirname(destination),
          `.dotai-write-${yield* crypto.randomUUIDv4}`,
        );
        yield* fs.writeFileString(temporary, content, { flag: "wx", mode: 0o600 }).pipe(
          Effect.andThen(fs.rename(temporary, destination)),
          Effect.mapError((error) =>
            SafeWriteError.make({ destination, retained: temporary, reason: String(error) }),
          ),
        );
      });
      const publishLink = Effect.fnUntraced(function* (destination: string, target: string) {
        const temporary = path.join(
          path.dirname(destination),
          `.dotai-link-${yield* crypto.randomUUIDv4}`,
        );
        yield* fs.symlink(target, temporary).pipe(
          Effect.andThen(fs.rename(temporary, destination)),
          Effect.mapError((error) =>
            SafeWriteError.make({ destination, retained: temporary, reason: String(error) }),
          ),
        );
      });
      const retain = Effect.fnUntraced(function* (destination: string) {
        const retained = path.join(
          path.dirname(destination),
          `.dotai-retained-${yield* crypto.randomUUIDv4}`,
        );
        yield* fs
          .rename(destination, retained)
          .pipe(
            Effect.mapError((error) =>
              SafeWriteError.make({ destination, retained, reason: String(error) }),
            ),
          );
        return retained;
      });
      const removeEmptyDirectory = Effect.fnUntraced(function* (directory: string) {
        const code = yield* processes.exitCode(
          ChildProcess.make("rmdir", ["--", directory], { stderr: "pipe" }),
        );
        if (code !== 0)
          return yield* SafeWriteError.make({
            destination: directory,
            retained: directory,
            reason:
              "Cannot safely remove the empty owned directory; unexpected contents or replacement may require inspection",
          });
      });
      return SafeWrites.of({ replaceFile, publishLink, retain, removeEmptyDirectory });
    }),
  );
}
