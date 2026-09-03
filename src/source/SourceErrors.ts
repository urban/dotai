import { Runtime, Schema } from "effect";

export class InvalidSourceLocatorError extends Schema.TaggedError<InvalidSourceLocatorError>()(
  "InvalidSourceLocatorError",
  {
    reason: Schema.String,
    source: Schema.String,
  },
) {
  override readonly [Runtime.errorExitCode] = 1;
}

export class SourceMaterializationFailedError extends Schema.TaggedError<SourceMaterializationFailedError>()(
  "SourceMaterializationFailedError",
  {
    reason: Schema.String,
    source: Schema.String,
  },
) {
  override readonly [Runtime.errorExitCode] = 1;
}

export class DiscoveryRootNotFoundError extends Schema.TaggedError<DiscoveryRootNotFoundError>()(
  "DiscoveryRootNotFoundError",
  {
    path: Schema.String,
    source: Schema.optional(Schema.String),
  },
) {
  override readonly [Runtime.errorExitCode] = 1;
}

export class SkillManifestInvalidError extends Schema.TaggedError<SkillManifestInvalidError>()(
  "SkillManifestInvalidError",
  {
    manifestPath: Schema.String,
    reason: Schema.String,
    source: Schema.optional(Schema.String),
  },
) {
  override readonly [Runtime.errorExitCode] = 1;
}
