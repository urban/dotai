import { expect, it } from "@effect/vitest";
import { Effect, Schema } from "effect";
import { expectTypeOf } from "vitest";
import { TargetManifestSchema } from "../src/internal/activation-ownership/TargetOwnership.js";
import { CentralStateSchema } from "../src/internal/registry/RegistryState.js";

type CentralState = typeof CentralStateSchema.Type;
type Manifest = typeof TargetManifestSchema.Type;
type SkillName = import("../src/internal/source/SkillSnapshot.js").SkillName;
type CanonicalPath = import("../src/internal/source/SkillSnapshot.js").CanonicalPath;
type VerifiedCommit = import("../src/internal/source/Source.js").VerifiedCommit;
type ProjectEntry =
  import("../src/internal/project-context/ProjectContextRegistry.js").ProjectSkillRegistryEntry;
type Registration = CentralState["entries"][SkillName];
type Link = Extract<Manifest["skills"][SkillName], { readonly kind: "link" }>;
type RegistryId = CentralState["registryId"];
type RegistrationId = Registration["registrationId"];
type Generation = CentralState["generation"];
type TargetId = Manifest["targetId"];

// TSRS checks identifier roles at compile time. Vitest counts only runtime assertions.
expectTypeOf<RegistryId>().not.toExtend<RegistrationId | Generation | TargetId>();
expectTypeOf<RegistrationId>().not.toExtend<RegistryId | Generation | TargetId>();
expectTypeOf<Generation>().not.toExtend<RegistryId | RegistrationId | TargetId>();
expectTypeOf<TargetId>().not.toExtend<RegistryId | RegistrationId | Generation>();
expectTypeOf<string>().not.toExtend<RegistryId | RegistrationId | Generation | TargetId>();
expectTypeOf<keyof CentralState["entries"]>().toEqualTypeOf<SkillName>();
expectTypeOf<keyof Manifest["skills"]>().toEqualTypeOf<SkillName>();
expectTypeOf<keyof CentralState["targets"][TargetId]["skills"]>().toEqualTypeOf<SkillName>();
expectTypeOf<CentralState["targets"][TargetId]["path"]>().toEqualTypeOf<CanonicalPath>();
expectTypeOf<Registration["skillName"]>().toEqualTypeOf<SkillName>();
expectTypeOf<
  Extract<Registration, { readonly kind: "git" }>["commit"]
>().toEqualTypeOf<VerifiedCommit>();
expectTypeOf<
  Extract<Registration, { readonly kind: "local" }>["path"]
>().toEqualTypeOf<CanonicalPath>();
expectTypeOf<ProjectEntry["name"]>().toEqualTypeOf<SkillName>();
expectTypeOf<ProjectEntry["snapshot"]["skillName"]>().toEqualTypeOf<SkillName>();
expectTypeOf<keyof CentralState["targets"]>().toEqualTypeOf<TargetId>();
expectTypeOf<
  CentralState["targets"][TargetId]["skills"][SkillName]["registrationId"]
>().toEqualTypeOf<RegistrationId>();
expectTypeOf<Link["registryId"]>().toEqualTypeOf<RegistryId>();
expectTypeOf<Link["registrationId"]>().toEqualTypeOf<RegistrationId>();

it.effect("round-trips string IDs, paths and names and rejects malformed records", () =>
  Effect.gen(function* () {
    const registryId = "00000000-0000-4000-8000-000000000001";
    const registrationId = "00000000-0000-4000-8000-000000000002";
    const targetId = "00000000-0000-4000-8000-000000000003";
    const generation = "00000000-0000-4000-8000-000000000004";
    const target = { path: "/project", skills: { alpha: { mode: "link", registrationId } } };
    const registration = {
      kind: "local",
      path: "/source",
      skillPath: "alpha",
      skillName: "alpha",
      observedDigest: { format: "dotai-toolbox-v1", sha256: "a".repeat(64) },
      previousOrigins: [],
      registrationId,
    };
    const state = {
      version: 2,
      registryId,
      generation,
      entries: { alpha: registration },
      targets: { [targetId]: target },
    };
    const link = { kind: "link", registryId, registrationId };
    const manifest = { version: 2, targetId, skills: { alpha: link } };
    const decodeState = Schema.decodeUnknownEffect(CentralStateSchema, {
      onExcessProperty: "error",
    });
    const decoded = yield* decodeState(state);
    expect(yield* Schema.encodeEffect(CentralStateSchema)(decoded)).toEqual(state);
    const decodeManifest = Schema.decodeUnknownEffect(TargetManifestSchema, {
      onExcessProperty: "error",
    });
    const activated = yield* decodeManifest(manifest);
    expect(yield* Schema.encodeEffect(TargetManifestSchema)(activated)).toEqual(manifest);

    const invalidEntry = { ...state, entries: { "bad--name": registration } };
    expect((yield* decodeState(invalidEntry).pipe(Effect.flip))._tag).toBe("SchemaError");
    const invalidLink = { ...manifest, skills: { "../alpha": link } };
    expect((yield* decodeManifest(invalidLink).pipe(Effect.flip))._tag).toBe("SchemaError");
    const validState = Schema.is(CentralStateSchema);
    expect(
      validState({
        ...state,
        entries: { alpha: { ...registration, skillName: "a".repeat(65) } },
      }),
    ).toBe(false);
    for (const path of ["relative", "/project\0invalid"]) {
      expect(validState({ ...state, targets: { [targetId]: { ...target, path } } })).toBe(false);
    }
    expect(validState({ ...state, registryId: "invalid" })).toBe(false);
    expect(validState({ ...state, generation: "invalid" })).toBe(false);
    const badKey = { ...state, targets: { invalid: target } };
    expect((yield* decodeState(badKey).pipe(Effect.flip))._tag).toBe("SchemaError");
    const badUsage = {
      ...target,
      skills: { alpha: { mode: "link", registrationId: "invalid" } },
    };
    expect(validState({ ...state, targets: { [targetId]: badUsage } })).toBe(false);
    expect(
      validState({
        ...state,
        entries: { alpha: { ...registration, registrationId: "invalid" } },
      }),
    ).toBe(false);
    const validManifest = Schema.is(TargetManifestSchema);
    expect(validManifest({ ...manifest, targetId: "invalid" })).toBe(false);
    expect(
      validManifest({ ...manifest, skills: { alpha: { ...link, registryId: "invalid" } } }),
    ).toBe(false);
    expect(
      validManifest({ ...manifest, skills: { alpha: { ...link, registrationId: "invalid" } } }),
    ).toBe(false);
  }),
);
