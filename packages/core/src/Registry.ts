import { Context, Effect } from "effect";

import { RegistryError } from "./internal/registry/RegistryError";
export { RegistryError, RegistryInputError } from "./internal/registry/RegistryError";
export type SkillSource = import("./internal/source/SkillVersion").SkillSource;
export type SkillVersion = import("./internal/source/SkillVersion").SkillVersion;
type RegistryInputError = import("./internal/registry/RegistryError").RegistryInputError;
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
export interface RegistrationInput {
  readonly source: string;
  readonly names: ReadonlyArray<string>;
  readonly renames?: Readonly<Record<string, string>>;
}
export interface RegistryUpdateInput {
  readonly names: ReadonlyArray<string>;
  readonly discardLocalChanges?: boolean;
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
