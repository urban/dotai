import { expect, layer } from "@effect/vitest";
import {
  Clock,
  Context,
  Deferred,
  Effect,
  Exit,
  Fiber,
  FileSystem,
  Layer,
  Path,
  PlatformError,
} from "effect";
import { TestClock } from "effect/testing";
import { CoreConfig, Registry, RegistryLayer, Skills, SkillsLayer } from "../src/index.js";
import { makeDotaiFixturePaths, nodeCoreLayer, writeSkillFixture } from "./dotai-test-kit.js";

const writerFixture = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const paths = yield* makeDotaiFixturePaths("registry-writers-");
  yield* Effect.addFinalizer(() =>
    fs.remove(paths.fixtureRoot, { recursive: true }).pipe(Effect.orDie),
  );
  yield* writeSkillFixture(paths.sourceRoot, "alpha", { name: "alpha", description: "Alpha" });
  const root = path.join(yield* fs.realPath(paths.homeRoot), ".dotai");
  const client = (storage: FileSystem.FileSystem) =>
    Layer.merge(RegistryLayer, SkillsLayer).pipe(
      Layer.provide(Layer.succeed(FileSystem.FileSystem, storage)),
      Layer.provide(
        CoreConfig.layerForPaths({
          currentWorkingDirectory: paths.projectRoot,
          homeDirectory: paths.homeRoot,
          platform: process.platform,
        }),
      ),
      Layer.build,
      Effect.map((services) => {
        const registry = Context.get(services, Registry);
        const skills = Context.get(services, Skills);
        return {
          registry,
          register: registry.register({ source: paths.sourceRoot, names: ["alpha"] }),
          add: skills.add({ names: ["alpha"], mode: "copy" }),
          list: skills.list,
          remove: skills.remove,
        };
      }),
    );
  const lock = path.join(root, ".skills-writer-lock");
  const interruptAfterRename = Effect.fnUntraced(function* <A, E>(
    destination: string,
    operation: (active: Effect.Success<ReturnType<typeof client>>) => Effect.Effect<A, E>,
  ) {
    const renamed = yield* Deferred.make<void>();
    const resume = yield* Deferred.make<void>();
    const active = yield* client(
      FileSystem.FileSystem.of({
        ...fs,
        rename: Effect.fnUntraced(function* (from, to) {
          yield* fs.rename(from, to);
          if (to === destination) {
            yield* Deferred.succeed(renamed, undefined);
            yield* Deferred.await(resume);
          }
        }),
      }),
    );
    const writer = yield* operation(active).pipe(Effect.forkChild);
    yield* Deferred.await(renamed);
    const interrupted = yield* Fiber.interrupt(writer).pipe(
      Effect.forkChild({ startImmediately: true }),
    );
    yield* Deferred.succeed(resume, undefined);
    yield* Fiber.join(interrupted);
    return {
      interrupted: Exit.hasInterrupts(yield* Fiber.await(writer)),
      locked: yield* fs.exists(lock),
    };
  });
  return { fs, paths, root, lock, client, interruptAfterRename };
});

const movedProject = Effect.gen(function* () {
  const { fs, paths, root, lock, client } = yield* writerFixture;
  const path = yield* Path.Path;
  const ready = yield* client(fs);
  yield* ready.register;
  yield* ready.add;
  const target = path.join(yield* fs.realPath(paths.fixtureRoot), "moved");
  yield* fs.rename(paths.projectRoot, target);
  const state = path.join(root, "skills-state.json");
  return { fs, paths, lock, client, ready, target, state, before: yield* fs.readFileString(state) };
});

