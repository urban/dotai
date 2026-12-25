import { Hex } from "effect/encoding";
import { Digest } from "effect/crypto";
import { Context, Effect, Exit, FileSystem, Layer, Option, Path, Schema, Equal } from "effect";
import { dual } from "effect/Function";

import { PathEvidence } from "../filesystem/PathEvidence.js";

type PlatformError = import("effect/PlatformError").PlatformError;

export const ToolboxDigestSchema = Schema.Struct({
  format: Schema.Literal("dotai-toolbox-v1"),
  sha256: Schema.String.check(Schema.isPattern(/^[0-9a-f]{64}$/)),
});
export type ToolboxDigest = typeof ToolboxDigestSchema.Type;

export type ToolboxEntry =
  | { readonly kind: "directory"; readonly path: string }
  | { readonly kind: "symlink"; readonly path: string; readonly target: string }
  | {
      readonly kind: "file";
      readonly path: string;
      readonly content: Uint8Array;
      readonly mode: number;
    };

export class ToolboxError extends Schema.TaggedError<
  ToolboxError,
  { readonly brand: unique symbol }
>()("ToolboxError", {
  path: Schema.String,
  reason: Schema.String,
}) {
  override get message(): string {
    return `${this.path}: ${this.reason}`;
  }
}

export const RelativeToolboxPathSchema = Schema.String.check(
  Schema.makeFilter((value) => !value.includes("\0"), { expected: "a path without NUL bytes" }),
  Schema.isPattern(/^(?!\/)(?!.*\\)(?!.*(?:^|\/)\.{1,2}(?:\/|$))[^/]+(?:\/[^/]+)*$/u),
);
const faithfulUtf8 = (text: string): boolean =>
  new TextDecoder().decode(new TextEncoder().encode(text)) === text;

const invalid = (path: string, reason: string) => Effect.fail(ToolboxError.make({ path, reason }));

const compareUtf8 = (left: string, right: string): number => {
  const a = new TextEncoder().encode(left);
  const b = new TextEncoder().encode(right);
  for (let index = 0; index < Math.min(a.length, b.length); index++) {
    const x = a[index];
    const y = b[index];
    if (x !== undefined && y !== undefined && x !== y) {
      return x - y;
    }
  }
  return a.length - b.length;
};

