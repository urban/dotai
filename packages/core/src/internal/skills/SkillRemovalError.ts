import { Schema } from "effect";

/** A removal failure described without storage or platform diagnostics. */
export class SkillRemovalError extends Schema.TaggedError<
  SkillRemovalError,
  { readonly brand: unique symbol }
>()("SkillRemovalError", {
  reason: Schema.String,
}) {
  override get message(): string {
    return this.reason;
  }
}
