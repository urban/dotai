import { Context, Effect } from "effect";

import { RegistryError } from "./internal/registry/RegistryError";
export { RegistryError, RegistryInputError } from "./internal/registry/RegistryError";
type RegistryInputError = import("./internal/registry/RegistryError").RegistryInputError;
export type ActivationListEntry = import("./internal/skills/SkillActivations").ActivationListEntry;
export type ActivationOutcome = import("./internal/skills/SkillActivations").ActivationOutcome;
export type ActivationRetained = import("./internal/skills/SkillActivations").ActivationRetained;
export interface SkillTargetInput {
  readonly global?: boolean;
  readonly target?: string;
}
export interface SkillTarget {
  readonly kind: "local" | "global";
  readonly rootPath: string;
}
export interface AddSkillsInput extends SkillTargetInput {
  readonly names: ReadonlyArray<string>;
  readonly mode: "link" | "copy";
}
export interface MaintainSkillsInput extends SkillTargetInput {
  readonly names: ReadonlyArray<string>;
}
export interface ListSkillsResult {
  readonly target: SkillTarget;
  readonly reconciled: boolean;
  readonly entries: ReadonlyArray<ActivationListEntry>;
}
export interface AddSkillsResult {
  readonly target: SkillTarget;
  readonly reconciled: boolean;
  readonly outcomes: ReadonlyArray<ActivationOutcome>;
  readonly retained: ReadonlyArray<ActivationRetained>;
}
export interface MaintainSkillsResult {
  readonly target: SkillTarget;
  readonly reconciled: boolean;
  readonly outcomes: ReadonlyArray<{
    readonly name: string;
    readonly status: "refreshed" | "removed" | "unchanged" | "absent";
  }>;
  readonly retained: ReadonlyArray<ActivationRetained>;
}
export class Skills extends Context.Service<
  Skills,
  {
    readonly list: (
      input: SkillTargetInput,
    ) => Effect.Effect<ListSkillsResult, RegistryError | RegistryInputError>;
    readonly add: (
      input: AddSkillsInput,
    ) => Effect.Effect<AddSkillsResult, RegistryError | RegistryInputError>;
    readonly refresh: (
      input: MaintainSkillsInput,
    ) => Effect.Effect<MaintainSkillsResult, RegistryError | RegistryInputError>;
    readonly remove: (
      input: MaintainSkillsInput,
    ) => Effect.Effect<MaintainSkillsResult, RegistryError | RegistryInputError>;
  }
>()("@urban/dotai-core/Skills") {}
