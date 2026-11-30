import { Context, Effect, Schema } from "effect";

export class RegistryError extends Schema.TaggedError<
  RegistryError,
  { readonly brand: unique symbol }
>()("RegistryError", {
  reason: Schema.String,
  path: Schema.optionalKey(Schema.String),
}) {
  override get message(): string {
    return this.path === undefined ? this.reason : `${this.path}: ${this.reason}`;
  }
}
export class RegistryInputError extends Schema.TaggedError<
  RegistryInputError,
  { readonly brand: unique symbol }
>()("RegistryInputError", {
  reason: Schema.String,
}) {
  override get message(): string {
    return this.reason;
  }
}

export type SkillSource =
  | { readonly kind: "local"; readonly path: string; readonly skillName: string }
  | { readonly kind: "git"; readonly url: string; readonly skillName: string };
export type SkillVersion =
  | {
      readonly kind: "local";
      readonly path: string;
      readonly skillName: string;
      readonly digest: { readonly sha256: string };
    }
  | {
      readonly kind: "git";
      readonly url: string;
      readonly skillName: string;
      readonly digest: { readonly sha256: string };
      readonly commit: string;
    };
export interface CatalogSkill {
  readonly name: string;
  readonly backing: "local" | "git";
  readonly description: string;
  readonly internal: boolean;
  readonly category: string;
  readonly draft: boolean;
  readonly snapshot: SkillVersion;
}
export interface SourceSkillChoice {
  readonly name: string;
  readonly description: string;
  readonly internal: boolean;
  readonly origin: SkillSource;
}
export type RegistrationAvailability =
  | { readonly state: "ready" }
  | { readonly state: "blocked"; readonly reason: string };
export interface RegistrationChoicesInput {
  readonly source: string;
  readonly renames?: Readonly<Record<string, string>>;
}
export type RegistrationChoice = SourceSkillChoice & {
  readonly availability: RegistrationAvailability;
};
export interface RegistrationInput {
  readonly source: string;
  readonly names: ReadonlyArray<string>;
  readonly renames?: Readonly<Record<string, string>>;
}
export interface RegistryUpdateInput {
  readonly names: ReadonlyArray<string>;
  readonly discardLocalChanges?: boolean;
  readonly path?: string;
}
export type RegistrationOutcome = {
  readonly name: string;
  readonly status: "registered" | "unchanged";
};
export interface RegistryOutcome {
  readonly name: string;
  readonly status: "updated" | "observed" | "unchanged" | "unregistered" | "absent";
  readonly knownLinks: number;
  readonly knownCopies: number;
  readonly retained: ReadonlyArray<{ readonly path: string; readonly reason: string }>;
}
export type RegistryEntry =
  | { readonly state: "unmanaged"; readonly name: string; readonly reason: string }
  | ({ readonly knownLinks: number; readonly knownCopies: number } & (
      | {
          readonly state: "available";
          readonly skill: CatalogSkill;
          readonly changed: boolean;
          readonly lastObserved: { readonly sha256: string } | undefined;
        }
      | {
          readonly state: "unavailable";
          readonly name: string;
          readonly backing: "local" | "git";
          readonly origin: SkillSource;
          readonly reason: string;
        }
    ));

/** Shared catalog operations. Every mutation revalidates current state in the core transaction. */
export class Registry extends Context.Service<
  Registry,
  {
    readonly discover: (
      source: string,
    ) => Effect.Effect<ReadonlyArray<SourceSkillChoice>, RegistryError>;
    /** Read-only eligibility preview; register revalidates the selected skills. */
    readonly registrationChoices: (
      input: RegistrationChoicesInput,
    ) => Effect.Effect<ReadonlyArray<RegistrationChoice>, RegistryError>;
    readonly catalog: Effect.Effect<ReadonlyArray<CatalogSkill>, RegistryError>;
    readonly register: (
      input: RegistrationInput,
    ) => Effect.Effect<ReadonlyArray<RegistrationOutcome>, RegistryError | RegistryInputError>;
    readonly list: Effect.Effect<ReadonlyArray<RegistryEntry>, RegistryError>;
    readonly update: (
      input: RegistryUpdateInput,
    ) => Effect.Effect<ReadonlyArray<RegistryOutcome>, RegistryError | RegistryInputError>;
    readonly unregister: (
      names: ReadonlyArray<string>,
    ) => Effect.Effect<ReadonlyArray<RegistryOutcome>, RegistryError | RegistryInputError>;
  }
>()("@urban/dotai-core/Registry") {}
