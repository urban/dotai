import { Effect, Layer } from "effect";
import { Registry as RegistryEngine } from "./Registry";
import { RegistryMaintenance } from "./RegistryMaintenance";
import { describeSource, describeVersion } from "../source/SkillVersion";
import { RegistryError } from "./RegistryError";
import { Registry } from "../../Registry";
type CatalogSkill = import("../../Registry").CatalogSkill;
type RegistryEntry = import("../../Registry").RegistryEntry;
type RegisteredSkill = import("./Registry").RegisteredSkill;
const describeSkill = (skill: RegisteredSkill): CatalogSkill => ({
  name: skill.name,
  backing: skill.backing,
  description: skill.description,
  internal: skill.internal,
  category: skill.category,
  draft: skill.draft,
  snapshot: describeVersion(skill.snapshot),
});
export const registryLayer = Layer.effect(
  Registry,
  Effect.gen(function* () {
    const registry = yield* RegistryEngine;
    const maintenance = yield* RegistryMaintenance;
    return Registry.of({
      discover: (source) =>
        registry.discover(source).pipe(
          Effect.map((skills) =>
            skills.map((skill) => ({
              name: skill.name,
              description: skill.manifest.description,
              internal: skill.manifest.metadata.internal,
              origin: describeSource(skill.origin),
            })),
          ),
          Effect.mapError((error) =>
            error._tag === "RegistryError" ? error : RegistryError.make({ reason: error.message }),
          ),
        ),
      registrationChoices: (input) =>
        registry.registrationChoices(input).pipe(
          Effect.map((choices) =>
            choices.map(({ skill, availability }) => ({
              name: skill.name,
              description: skill.manifest.description,
              internal: skill.manifest.metadata.internal,
              origin: describeSource(skill.origin),
              availability,
            })),
          ),
          Effect.mapError((error) =>
            error._tag === "RegistryError" ? error : RegistryError.make({ reason: error.message }),
          ),
        ),
      catalog: registry.catalog().pipe(
        Effect.map((skills) => skills.map(describeSkill)),
        Effect.mapError((error) =>
          error._tag === "RegistryError" ? error : RegistryError.make({ reason: error.message }),
        ),
      ),
      register: (input) =>
        registry
          .register(input)
          .pipe(
            Effect.mapError((error) =>
              error._tag === "RegistryInputError" || error._tag === "RegistryError"
                ? error
                : RegistryError.make({ reason: error.message }),
            ),
          ),
      list: maintenance.list().pipe(
        Effect.map((entries) =>
          entries.map((entry): RegistryEntry =>
            entry.state === "unmanaged"
              ? entry
              : entry.state === "unavailable"
                ? {
                    state: entry.state,
                    name: entry.name,
                    backing: entry.backing,
                    origin: describeSource(entry.origin),
                    reason: entry.reason,
                    knownLinks: entry.knownLinks,
                    knownCopies: entry.knownCopies,
                  }
                : {
                    state: entry.state,
                    skill: describeSkill(entry.skill),
                    changed: entry.changed,
                    lastObserved:
                      entry.lastObserved === undefined
                        ? undefined
                        : { sha256: entry.lastObserved.sha256 },
                    knownLinks: entry.knownLinks,
                    knownCopies: entry.knownCopies,
                  },
          ),
        ),
        Effect.mapError((error) =>
          error._tag === "RegistryError" ? error : RegistryError.make({ reason: error.message }),
        ),
      ),
      update: (input) =>
        maintenance
          .update(input)
          .pipe(
            Effect.mapError((error) =>
              error._tag === "RegistryInputError" || error._tag === "RegistryError"
                ? error
                : RegistryError.make({ reason: error.message }),
            ),
          ),
      unregister: (names) =>
        maintenance
          .unregister(names)
          .pipe(
            Effect.mapError((error) =>
              error._tag === "RegistryInputError" || error._tag === "RegistryError"
                ? error
                : RegistryError.make({ reason: error.message }),
            ),
          ),
    });
  }),
);
