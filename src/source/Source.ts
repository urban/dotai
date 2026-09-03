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

export interface StagedSource {
  readonly sourceLocator: string;
  readonly normalizedSource: NormalizedSource;
  readonly workspacePath: string;
  readonly namespacePath: string;
  readonly selectionPath: string;
}
