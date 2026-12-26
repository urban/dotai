import { Context } from "effect";

type Effect<A, E = never, R = never> = import("effect/Effect").Effect<A, E, R>;

type RegistryError = import("./Registry.js").RegistryError;
type RegistryInputError = import("./Registry.js").RegistryInputError;

export interface ActivationListEntry {
  readonly name: string;
  readonly mode: "link" | "copy" | "unmanaged";
  readonly state:
    | "current"
    | "available"
    | "unavailable"
    | "identity conflict"
    | "missing"
    | "locally modified"
    | "invalid"
    | "unmanaged";
  readonly description: string;
  readonly sourceLabel: string;
  readonly internal: boolean;
  readonly detail: string;
}
export interface ActivationOutcome {
  readonly name: string;
  readonly mode: "link" | "copy";
  readonly status: "added" | "unchanged";
}
export interface ActivationRetained {
  readonly path: string;
  readonly reason: string;
}
export interface SkillTargetInput {
  readonly global?: boolean;
  readonly target?: string;
}
export interface ListSkillsInput extends SkillTargetInput {
  /** By default, listing records verified project moves. Use read-only for discovery. */
  readonly locationPolicy?: "read-only" | "reconcile";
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
      input: ListSkillsInput,
    ) => Effect<ListSkillsResult, RegistryError | RegistryInputError>;
    readonly listAllTargets: Effect<
      ReadonlyArray<ListSkillsResult>,
      RegistryError | RegistryInputError
    >;
    readonly add: (
      input: AddSkillsInput,
    ) => Effect<AddSkillsResult, RegistryError | RegistryInputError>;
    readonly refresh: (
      input: MaintainSkillsInput,
    ) => Effect<MaintainSkillsResult, RegistryError | RegistryInputError>;
    readonly remove: (
      input: MaintainSkillsInput,
    ) => Effect<MaintainSkillsResult, RegistryError | RegistryInputError>;
    readonly removeAllTargets: (
      names: ReadonlyArray<string>,
    ) => Effect<ReadonlyArray<MaintainSkillsResult>, RegistryError | RegistryInputError>;
  }
>()("@urban/dotai-core/Skills") {}
