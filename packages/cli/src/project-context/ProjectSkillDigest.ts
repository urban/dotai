import { Crypto, Effect, Encoding, Schema } from "effect";

export type ProjectSkillToolboxEntry =
  | {
      readonly _tag: "File";
      readonly content: Uint8Array;
      readonly executable: boolean;
      readonly path: string;
    }
  | { readonly _tag: "SymbolicLink"; readonly path: string };

export class ProjectSkillToolboxInvalidError extends Schema.TaggedError<ProjectSkillToolboxInvalidError>()(
  "ProjectSkillToolboxInvalidError",
  {
    path: Schema.String,
    reason: Schema.String,
  },
) {}

const formatVersion = new TextEncoder().encode("dotai-project-skill-v1\0");

const compareCodePoints = (left: string, right: string): number =>
  left < right ? -1 : left > right ? 1 : 0;

const pathSegments = (path: string): ReadonlyArray<string> => path.split("/");

const isSafePath = (path: string): boolean =>
  path.length > 0 &&
  !path.startsWith("/") &&
  !path.includes("\\") &&
  pathSegments(path).every((segment) => segment.length > 0 && segment !== "." && segment !== "..");

const isHiddenPath = (path: string): boolean =>
  pathSegments(path).some((segment) => segment.startsWith("."));

const invalidEntry = (
  path: string,
  reason: string,
): Effect.Effect<never, ProjectSkillToolboxInvalidError> =>
  Effect.fail(ProjectSkillToolboxInvalidError.make({ path, reason }));

const validateEntries = Effect.fnUntraced(function* (
  entries: ReadonlyArray<ProjectSkillToolboxEntry>,
): Effect.fn.Return<
  ReadonlyArray<Extract<ProjectSkillToolboxEntry, { readonly _tag: "File" }>>,
  ProjectSkillToolboxInvalidError
> {
  const files = entries.filter(
    (entry): entry is Extract<ProjectSkillToolboxEntry, { readonly _tag: "File" }> =>
      entry._tag === "File",
  );
  const symbolicLink = entries.find((entry) => entry._tag === "SymbolicLink");
  if (symbolicLink !== undefined) {
    return yield* invalidEntry(symbolicLink.path, "Symbolic links are not supported.");
  }

  const unsafe = files.find((entry) => !isSafePath(entry.path));
  if (unsafe !== undefined) {
    return yield* invalidEntry(unsafe.path, "Expected a safe POSIX relative path.");
  }

  const included = files
    .filter((entry) => !isHiddenPath(entry.path))
    .toSorted((left, right) => compareCodePoints(left.path, right.path));
  const duplicate = included.find((entry, index) => included[index - 1]?.path === entry.path);
  if (duplicate !== undefined) {
    return yield* invalidEntry(duplicate.path, "Duplicate toolbox file path.");
  }

  return included;
});

const encodeRecord = (entry: Extract<ProjectSkillToolboxEntry, { readonly _tag: "File" }>) => {
  const pathBytes = new TextEncoder().encode(entry.path);
  const record = new Uint8Array(4 + pathBytes.byteLength + 1 + 8 + entry.content.byteLength);
  const view = new DataView(record.buffer);
  view.setUint32(0, pathBytes.byteLength, false);
  record.set(pathBytes, 4);
  record[4 + pathBytes.byteLength] = entry.executable ? 1 : 0;
  view.setBigUint64(5 + pathBytes.byteLength, BigInt(entry.content.byteLength), false);
  record.set(entry.content, 13 + pathBytes.byteLength);
  return record;
};

const concatenate = (chunks: ReadonlyArray<Uint8Array>): Uint8Array => {
  const output = new Uint8Array(chunks.reduce((size, chunk) => size + chunk.byteLength, 0));
  let offset = 0;
  for (const chunk of chunks) {
    output.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return output;
};

export const digestProjectSkillToolbox = Effect.fnUntraced(function* (
  entries: ReadonlyArray<ProjectSkillToolboxEntry>,
) {
  const files = yield* validateEntries(entries);
  const crypto = yield* Crypto.Crypto;
  const digest = yield* crypto.digest(
    "SHA-256",
    concatenate([formatVersion, ...files.map(encodeRecord)]),
  );

  return `sha256:${Encoding.encodeHex(digest)}`;
});