const concatenate = (chunks: ReadonlyArray<Uint8Array>): Uint8Array => {
  const result = new Uint8Array(chunks.reduce((length, chunk) => length + chunk.byteLength, 0));
  let offset = 0;
  for (const chunk of chunks) {
    result.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return result;
};

const encodeHeader = (header: ReadonlyArray<string | number>) =>
  Schema.encodeEffect(
    Schema.fromJsonString(Schema.Union([Schema.String, Schema.Finite]).pipe(Schema.Array)),
  )(header).pipe(
    Effect.mapError((error) => ToolboxError.make({ path: "<inventory>", reason: error.message })),
  );

export const digestToolbox = Effect.fnUntraced(function* (entries: ReadonlyArray<ToolboxEntry>) {
  const encoder = new TextEncoder();
  const chunks: Array<Uint8Array> = [encoder.encode("dotai-toolbox-v1\n")];
  const paths = new Set<string>();
  for (const entry of entries.toSorted((a, b) => compareUtf8(a.path, b.path))) {
    yield* Schema.decodeEffect(RelativeToolboxPathSchema)(entry.path).pipe(
      Effect.mapError(() =>
        ToolboxError.make({ path: entry.path, reason: "Expected a safe POSIX relative path." }),
      ),
    );
    if (!faithfulUtf8(entry.path) || paths.has(entry.path)) {
      return yield* invalid(
        entry.path,
        "Duplicate path or path not faithfully representable as UTF-8.",
      );
    }
    paths.add(entry.path);
    if (entry.kind === "file") {
      if (!Number.isSafeInteger(entry.content.byteLength)) {
        return yield* invalid(entry.path, "Invalid file length.");
      }
      chunks.push(
        encoder.encode(
          `${yield* encodeHeader([entry.path, "file", (entry.mode & 0o111) === 0 ? 0 : 1, entry.content.byteLength])}\n`,
        ),
        entry.content,
        encoder.encode("\n"),
      );
    } else if (entry.kind === "symlink") {
      if (!faithfulUtf8(entry.target)) {
        return yield* invalid(entry.path, "Link target is not valid UTF-8.");
      }
      chunks.push(
        encoder.encode(`${yield* encodeHeader([entry.path, "symlink", entry.target])}\n`),
      );
    } else {
      chunks.push(encoder.encode(`${yield* encodeHeader([entry.path, "directory"])}\n`));
    }
  }
  const digest = yield* Digest.Digest;
  return ToolboxDigestSchema.make({
    format: "dotai-toolbox-v1",
    sha256: Hex.encode(yield* digest.digest(Digest.sha256, concatenate(chunks))),
  });
});

export const sameDigest: {
  (right: ToolboxDigest): (left: ToolboxDigest) => boolean;
  (left: ToolboxDigest, right: ToolboxDigest): boolean;
} = dual(2, (left: ToolboxDigest, right: ToolboxDigest): boolean => Equal.equals(left, right));

export class Toolbox extends Context.Service<
  Toolbox,
  {
    readonly read: (
      root: string,
    ) => Effect.Effect<ReadonlyArray<ToolboxEntry>, ToolboxError | PlatformError>;
    readonly digest: (root: string) => Effect.Effect<ToolboxDigest, ToolboxError | PlatformError>;
    readonly capture: (
      root: string,
      stagingParent: string,
    ) => Effect.Effect<
      { readonly path: string; readonly digest: ToolboxDigest },
      ToolboxError | PlatformError
    >;
  }
>()("@urban/dotai-core/internal/toolbox/Toolbox") {
  static readonly layer = Layer.effect(
    Toolbox,
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const digestService = yield* Digest.Digest;
      const evidence = yield* PathEvidence;
      const pathIdentity = (location: string) =>
        evidence
          .inspect(location)
          .pipe(
            Effect.mapError((error) =>
              ToolboxError.make({ path: location, reason: String(error) }),
            ),
          );
      const fingerprint = (entries: ReadonlyArray<ToolboxEntry>) =>
        digestToolbox(entries).pipe(Effect.provideService(Digest.Digest, digestService));
      const contained = (root: string, candidate: string): boolean =>
        candidate === root || candidate.startsWith(`${root}${path.sep}`);

      const read = Effect.fnUntraced(function* (
        root: string,
      ): Effect.fn.Return<ReadonlyArray<ToolboxEntry>, ToolboxError | PlatformError> {
        const canonical = yield* fs.realPath(root);
        const rootInfo = yield* pathIdentity(canonical);
        if (!rootInfo.isDirectory()) {
          return yield* invalid(root, "Expected a toolbox directory.");
        }
        const walk = Effect.fnUntraced(function* (
          directory: string,
          relative: string,
        ): Effect.fn.Return<ReadonlyArray<ToolboxEntry>, ToolboxError | PlatformError> {
          const names = yield* fs.readDirectory(directory);
          if (new Set(names).size !== names.length) {
            return yield* invalid(directory, "Ambiguous or invalid UTF-8 filenames.");
          }
          const entries: Array<ToolboxEntry> = [];
          for (const name of names) {
            const relativePath = relative.length === 0 ? name : `${relative}/${name}`;
            yield* Schema.decodeEffect(RelativeToolboxPathSchema)(relativePath).pipe(
              Effect.mapError(() =>
                ToolboxError.make({ path: directory, reason: "Unsafe toolbox path." }),
              ),
            );
            const absolute = path.join(directory, name);
            const info = yield* pathIdentity(absolute);
            if (info.isSymbolicLink()) {
              const target = yield* evidence
                .linkText(absolute)
                .pipe(
                  Effect.mapError((error) =>
                    ToolboxError.make({ path: absolute, reason: String(error) }),
                  ),
                );
              if (!faithfulUtf8(target) || target.includes("\0") || path.isAbsolute(target)) {
                return yield* invalid(
                  absolute,
                  "Only valid internal relative resource links are supported.",
                );
              }
              const resolved = yield* fs.realPath(absolute).pipe(
                Effect.mapError(() =>
                  ToolboxError.make({
                    path: absolute,
                    reason: "Broken or looping resource link.",
                  }),
                ),
              );
              if (!contained(canonical, resolved)) {
                return yield* invalid(absolute, "Resource link escapes its toolbox.");
              }
              entries.push({ kind: "symlink", path: relativePath, target });
            } else if (info.isDirectory()) {
              if ((yield* fs.realPath(absolute)) !== path.join(canonical, relativePath)) {
                return yield* invalid(absolute, "Toolbox directory identity changed.");
              }
              entries.push(
                { kind: "directory", path: relativePath },
                ...(yield* walk(absolute, relativePath)),
              );
            } else if (info.isFile()) {
              if (info.size > BigInt(Number.MAX_SAFE_INTEGER)) {
                return yield* invalid(absolute, "File length is outside the supported range.");
              }
              if ((yield* fs.realPath(absolute)) !== path.join(canonical, relativePath)) {
                return yield* invalid(absolute, "Toolbox file identity changed.");
              }
              const content = yield* fs.readFile(absolute);
              if (BigInt(content.byteLength) !== info.size) {
                return yield* invalid(
                  absolute,
                  "File changed while reading; retry after source edits finish.",
                );
              }
              entries.push({
                kind: "file",
                path: relativePath,
                content,
                mode: Number(info.mode & 0o777n),
              });
            } else {
              return yield* invalid(absolute, "Unsupported special file in toolbox.");
            }
          }
          return entries.toSorted((a, b) => compareUtf8(a.path, b.path));
        });
        const entries = yield* walk(canonical, "");
        const after = yield* pathIdentity(canonical);
        if (
          rootInfo.dev !== after.dev ||
          rootInfo.ino !== after.ino ||
          (yield* fs.realPath(root)) !== canonical
        ) {
          return yield* invalid(root, "Toolbox root identity changed.");
        }
        return entries;
      });

      const digest = Effect.fnUntraced(function* (root: string) {
        return yield* fingerprint(yield* read(root));
      });
      const capture = Effect.fnUntraced(function* (root: string, stagingParent: string) {
        for (let attempt = 0; attempt < 3; attempt++) {
          const canonical = yield* fs.realPath(root);
          const reference = yield* pathIdentity(root);
          const identity = yield* pathIdentity(canonical);
          const before = yield* read(root);
          const beforeDigest = yield* fingerprint(before);
          const captured = yield* Effect.acquireUseRelease(
            fs.makeTempDirectory({ directory: stagingParent, prefix: ".dotai-capture-" }),
            Effect.fnUntraced(function* (staged: string) {
              for (const entry of before) {
                const destination = path.join(staged, entry.path);
                if (entry.kind === "directory") {
                  yield* fs.makeDirectory(destination, { recursive: true });
                } else {
                  yield* fs.makeDirectory(path.dirname(destination), { recursive: true });
                  if (entry.kind === "symlink") {
                    yield* fs.symlink(entry.target, destination);
                  } else {
                    yield* fs.writeFile(destination, entry.content);
                    yield* fs.chmod(destination, entry.mode);
                  }
                }
              }
              const stagedDigest = yield* digest(staged);
              const afterDigest = yield* digest(root);
              const afterReference = yield* pathIdentity(root);
              const afterIdentity = yield* pathIdentity(canonical);
              if (
                (yield* fs.realPath(root)) === canonical &&
                reference.dev === afterReference.dev &&
                reference.ino === afterReference.ino &&
                identity.dev === afterIdentity.dev &&
                identity.ino === afterIdentity.ino &&
                sameDigest(beforeDigest, stagedDigest) &&
                sameDigest(beforeDigest, afterDigest)
              ) {
                return Option.some({ path: staged, digest: stagedDigest });
              }
              return Option.none();
            }),
            (staged, exit) =>
              Exit.isSuccess(exit) && Option.isSome(exit.value)
                ? Effect.void
                : fs.remove(staged, { recursive: true }),
          );
          if (Option.isSome(captured)) {
            return captured.value;
          }
        }
        return yield* invalid(
          root,
          "Source changed during three capture attempts. Finish source edits and retry; no target content was published.",
        );
      });
      return Toolbox.of({ read, digest, capture });
    }),
  );
}