layer(nodeCoreLayer)("registry and skill writers", (it) => {
  it.effect(
    "finishes a started registration on interruption without publishing the next skill",
    () =>
      Effect.gen(function* () {
        const { fs, paths, root, client, interruptAfterRename } = yield* writerFixture;
        const path = yield* Path.Path;
        yield* writeSkillFixture(paths.sourceRoot, "beta", { name: "beta", description: "Beta" });
        const result = yield* interruptAfterRename(
          path.join(root, "skills", "alpha"),
          ({ registry }) =>
            registry.register({ source: paths.sourceRoot, names: ["alpha", "beta"] }),
        );
        expect(result).toEqual({ interrupted: true, locked: false });
        const restarted = yield* client(fs);
        expect(yield* restarted.registry.list).toMatchObject([
          { state: "available", skill: { name: "alpha" } },
        ]);
      }),
  );

  it.effect("finishes a relocation interrupted after replacing the live reference", () =>
    Effect.gen(function* () {
      const { fs, paths, root, client, interruptAfterRename } = yield* writerFixture;
      const path = yield* Path.Path;
      yield* (yield* client(fs)).register;
      const relocated = path.join(paths.fixtureRoot, "other");
      yield* writeSkillFixture(relocated, "alpha", { name: "alpha", description: "New source" });
      const result = yield* interruptAfterRename(
        path.join(root, "skills", "alpha"),
        ({ registry }) =>
          registry.update({ names: ["alpha"], path: path.join(relocated, "alpha") }),
      );
      expect(result).toEqual({ interrupted: true, locked: false });
      const restarted = yield* client(fs);
      expect(yield* restarted.registry.catalog).toMatchObject([
        { name: "alpha", description: "New source" },
      ]);
    }),
  );

  it.effect("records ownership and usage after interruption of a newly installed copy", () =>
    Effect.gen(function* () {
      const { fs, paths, client, interruptAfterRename } = yield* writerFixture;
      const path = yield* Path.Path;
      yield* (yield* client(fs)).register;
      const installed = path.join(yield* fs.realPath(paths.localSkillsRoot), "alpha");
      const result = yield* interruptAfterRename(installed, ({ add }) => add);
      expect(result).toEqual({ interrupted: true, locked: false });
      const restarted = yield* client(fs);
      expect((yield* restarted.list({})).entries).toMatchObject([
        { name: "alpha", mode: "copy", state: "current" },
      ]);
      expect(yield* restarted.registry.list).toMatchObject([
        { state: "available", knownCopies: 1 },
      ]);
    }),
  );

  it.effect(
    "finishes removing usage and the retained copy after interruption of a manifest save",
    () =>
      Effect.gen(function* () {
        const { fs, paths, client, interruptAfterRename } = yield* writerFixture;
        const initial = yield* client(fs);
        yield* initial.register;
        yield* initial.add;
        const result = yield* interruptAfterRename(
          yield* fs.realPath(paths.lockfilePath),
          ({ remove }) => remove({ names: ["alpha"] }),
        );
        expect(result).toEqual({ interrupted: true, locked: false });
        const restarted = yield* client(fs);
        expect((yield* restarted.list({})).entries).toEqual([]);
        expect(yield* restarted.registry.list).toMatchObject([
          { state: "available", knownCopies: 0 },
        ]);
        expect(yield* fs.readDirectory(paths.localSkillsRoot)).toEqual([]);
      }),
  );

  it.effect("keeps a pending move save under the lock until the rename and readback finish", () =>
    Effect.gen(function* () {
      const { fs, paths, client, target, state, lock } = yield* movedProject;
      yield* writeSkillFixture(paths.sourceRoot, "beta", { name: "beta", description: "Beta" });
      const pending = yield* Deferred.make<string>();
      const reply = yield* Deferred.make<void, PlatformError.PlatformError>();
      const verified = yield* Deferred.make<void>();
      const mover = yield* client(
        FileSystem.FileSystem.of({
          ...fs,
          rename: (from, to) =>
            to === state
              ? Deferred.succeed(pending, from).pipe(Effect.andThen(Deferred.await(reply)))
              : fs.rename(from, to),
          readFileString: Effect.fnUntraced(function* (file, encoding) {
            const content = yield* fs.readFileString(file, encoding);
            if (file === state && (yield* Deferred.isDone(reply)) && (yield* fs.exists(lock))) {
              yield* Deferred.succeed(verified, undefined);
            }
            return content;
          }),
        }),
      );
      const writer = yield* mover.list({ target }).pipe(Effect.forkChild);
      const temporary = yield* Deferred.await(pending);
      const interrupted = yield* Fiber.interrupt(writer).pipe(
        Effect.forkChild({ startImmediately: true }),
      );
      const competitor = yield* client(fs);
      const input = { source: paths.sourceRoot, names: ["beta"] };
      const waiting = yield* Deferred.make<void>();
      const retry = yield* Deferred.make<void>();
      const clock = yield* TestClock.make();
      const attempt = yield* competitor.registry.register(input).pipe(
        Effect.provideService(Clock.Clock, {
          ...clock,
          sleep: () =>
            Deferred.succeed(waiting, undefined).pipe(Effect.andThen(Deferred.await(retry))),
        }),
        Effect.ensuring(Deferred.succeed(waiting, undefined)),
        Effect.forkChild,
      );
      yield* Deferred.await(waiting);
      // The operating system can still apply an already submitted rename after cancellation.
      yield* Deferred.complete(reply, fs.rename(temporary, state));
      yield* Fiber.join(interrupted);
      yield* Deferred.succeed(retry, undefined);
      const failure = yield* Fiber.join(attempt).pipe(Effect.flip);
      expect(failure.reason).toContain("Registry changed");
      expect(Exit.hasInterrupts(yield* Fiber.await(writer))).toBe(true);
      expect(yield* Deferred.isDone(verified)).toBe(true);
      expect(yield* fs.exists(lock)).toBe(false);
      yield* competitor.registry.register(input);
      const restarted = yield* client(fs);
      expect((yield* restarted.list({ target })).reconciled).toBe(false);
      expect((yield* restarted.registry.catalog).map((skill) => skill.name)).toEqual([
        "alpha",
        "beta",
      ]);
    }),
  );

  it.effect("releases a lock acquired at the deadline without registering and allows a retry", () =>
    Effect.gen(function* () {
      const { fs, root, lock, client } = yield* writerFixture;
      const delayed = (wait: number) =>
        FileSystem.FileSystem.of({
          ...fs,
          makeDirectory: (directory, options) => {
            const create = fs.makeDirectory(directory, options);
            return directory === lock
              ? create.pipe(Effect.andThen(TestClock.adjust(wait)))
              : create;
          },
          // A writer admitted just in time can still finish publication after five seconds.
          rename: (from, to) =>
            TestClock.adjust("2 millis").pipe(Effect.andThen(fs.rename(from, to))),
        });
      const late = yield* client(delayed(5000));
      const failure = yield* Effect.flip(late.register);
      expect(failure._tag).toBe("RegistryError");
      expect(failure.reason).toContain("five seconds");
      expect(yield* fs.readDirectory(root)).toEqual([]);
      const inTime = yield* client(delayed(4999));
      expect(yield* inTime.register).toEqual([{ name: "alpha", status: "registered" }]);
      expect(yield* fs.exists(lock)).toBe(false);
    }),
  );

  it.effect("retains a foreign owner when lock setup finishes late", () =>
    Effect.gen(function* () {
      const { fs, root, lock, client } = yield* writerFixture;
      const path = yield* Path.Path;
      const owner = path.join(lock, "owner");
      const replaced = FileSystem.FileSystem.of({
        ...fs,
        writeFileString: Effect.fnUntraced(function* (file, content, options) {
          yield* fs.writeFileString(file, content, options);
          if (file === owner) {
            yield* fs.writeFileString(owner, "foreign");
            yield* TestClock.adjust("5 seconds");
          }
        }),
      });
      const { register } = yield* client(replaced);
      const failure = yield* Effect.flip(register);
      expect(failure._tag).toBe("RegistryError");
      expect(failure.reason).toContain("five seconds");
      expect(failure.reason).toContain("Manual inspection");
      expect(yield* fs.readFileString(owner)).toBe("foreign");
      expect(yield* fs.readDirectory(root)).toEqual([path.basename(lock)]);
    }),
  );

  it.effect(
    "inspects without acquiring the writer and refuses a move if the old location returns",
    () =>
      Effect.gen(function* () {
        const { fs, paths, lock, client, target, state, before } = yield* movedProject;
        const { list } = yield* client(
          FileSystem.FileSystem.of({
            ...fs,
            makeDirectory: Effect.fnUntraced(function* (directory, options) {
              yield* fs.makeDirectory(directory, options);
              if (directory === lock) {
                yield* fs.makeDirectory(paths.projectRoot);
              }
            }),
          }),
        );
        const discovered = yield* list({ target, locationPolicy: "read-only" });
        expect(discovered.reconciled).toBe(false);
        expect(discovered.entries.map((entry) => entry.name)).toEqual(["alpha"]);
        expect(yield* fs.exists(paths.projectRoot)).toBe(false);

        const conflict = yield* Effect.flip(list({ target }));
        expect(conflict.message).toContain("Duplicate target ID");
        expect(yield* fs.readFileString(state)).toBe(before);
        expect(yield* fs.exists(lock)).toBe(false);
      }),
  );

  it.effect("does not record a move if listing the project fails", () =>
    Effect.gen(function* () {
      const { fs, client, ready, target, state, before } = yield* movedProject;
      const path = yield* Path.Path;
      const unreadable = yield* client(
        FileSystem.FileSystem.of({
          ...fs,
          readDirectory: (directory, options) =>
            directory === path.join(target, ".agents", "skills")
              ? Effect.fail(
                  PlatformError.systemError({
                    _tag: "PermissionDenied",
                    module: "FileSystem",
                    method: "readDirectory",
                    pathOrDescriptor: directory,
                  }),
                )
              : fs.readDirectory(directory, options),
        }),
      );
      expect((yield* Effect.flip(unreadable.list({ target })))._tag).toBe("RegistryError");
      expect(yield* fs.readFileString(state)).toBe(before);
      expect((yield* ready.list({ target })).reconciled).toBe(true);
    }),
  );

  it.effect("does not retry a skill copy after a late wakeup with a rolled-back wall clock", () =>
    Effect.gen(function* () {
      const { fs, paths, root, lock, client } = yield* writerFixture;
      const path = yield* Path.Path;
      const ready = yield* client(fs);
      yield* ready.register;
      const state = path.join(root, "skills-state.json");
      const before = yield* fs.readFileString(state);
      yield* fs.writeFileString(lock, "occupied");
      const clock = yield* TestClock.make();
      const storage = FileSystem.FileSystem.of({
        ...fs,
        makeDirectory: Effect.fnUntraced(function* (directory, options) {
          yield* fs.makeDirectory(directory, options);
          if (directory === lock) {
            expect.fail("Acquired a free writer lock after the deadline");
          }
        }),
      });
      const { add } = yield* client(storage);
      const failure = yield* add.pipe(
        Effect.provideService(Clock.Clock, {
          ...clock,
          sleep: () =>
            fs
              .remove(lock)
              .pipe(
                Effect.orDie,
                Effect.andThen(clock.adjust("5001 millis")),
                Effect.andThen(clock.setTime(0)),
              ),
        }),
        Effect.flip,
      );
      expect(failure._tag).toBe("RegistryError");
      expect(failure.reason).toContain("five seconds");
      expect(yield* fs.readFileString(state)).toBe(before);
      expect(yield* fs.exists(paths.lockfilePath)).toBe(false);
      expect(yield* fs.readDirectory(paths.localSkillsRoot)).toEqual([]);
      expect((yield* ready.add).outcomes).toEqual([
        { name: "alpha", mode: "copy", status: "added" },
      ]);
    }),
  );
});
