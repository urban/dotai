import { Schema } from "effect";

export const LocalSourceSchema = Schema.TaggedStruct("LocalSource", {
  filepath: Schema.String,
});

export type LocalSource = typeof LocalSourceSchema.Type;

export const GitSourceSchema = Schema.TaggedStruct("GitSource", {
  ref: Schema.optionalKey(Schema.String),
  subpath: Schema.optionalKey(Schema.String),
  URL: Schema.String,
});

export type GitSource = typeof GitSourceSchema.Type;

export const NormalizedSourceSchema = Schema.Union([LocalSourceSchema, GitSourceSchema]);

export type NormalizedSource = typeof NormalizedSourceSchema.Type;

export const VerifiedCommitSchema = Schema.String.check(
  Schema.isPattern(/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/u),
).pipe(Schema.brand("VerifiedCommit"));
export type VerifiedCommit = typeof VerifiedCommitSchema.Type;

interface SourceLocation {
  readonly sourceLocator: string;
  readonly workspacePath: string;
  readonly namespacePath: string;
  readonly selectionPath: string;
}

export type StagedSource = SourceLocation &
  (
    | { readonly normalizedSource: LocalSource }
    | { readonly normalizedSource: GitSource; readonly commit: VerifiedCommit }
  );
