import * as BunCrypto from "@effect/platform-bun/BunCrypto";
import * as BunPath from "@effect/platform-bun/BunPath";
import { expect, layer } from "@effect/vitest";
import { Effect, Layer, Path, Schema } from "effect";

import { planProjectContext } from "../src/project-context/ProjectContextPlan";
import {
  decodeProjectContextRegistry,
  encodeProjectContextRegistry,
} from "../src/project-context/ProjectContextRegistry";
import {
  renderProjectContextRouting,
  updateProjectContextRouting,
} from "../src/project-context/ProjectContextRouting";
import { resolveProjectContextTarget } from "../src/project-context/ProjectContextTarget";
import { digestProjectSkillToolbox } from "../src/project-context/ProjectSkillDigest";

type ProjectContextRegistry =
  import("../src/project-context/ProjectContextRegistry").ProjectContextRegistry;
type ProjectSkillRegistryEntry =
  import("../src/project-context/ProjectContextRegistry").ProjectSkillRegistryEntry;

const source = { _tag: "LocalSource", filepath: "/catalog" } as const;

const skill = (
  name: string,
  sourceDigest = `sha256:${"1".repeat(64)}`,
  description = `${name} description`,
): ProjectSkillRegistryEntry => ({
  description,
  draft: false,
  name,
  sourceDigest,
  sourcePath: `skills/${name}`,
});

const registry = (skills: ReadonlyArray<ProjectSkillRegistryEntry>): ProjectContextRegistry => ({
  skills,
  source,
  version: 1,
});

const encodeUnknownJson = Schema.encodeSync(Schema.fromJsonString(Schema.Unknown));

