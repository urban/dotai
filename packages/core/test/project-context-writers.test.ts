import { expect, layer } from "@effect/vitest";
import { Context, Deferred, Effect, Fiber, FileSystem, Layer, Path } from "effect";
import { TestClock } from "effect/testing";
import { CoreConfig, ProjectContext, ProjectContextLayer } from "../src/index.js";
import { makeDotaiFixturePaths, nodeCoreLayer, writeSkillFixture } from "./dotai-test-kit.js";

type ContextCatalog = import("../src/ProjectContext.js").ContextCatalog;

const projectFixture = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const fixture = yield* makeDotaiFixturePaths("context-writers-");
  yield* Effect.addFinalizer(() =>
    fs.remove(fixture.fixtureRoot, { recursive: true }).pipe(Effect.orDie),
  );
  const project = yield* fs.realPath(fixture.projectRoot);
  const installed = path.join(project, ".agents", "context", "project-skills");
  const catalog: ContextCatalog = {
    kind: "source",
    source: fixture.sourceRoot,
  };
  yield* writeSkillFixture(catalog.source, "alpha", { name: "alpha", description: "First copy" });
  const context = (storage: FileSystem.FileSystem, home = fixture.homeRoot) =>
    ProjectContextLayer.pipe(
      Layer.provide(Layer.succeed(FileSystem.FileSystem, storage)),
      Layer.provide(
        CoreConfig.layerForPaths({
          currentWorkingDirectory: project,
          homeDirectory: home,
          platform: process.platform,
        }),
      ),
      Layer.build,
      Effect.map((services) => Context.get(services, ProjectContext)),
    );
  return {
    fs,
    path,
    project,
    installed,
    catalog,
    context,
    lock: path.join(project, ".dotai-context.lock"),
    routes: path.join(project, "AGENTS.md"),
  };
});

const pauseAfterInstall = Effect.fnUntraced(function* (
  fs: FileSystem.FileSystem,
  destination: string,
) {
  const published = yield* Deferred.make<void>();
  const resume = yield* Deferred.make<void>();
  const storage = FileSystem.FileSystem.of({
    ...fs,
    rename: Effect.fnUntraced(function* (from, to) {
      yield* fs.rename(from, to);
      if (to === destination) {
        yield* Deferred.succeed(published, undefined);
        yield* Deferred.await(resume);
      }
    }),
  });
  return {
    storage,
    published: Deferred.await(published),
    resume: Deferred.succeed(resume, undefined),
  };
});

