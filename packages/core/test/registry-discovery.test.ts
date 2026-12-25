import { expect, layer } from "@effect/vitest";
import { Effect, FileSystem, Layer, Path } from "effect";
import { CoreConfig } from "@urban/dotai-core/CoreConfig";
import { RegistryLayer } from "@urban/dotai-core/CoreLayer";
import { Registry } from "@urban/dotai-core/Registry";
import { nodeCoreLayer, makeDotaiFixturePaths, writeSkillFixture } from "./dotai-test-kit.js";

layer(nodeCoreLayer)("registry discovery", (it) => {
  it.effect("discovers the supported library locations and treats a toolbox as one source", () =>
    Effect.scoped(
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const fixture = yield* makeDotaiFixturePaths("registry-discovery-");
        yield* Effect.addFinalizer(() =>
          fs.remove(fixture.fixtureRoot, { recursive: true }).pipe(Effect.orDie),
        );
        for (const { directory, name } of [
          { directory: "alpha", name: "alpha" },
          { directory: "skills/beta", name: "beta" },
          { directory: "skills/.curated/curated", name: "curated" },
          { directory: "skills/.experimental/experimental", name: "experimental" },
          { directory: "skills/.system/system-helper", name: "system-helper" },
          { directory: ".agents/skills/agent-skill", name: "agent-skill" },
        ]) {
          yield* writeSkillFixture(fixture.sourceRoot, directory, {
            name,
            description: name,
            internal: name === "system-helper",
          });
        }
        const standalone = path.join(fixture.fixtureRoot, "standalone");
        yield* writeSkillFixture(fixture.fixtureRoot, "standalone", {
          name: "standalone",
          description: "A complete toolbox",
        });
        yield* writeSkillFixture(standalone, "skills/embedded", {
          name: "embedded",
          description: "An embedded resource",
        });
        const services = yield* Layer.build(
          RegistryLayer.pipe(
            Layer.provide(
              CoreConfig.layerForPaths({
                currentWorkingDirectory: fixture.projectRoot,
                homeDirectory: fixture.homeRoot,
                platform: process.platform,
              }),
            ),
          ),
        );
        yield* Effect.gen(function* () {
          const registry = yield* Registry;
          const skills = yield* registry.discover(fixture.sourceRoot);
          expect(skills.map((skill) => skill.name)).toEqual([
            "agent-skill",
            "alpha",
            "beta",
            "curated",
            "experimental",
            "system-helper",
          ]);
          expect(skills.find((skill) => skill.name === "system-helper")?.internal).toBe(true);
          expect((yield* registry.discover(standalone)).map((skill) => skill.name)).toEqual([
            "standalone",
          ]);
        }).pipe(Effect.provideContext(services));
      }),
    ),
  );
});