layer(Layer.mergeAll(BunCrypto.layer, BunPath.layer))("project context domain", (platformIt) => {
  platformIt.effect("resolves project-context paths independently from native skill paths", () =>
    Effect.gen(function* () {
      const path = yield* Path.Path;
      const target = resolveProjectContextTarget({
        invocationWorkingDirectory: "/work",
        path,
        requestedTarget: "project",
      });

      expect(target).toEqual({
        registryPath: "/work/project/.agents/context/project-skills.json",
        rootPath: "/work/project",
        routingPath: "/work/project/AGENTS.md",
        skillsPath: "/work/project/.agents/context/project-skills",
      });
    }),
  );

  platformIt.effect("validates and deterministically encodes registry version 1", () =>
    Effect.gen(function* () {
      const encoded = yield* encodeProjectContextRegistry(
        registry([skill("zeta"), skill("alpha")]),
      );
      const decoded = yield* decodeProjectContextRegistry(encoded);

      expect(encoded.endsWith("\n")).toBe(true);
      expect(encoded.endsWith("\n\n")).toBe(false);
      expect(encoded.indexOf('"name": "alpha"')).toBeLessThan(encoded.indexOf('"name": "zeta"'));
      expect(decoded.skills.map((entry) => entry.name)).toEqual(["alpha", "zeta"]);
    }),
  );

  platformIt.effect("rejects duplicate ownership and unsafe registry state", () =>
    Effect.gen(function* () {
      const duplicate = encodeUnknownJson(registry([skill("alpha"), skill("alpha")]));
      const unsafe = encodeUnknownJson({
        ...registry([skill("alpha")]),
        skills: [{ ...skill("alpha"), sourcePath: "../alpha" }],
      });
      const invalidDigest = encodeUnknownJson({
        ...registry([skill("alpha")]),
        skills: [{ ...skill("alpha"), sourceDigest: "sha256:ABC" }],
      });

      expect((yield* decodeProjectContextRegistry(duplicate).pipe(Effect.flip)).reason).toContain(
        "Duplicate",
      );
      expect((yield* decodeProjectContextRegistry(unsafe).pipe(Effect.flip))._tag).toBe(
        "ProjectContextRegistryInvalidError",
      );
      expect((yield* decodeProjectContextRegistry(invalidDigest).pipe(Effect.flip))._tag).toBe(
        "ProjectContextRegistryInvalidError",
      );
    }),
  );

  platformIt("plans add, replace, no-op, retain-retired, and delete in name order", () => {
    const alpha = skill("alpha");
    const beta = skill("beta", `sha256:${"2".repeat(64)}`);
    const retired = skill("retired");
    const removed = skill("removed");
    const plan = planProjectContext({
      currentSkills: [skill("added"), alpha, beta],
      desiredSkillNames: ["retired", "beta", "added", "alpha"],
      registry: {
        skills: [alpha, skill("beta"), retired, removed],
        source,
      },
      source,
    });

    expect(plan.sourceChanged).toBe(false);
    expect(plan.steps.map((step) => [step._tag, step.skill.name])).toEqual([
      ["Add", "added"],
      ["Noop", "alpha"],
      ["Replace", "beta"],
      ["Delete", "removed"],
      ["RetainRetired", "retired"],
    ]);
  });

  platformIt.effect("hashes the canonical toolbox projection", () =>
    Effect.gen(function* () {
      const text = new TextEncoder();
      const entries = [
        { _tag: "File", content: text.encode("body"), executable: false, path: "SKILL.md" },
        { _tag: "File", content: text.encode("hidden"), executable: false, path: ".ignored" },
        { _tag: "File", content: text.encode("run"), executable: true, path: "scripts/run.sh" },
      ] as const;
      const first = yield* digestProjectSkillToolbox(entries);
      const reordered = yield* digestProjectSkillToolbox(entries.toReversed());
      const changedMode = yield* digestProjectSkillToolbox([
        entries[0],
        { ...entries[2], executable: false },
      ]);

      expect(first).toMatch(/^sha256:[0-9a-f]{64}$/);
      expect(reordered).toBe(first);
      expect(changedMode).not.toBe(first);
    }),
  );

  platformIt.effect("rejects unsafe and symbolic-link toolbox entries before hashing", () =>
    Effect.gen(function* () {
      const unsafe = yield* digestProjectSkillToolbox([
        { _tag: "File", content: new Uint8Array(), executable: false, path: "../escape" },
      ]).pipe(Effect.flip);
      const link = yield* digestProjectSkillToolbox([
        { _tag: "SymbolicLink", path: "linked" },
      ]).pipe(Effect.flip);

      expect(unsafe._tag).toBe("ProjectSkillToolboxInvalidError");
      expect(link._tag).toBe("ProjectSkillToolboxInvalidError");
    }),
  );

  platformIt.effect("inserts, replaces, removes, and preserves routing line endings", () =>
    Effect.gen(function* () {
      const multiline = skill("alpha", undefined, "First line\n\n## Heading\n- nested item");
      const inserted = yield* updateProjectContextRouting("# Existing\n", [multiline]);
      const replaced = yield* updateProjectContextRouting(inserted, [skill("beta")]);
      const removed = yield* updateProjectContextRouting(replaced, []);
      const crlf = yield* updateProjectContextRouting("# Existing\r\n", [skill("alpha")]);

      expect(inserted).toContain(
        "— First line\n  \n  ## Heading\n  - nested item\n<!-- dotai context end -->",
      );
      expect(replaced).toBe(yield* updateProjectContextRouting(replaced, [skill("beta")]));
      expect(removed).toBe("# Existing\n");
      expect(crlf.replaceAll("\r\n", "")).not.toContain("\n");
      expect(renderProjectContextRouting({ skills: [skill("zeta"), skill("alpha")] })).toMatch(
        /project-skills\/alpha[\s\S]*project-skills\/zeta/,
      );
    }),
  );

  platformIt.effect("rejects malformed marker ownership and mixed line endings", () =>
    Effect.gen(function* () {
      const duplicated = [
        "<!-- dotai context start -->",
        "<!-- dotai context start -->",
        "<!-- dotai context end -->",
      ].join("\n");
      const inline = "prefix <!-- dotai context start --> suffix";
      const mixed = "one\r\ntwo\n";

      expect((yield* updateProjectContextRouting(duplicated, []).pipe(Effect.flip))._tag).toBe(
        "ProjectContextRoutingInvalidError",
      );
      expect((yield* updateProjectContextRouting(inline, []).pipe(Effect.flip))._tag).toBe(
        "ProjectContextRoutingInvalidError",
      );
      expect((yield* updateProjectContextRouting(mixed, []).pipe(Effect.flip)).reason).toContain(
        "mixed",
      );
    }),
  );
});
