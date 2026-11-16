import { Schema } from "effect";

export class InvalidSourceLocatorError extends Schema.TaggedError<InvalidSourceLocatorError>()(
  "InvalidSourceLocatorError",
  {
    reason: Schema.String,
    source: Schema.String,
  },
) {
  override get message(): string {
    return `${this.source}: ${this.reason}`;
  }
}

export class SourceMaterializationFailedError extends Schema.TaggedError<SourceMaterializationFailedError>()(
  "SourceMaterializationFailedError",
  {
    reason: Schema.String,
    source: Schema.String,
  },
) {
  override get message(): string {
    return `${this.source}: ${this.reason}`;
  }
}

export class DiscoveryRootNotFoundError extends Schema.TaggedError<DiscoveryRootNotFoundError>()(
  "DiscoveryRootNotFoundError",
  {
    path: Schema.String,
    source: Schema.optional(Schema.String),
  },
) {
  override get message(): string {
    return `Skill discovery root not found: ${this.path}`;
  }
}

export class SkillManifestInvalidError extends Schema.TaggedError<SkillManifestInvalidError>()(
  "SkillManifestInvalidError",
  {
    manifestPath: Schema.String,
    reason: Schema.String,
    source: Schema.optional(Schema.String),
  },
) {
  override get message(): string {
    return `${this.manifestPath}: ${this.reason}`;
  }
}
