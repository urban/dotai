import { Schema } from "effect";

export class InvalidSourceLocatorError extends Schema.TaggedError<
  InvalidSourceLocatorError,
  { readonly brand: unique symbol }
>()("InvalidSourceLocatorError", {
  reason: Schema.String,
  source: Schema.String,
}) {
  override get message(): string {
    return `${this.source}: ${this.reason}`;
  }
}

export class SourceMaterializationFailedError extends Schema.TaggedError<
  SourceMaterializationFailedError,
  { readonly brand: unique symbol }
>()("SourceMaterializationFailedError", {
  reason: Schema.String,
  source: Schema.String,
}) {
  override get message(): string {
    return `${this.source}: ${this.reason}`;
  }
}

export class DiscoveryRootNotFoundError extends Schema.TaggedError<
  DiscoveryRootNotFoundError,
  { readonly brand: unique symbol }
>()("DiscoveryRootNotFoundError", {
  path: Schema.String,
  source: Schema.optional(Schema.String),
}) {
  override get message(): string {
    return `Skill discovery root not found: ${this.path}`;
  }
}
