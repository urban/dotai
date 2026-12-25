import { Effect, Equal, FileSystem, Path, Schema } from "effect";
import { dual } from "effect/Function";
import { RelativeToolboxPathSchema, ToolboxDigestSchema } from "../toolbox/Toolbox.js";
import { VerifiedCommitSchema } from "./Source.js";
type StagedSource = import("./Source.js").StagedSource;

export const SkillNameSchema = Schema.String.check(
  Schema.isMaxLength(64),
  Schema.isPattern(/^[a-z0-9]+(?:-[a-z0-9]+)*$/u),
).pipe(Schema.brand("SkillName"));
export type SkillName = typeof SkillNameSchema.Type;
export const DescriptionSchema = Schema.String.check(
  Schema.isMinLength(1),
  Schema.isMaxLength(1024),
);
// The persisted path shape cannot establish filesystem identity. Recheck with realPath before use.
export const CanonicalPathSchema = Schema.String.check(
  Schema.isPattern(/^\//u),
  Schema.makeFilter((value) => !value.includes("\0"), { expected: "a path without NUL bytes" }),
).pipe(Schema.brand("CanonicalPath"));
export type CanonicalPath = typeof CanonicalPathSchema.Type;
export const SourcePathSchema = Schema.Union([Schema.Literal("."), RelativeToolboxPathSchema]);
const GitUrlSchema = Schema.String.check(Schema.isMinLength(1));
export const RequestedRefSchema = Schema.Union([
  Schema.Struct({ kind: Schema.Literal("default") }),
  Schema.Struct({
    kind: Schema.Literal("named"),
    value: Schema.String.check(Schema.isMinLength(1)),
  }),
  Schema.Struct({ kind: Schema.Literal("commit"), value: VerifiedCommitSchema }),
]);
export const LocalOriginSchema = Schema.Struct({
  kind: Schema.Literal("local"),
  path: CanonicalPathSchema,
  skillPath: SourcePathSchema,
  skillName: SkillNameSchema,
});
export const GitOriginSchema = Schema.Struct({
  kind: Schema.Literal("git"),
  url: GitUrlSchema,
  requestedRef: RequestedRefSchema,
  namespacePath: SourcePathSchema,
  skillPath: SourcePathSchema,
  skillName: SkillNameSchema,
});
export const OriginSchema = Schema.Union([LocalOriginSchema, GitOriginSchema]);
export type SkillOrigin = typeof OriginSchema.Type;
export const GitProvenanceSchema = Schema.Struct({
  ...GitOriginSchema.fields,
  commit: VerifiedCommitSchema,
});
export const ProvenanceSchema = Schema.Union([LocalOriginSchema, GitProvenanceSchema]);
export type SkillProvenance = typeof ProvenanceSchema.Type;
export const SnapshotSchema = Schema.Union([
  Schema.Struct({ ...LocalOriginSchema.fields, digest: ToolboxDigestSchema }),
  Schema.Struct({
    ...GitProvenanceSchema.fields,
    sourceDigest: ToolboxDigestSchema,
    digest: ToolboxDigestSchema,
  }),
]);
export type SkillSnapshot = typeof SnapshotSchema.Type;
export const originOf = (source: SkillOrigin): SkillOrigin =>
  source.kind === "local"
    ? LocalOriginSchema.make({
        kind: "local",
        path: source.path,
        skillPath: source.skillPath,
        skillName: source.skillName,
      })
    : GitOriginSchema.make({
        kind: "git",
        url: source.url,
        requestedRef: source.requestedRef,
        namespacePath: source.namespacePath,
        skillPath: source.skillPath,
        skillName: source.skillName,
      });
export const sameOrigin: {
  (right: SkillOrigin): (left: SkillOrigin) => boolean;
  (left: SkillOrigin, right: SkillOrigin): boolean;
} = dual(2, (left: SkillOrigin, right: SkillOrigin): boolean =>
  Equal.equals(originOf(left), originOf(right)),
);

export class SkillOriginInvalidError extends Schema.TaggedError<
  SkillOriginInvalidError,
  { readonly brand: unique symbol }
>()("SkillOriginInvalidError", { path: Schema.String, reason: Schema.String }) {}
export const skillProvenanceFromStage = Effect.fnUntraced(function* (
  staged: StagedSource,
  root: string,
  name: SkillName,
) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const selectionRoot = yield* fs.realPath(staged.selectionPath);
  const canonicalRoot = yield* fs.realPath(root);
  const relative = path.relative(selectionRoot, canonicalRoot) || ".";
  if (canonicalRoot !== root) {
    return yield* SkillOriginInvalidError.make({
      path: root,
      reason: "Source skill root changed canonical identity.",
    });
  }
  yield* Schema.decodeEffect(SourcePathSchema)(relative);
  if (!("commit" in staged)) {
    return yield* Schema.decodeEffect(LocalOriginSchema)({
      kind: "local",
      path: selectionRoot,
      skillPath: relative,
      skillName: name,
    });
  }
  const normalized = staged.normalizedSource;
  const commit = staged.commit;
  const requestedRef =
    normalized.ref === undefined
      ? RequestedRefSchema.make({ kind: "default" })
      : normalized.ref.toLowerCase() === commit
        ? RequestedRefSchema.make({ kind: "commit", value: commit })
        : RequestedRefSchema.make({ kind: "named", value: normalized.ref });
  let url = normalized.URL;
  if (URL.canParse(url)) {
    const parsed = new URL(url);
    parsed.password = "";
    if (parsed.protocol !== "ssh:") {
      parsed.username = "";
    }
    parsed.hash = "";
    url = parsed.href;
  }
  return yield* Schema.decodeEffect(GitProvenanceSchema)({
    kind: "git",
    commit,
    url,
    requestedRef,
    namespacePath: path.relative(staged.namespacePath, staged.selectionPath) || ".",
    skillPath: relative,
    skillName: name,
  });
});
