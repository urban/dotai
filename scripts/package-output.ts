/** Keep builds and verified release artifacts on regular, unlinked output paths. */
import assert from "node:assert/strict";
import { Effect, FileSystem, Option, Path } from "effect";

const requireOutputFile = (entry: string, stat: FileSystem.File.Info) => {
  assert.ok(
    stat.type === "File" && Option.contains(stat.nlink, 1n),
    `Refusing to write a linked or special output: ${entry}`,
  );
};

export const packageOutput = Effect.fnUntraced(function* (project: string) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  assert.equal(yield* fs.realPath(project), project, "Expected a local workspace package");
  const output = path.join(project, "dist");
  yield* fs.makeDirectory(output, { recursive: true });
  const pending = [output];
  for (const entry of pending) {
    // Nested pnpm ignore rules can override the compiler's include list.
    if (path.dirname(entry) !== output && /^\.(?:npm|git)ignore$/iu.test(path.basename(entry))) {
      assert.fail(`Refusing to pack with a nested ignore file: ${entry}`);
    }
    const stat = yield* fs.lstat(entry);
    if (stat.type === "Directory") {
      pending.push(...(yield* fs.readDirectory(entry)).map((name) => path.join(entry, name)));
    } else {
      requireOutputFile(entry, stat);
    }
  }
  return output;
});

export const retainRelease = Effect.fnUntraced(function* (artifacts: string, output: string) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const inspect = (entry: string) =>
    fs.lstat(entry).pipe(
      Effect.catchIf(
        (error) => error.reason._tag === "NotFound",
        () => Effect.undefined,
      ),
    );

  // A recursive mkdir could create missing directories through a linked ancestor.
  let directory = path.parse(output).root;
  for (const segment of output.slice(directory.length).split(path.sep)) {
    directory = path.join(directory, segment);
    const stat = yield* inspect(directory);
    if (stat === undefined) {
      yield* fs.makeDirectory(directory);
    } else {
      assert.equal(stat.type, "Directory", `Expected a real directory: ${directory}`);
    }
  }

  const names = ["core.tgz", "cli.tgz", "publish-plan.json"];
  for (const name of names) {
    const entry = path.join(output, name);
    const stat = yield* inspect(entry);
    if (stat !== undefined) {
      requireOutputFile(entry, stat);
    }
  }

  // Validate the entire set before replacing anything. Never write through a final link.
  const staged = yield* fs.makeTempDirectoryScoped({ directory: output, prefix: "dotai-release-" });
  for (const name of names) {
    yield* fs.copyFile(path.join(artifacts, name), path.join(staged, name));
  }
  for (const name of names) {
    yield* fs.rename(path.join(staged, name), path.join(output, name));
  }
}, Effect.scoped);