layer(nodeCoreLayer)("project context writers", (platformIt) => {
  platformIt.effect("rejects an overlapping addition from another home until a fresh preview", () =>
    Effect.gen(function* () {
      const { fs, path, project, installed, catalog, context } = yield* projectFixture;
      const otherHome = path.join(path.dirname(project), "other-home");
      yield* fs.makeDirectory(otherHome);
      yield* fs.makeDirectory(installed, { recursive: true });
      yield* writeSkillFixture(catalog.source, "beta", {
        name: "beta",
        description: "Second skill",
      });
      const pause = yield* pauseAfterInstall(fs, path.join(installed, "alpha"));
      const first = yield* context(pause.storage);
      const second = yield* context(
        FileSystem.FileSystem.of({
          ...fs,
          open: (file, options) => fs.open(file, options).pipe(Effect.tapError(() => pause.resume)),
        }),
        otherHome,
      );
      const alpha = yield* first.prepare({ mode: "add", catalog });
      const beta = yield* second.prepare({ mode: "add", catalog });
      // Hold the first writer between the toolbox and routing writes until the
      // second writer either encounters contention or completes a stale save.
      const writer = yield* alpha.apply(["alpha"]).pipe(Effect.forkChild);
      yield* pause.published;
      const contender = yield* beta
        .apply(["beta"])
        .pipe(Effect.ensuring(pause.resume), Effect.flip, Effect.forkChild);
      yield* Fiber.join(writer);
      yield* TestClock.adjust("1 second");
      const failure = yield* Fiber.join(contender);
      expect(failure).toMatchObject({
        _tag: "ProjectContextApplicationError",
        operation: "recheck context",
        path: project,
        partialState: false,
      });
      expect(failure.reason).toContain("fresh preview");
      expect((yield* second.status({})).toolboxes).toEqual([{ name: "alpha", _tag: "Current" }]);
      yield* (yield* second.prepare({ mode: "add", catalog })).apply(["beta"]);
      const status = yield* first.status({});
      expect(status.toolboxes).toEqual([
        { name: "alpha", _tag: "Current" },
        { name: "beta", _tag: "Current" },
      ]);
      expect(status.conflicts).toEqual([]);
    }),
  );

  platformIt.effect("leaves an occupied lock in place while allowing previews and status", () =>
    Effect.gen(function* () {
      const { fs, installed, catalog, context, lock, routes } = yield* projectFixture;
      yield* fs.writeFileString(lock, "preserve");
      const busy = yield* Deferred.make<void>();
      const client = yield* context(
        FileSystem.FileSystem.of({
          ...fs,
          open: (file, options) =>
            fs.open(file, options).pipe(Effect.tapError(() => Deferred.succeed(busy, undefined))),
        }),
      );
      const prepared = yield* client.prepare({ mode: "add", catalog });
      expect((yield* prepared.preview(["alpha"])).changes.added).toEqual(["alpha"]);
      expect((yield* client.status({})).hasContext).toBe(false);
      const attempt = yield* prepared.apply(["alpha"]).pipe(Effect.flip, Effect.forkChild);
      yield* Deferred.await(busy);
      yield* TestClock.adjust("5 seconds");
      const failure = yield* Fiber.join(attempt);
      expect(failure).toMatchObject({
        _tag: "ProjectContextApplicationError",
        partialState: false,
        path: lock,
      });
      expect(failure.reason).toContain("five seconds");
      expect(yield* fs.readFileString(lock)).toBe("preserve");
      expect(yield* fs.exists(installed)).toBe(false);
      expect(yield* fs.exists(routes)).toBe(false);
    }),
  );

  platformIt.effect(
    "preserves routes and retained content if another lock replaces the original during removal",
    () =>
      Effect.gen(function* () {
        const { fs, path, installed, catalog, context, lock, routes } = yield* projectFixture;
        const initial = yield* context(fs);
        yield* (yield* initial.prepare({ mode: "add", catalog })).apply(["alpha"]);
        const before = yield* fs.readFileString(routes);
        const remover = yield* context(
          FileSystem.FileSystem.of({
            ...fs,
            writeFileString: Effect.fnUntraced(function* (file, contents, options) {
              yield* fs.writeFileString(file, contents, options);
              if (path.dirname(file) === path.dirname(routes)) {
                yield* fs.remove(lock);
                yield* fs.writeFileString(lock, "", { flag: "wx" });
              }
            }),
          }),
        );
        const remove = yield* remover.prepare({ mode: "remove" });
        const failure = yield* remove.apply(["alpha"]).pipe(Effect.flip);
        expect(failure).toMatchObject({
          _tag: "ProjectContextApplicationError",
          partialState: true,
        });
        expect(failure.reason).toContain("lock ownership changed");
        expect(yield* fs.readFileString(lock)).toBe("");
        expect(yield* fs.readFileString(routes)).toBe(before);
        const [retained] = yield* fs.readDirectory(installed);
        expect.assert(retained !== undefined);
        expect(failure.reason).toContain(path.join(installed, retained));
        expect(yield* fs.readFileString(path.join(installed, retained, "SKILL.md"))).toContain(
          "First copy",
        );
      }),
  );

  platformIt.effect(
    "finishes an interrupted sync and cleans retained content before releasing the project",
    () =>
      Effect.gen(function* () {
        const { fs, path, installed, catalog, context, lock, routes } = yield* projectFixture;
        const initial = yield* context(fs);
        yield* (yield* initial.prepare({ mode: "add", catalog })).apply(["alpha"]);
        yield* writeSkillFixture(catalog.source, "alpha", {
          name: "alpha",
          description: "Updated copy",
        });
        const pause = yield* pauseAfterInstall(fs, path.join(installed, "alpha"));
        const updater = yield* context(pause.storage);
        const sync = yield* updater.prepare({ mode: "sync", catalog });
        const writer = yield* sync.apply(["alpha"]).pipe(Effect.forkChild);
        yield* pause.published;
        const lockedDuringPublication = yield* fs.exists(lock);
        const interrupted = yield* Fiber.interrupt(writer).pipe(
          Effect.forkChild({ startImmediately: true }),
        );
        yield* pause.resume;
        yield* Fiber.join(interrupted);
        expect(lockedDuringPublication).toBe(true);
        expect(yield* fs.readFileString(routes)).toContain("Updated copy");
        expect((yield* initial.status({})).toolboxes).toEqual([{ name: "alpha", _tag: "Current" }]);
        expect(yield* fs.readDirectory(installed)).toEqual(["alpha"]);
        expect(yield* fs.exists(lock)).toBe(false);
      }),
  );
});
