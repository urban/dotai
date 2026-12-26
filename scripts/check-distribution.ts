/** Install packed release artifacts outside the workspace and verify their public boundaries. */
import { stripVTControlCharacters } from "node:util";
import { NodeCrypto, NodeRuntime, NodeServices } from "@effect/platform-node";
import { Base64 } from "effect/encoding";
import { Digest } from "effect/crypto";
import { Effect, FileSystem, ManagedRuntime, Layer, Path, Schema, Stream } from "effect";
import { ChildProcess, ChildProcessSpawner } from "effect/process";
import { packageOutput, retainRelease } from "./package-output.ts";

class DistributionCheckFailed extends Schema.TaggedError<
  DistributionCheckFailed,
  { readonly brand: unique symbol }
>()("DistributionCheckFailed", { reason: Schema.String }) {
  override get message(): string {
    return this.reason;
  }
}

const Package = Schema.Struct({
  name: Schema.String,
  version: Schema.String,
  dependencies: Schema.optionalKey(Schema.Record(Schema.String, Schema.String)),
});
const packageJson = Schema.fromJsonString(Package);
const consumerJson = Schema.fromJsonString(
  Schema.Struct({
    name: Schema.String,
    private: Schema.Boolean,
    type: Schema.String,
    dependencies: Schema.Record(Schema.String, Schema.String),
  }),
);

const artifactOptions = Schema.decodeUnknownSync(
  Schema.Union([Schema.Tuple([]), Schema.Tuple([Schema.Literal("--out-dir"), Schema.String])]),
)(process.argv.slice(2));
const publishPlanJson = Schema.fromJsonString(
  Schema.Struct({
    version: Schema.Literal(1),
    plan: Schema.Struct({
      kind: Schema.Literal("publish"),
      name: Schema.String,
      version: Schema.String,
      access: Schema.Literals(["public", "restricted"]),
      tag: Schema.Literal("latest"),
      tarball: Schema.Struct({ path: Schema.String, integrity: Schema.String }),
    }).pipe(Schema.Array, Schema.Array),
  }),
);

const expectOutput = (output: string, expected: string) =>
  output.includes(expected)
    ? Effect.void
    : DistributionCheckFailed.make({
        reason: `Expected output ${JSON.stringify(expected)} in:\n${output}`,
      });

const main = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const digest = yield* Digest.Digest;
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
  const root = yield* path.fromFileUrl(new URL("../", import.meta.url));
  const isolated = yield* fs.realPath(
    yield* fs.makeTempDirectoryScoped({ prefix: "dotai-distribution-" }),
  );
  const artifacts = path.join(isolated, "artifacts");
  const consumer = path.join(isolated, "consumer");
  yield* fs.makeDirectory(artifacts);

  const run = Effect.fn("DistributionCheck.run")(function* (
    cwd: string,
    executable: string,
    args: ReadonlyArray<string>,
    options?: {
      readonly expectedExit?: number;
      readonly expectedStdout?: string;
      readonly home?: string;
      readonly isolatedEnv?: Readonly<Record<string, string>>;
    },
  ) {
    const child = yield* spawner.spawn(
      ChildProcess.make(executable, args, {
        cwd,
        stdin: "ignore",
        stdout: "pipe",
        stderr: "pipe",
        env: {
          TMPDIR: isolated,
          ...(options?.home === undefined ? undefined : { HOME: options.home }),
          ...options?.isolatedEnv,
        },
        extendEnv: options?.isolatedEnv === undefined,
      }),
    );
    const result = yield* Effect.all(
      {
        code: child.exitCode,
        output: child.stdout.pipe(Stream.decodeText(), Stream.mkString),
        error: child.stderr.pipe(Stream.decodeText(), Stream.mkString),
      },
      { concurrency: "unbounded" },
    );
    if (result.code !== (options?.expectedExit ?? 0)) {
      return yield* DistributionCheckFailed.make({
        reason: `${executable} ${args.join(" ")} exited ${result.code}:\n${result.output}${result.error}`,
      });
    }
    if (
      options?.expectedStdout !== undefined &&
      (stripVTControlCharacters(result.output) !== options.expectedStdout || result.error !== "")
    ) {
      return yield* DistributionCheckFailed.make({
        reason: `Expected "${options.expectedStdout.trimEnd()}" on stdout and empty stderr from ${executable} ${args.join(" ")}.\nstdout: ${result.output}\nstderr: ${result.error}`,
      });
    }
    return result.output + result.error;
  });

  const pack = Effect.fn("DistributionCheck.pack")(function* (name: "core" | "cli") {
    const filename = path.join(artifacts, `${name}.tgz`);
    const project = path.join(root, "packages", name);
    const output = yield* packageOutput(project);
    // Even a clean checkout should exercise leftover pairs and unpaired files.
    const stale = yield* fs.makeTempDirectoryScoped({ directory: output, prefix: "old outputs-" });
    for (const file of ["removed.js", "removed.d.ts", "script.js", "types.d.ts"]) {
      yield* fs.writeFileString(path.join(stale, file), "// old output\n");
    }
    const ignore = path.join(stale, name === "core" ? ".npmignore" : ".gitignore");
    yield* fs.writeFileString(ignore, "*\n");
    yield* expectOutput(
      yield* run(project, "pnpm", ["pack", "--dry-run"], { expectedExit: 1 }),
      "nested ignore file",
    );
    if ((yield* fs.readFileString(ignore)) !== "*\n") {
      return yield* DistributionCheckFailed.make({ reason: `Pack changed ${ignore}` });
    }
    yield* fs.remove(ignore);
    yield* run(project, "pnpm", ["pack", "--out", filename, "--silent"]);
    const files = (yield* run(isolated, "tar", ["-tf", filename])).trim().split("\n");
    if (
      !files.includes("package/dist/index.js") ||
      !files.includes("package/dist/index.d.ts") ||
      files.some(
        (file) =>
          file.startsWith("package/src/") ||
          file.startsWith("package/test/") ||
          file.endsWith(".tsbuildinfo"),
      )
    ) {
      return yield* DistributionCheckFailed.make({
        reason: `${name} must ship compiled ESM and declarations only`,
      });
    }
    // Compare the archive to a fresh emit, including modules the consumer never imports.
    const clean = path.join(isolated, name);
    yield* fs.makeDirectory(clean);
    yield* run(root, process.execPath, [
      path.join(root, "node_modules/typescript/bin/tsc"),
      "-p",
      project,
      "--outDir",
      path.join(clean, "dist"),
      "--tsBuildInfoFile",
      path.join(clean, "tsconfig.tsbuildinfo"),
    ]);
    yield* run(clean, "tar", ["-xf", filename, "package/dist"]);
    yield* run(clean, "diff", ["-qr", "dist", "package/dist"]);
    return filename;
  }, Effect.scoped);
  const coreArchive = yield* pack("core");
  const cliArchive = yield* pack("cli");
  const core = yield* Schema.decodeEffect(packageJson)(
    yield* run(isolated, "tar", ["-xOf", coreArchive, "package/package.json"]),
  );
  const cli = yield* Schema.decodeEffect(packageJson)(
    yield* run(isolated, "tar", ["-xOf", cliArchive, "package/package.json"]),
  );
  if (
    core.name !== "@urban/dotai-core" ||
    cli.name !== "@urban/dotai" ||
    core.version !== cli.version ||
    cli.dependencies?.[core.name] !== core.version
  ) {
    return yield* DistributionCheckFailed.make({
      reason: "CLI and core must ship matching versions with a concrete core dependency",
    });
  }
  for (const manifest of [core, cli]) {
    if (
      Object.values(manifest.dependencies ?? {}).some((version) =>
        /^(workspace|catalog|file|link):/u.test(version),
      )
    ) {
      return yield* DistributionCheckFailed.make({
        reason: `${manifest.name} has an unresolved local dependency`,
      });
    }
  }
  const platformVersion = cli.dependencies?.["@effect/platform-node"];
  const effectVersion = core.dependencies?.["effect"];
  const nodeTypes = yield* Schema.decodeEffect(packageJson)(
    yield* fs.readFileString(path.join(root, "node_modules/@types/node/package.json")),
  );
  if (
    effectVersion === undefined ||
    platformVersion !== effectVersion ||
    cli.dependencies?.["effect"] !== effectVersion
  ) {
    return yield* DistributionCheckFailed.make({
      reason: "Expected matching Effect and Node platform dependencies",
    });
  }

  const verifyConsumer = Effect.fn("DistributionCheck.verifyConsumer")(function* <A, E, R>(
    directory: string,
    name: "core" | "cli",
    fixture: string,
    exercise: Effect.Effect<A, E, R>,
  ) {
    const isCore = name === "core";
    const dependency = isCore ? core.name : cli.name;
    yield* fs.makeDirectory(directory, { recursive: true });
    yield* fs.writeFileString(
      path.join(directory, "package.json"),
      yield* Schema.encodeEffect(consumerJson)({
        name: `dotai-isolated-${name}`,
        private: true,
        type: "module",
        dependencies: {
          [dependency]: `file:../artifacts/${name}.tgz`,
          "@types/node": nodeTypes.version,
          ...(isCore
            ? { "@effect/platform-node": platformVersion, effect: effectVersion }
            : undefined),
        },
      }),
    );
    // Resolve just the unpublished core dependency from the verified local archive.
    if (!isCore) {
      yield* fs.writeFileString(
        path.join(directory, "pnpm-workspace.yaml"),
        'overrides:\n  "@urban/dotai-core": "file:../artifacts/core.tgz"\n',
      );
    }
    yield* run(directory, "pnpm", ["install", "--prefer-offline", "--ignore-scripts"]);
    const installed = yield* fs.realPath(path.join(directory, "node_modules", dependency));
    if (!installed.startsWith(`${isolated}${path.sep}`)) {
      return yield* DistributionCheckFailed.make({
        reason: "Installed packages must not resolve to workspace symlinks",
      });
    }
    yield* fs.copyFile(path.join(root, fixture), path.join(directory, "consumer.ts"));
    const compilerArgs = [
      "--target",
      "ES2024",
      "--module",
      "NodeNext",
      "--strict",
      "--types",
      "node",
      "--skipLibCheck",
      "false",
      "--pretty",
      "false",
      "consumer.ts",
    ];
    const tsrsArgs = [
      path.join(root, "node_modules/tsrs/bin/tsrs"),
      "--noEmit",
      "--fast",
      ...compilerArgs,
    ];
    yield* run(directory, process.execPath, [
      path.join(root, "node_modules/typescript/bin/tsc"),
      ...compilerArgs,
    ]);
    yield* run(directory, process.execPath, tsrsArgs);
    const result = yield* exercise;

    // Hide only the disposable install's declaration. Reuse the emitted JS unchanged.
    const entry = path.join(installed, "dist/index.d.ts");
    const backup = path.join(directory, "index.d.ts.bak");
    yield* Effect.acquireUseRelease(
      fs.rename(entry, backup),
      () =>
        Effect.gen(function* () {
          yield* exercise;
          const diagnostics = yield* run(directory, process.execPath, tsrsArgs, {
            expectedExit: 2,
          });
          const errors = diagnostics.split("\n").filter((line) => line.includes("error TS"));
          if (
            errors.length === 0 ||
            !errors.every(
              (line) =>
                line.startsWith("consumer.ts(") &&
                line.includes(
                  `error TS7016: Could not find a declaration file for module '${dependency}'.`,
                ),
            )
          ) {
            return yield* DistributionCheckFailed.make({
              reason: `Expected only TS7016 for ${dependency} without its entry declaration:\n${diagnostics}`,
            });
          }
        }),
      () => fs.rename(backup, entry).pipe(Effect.orDie),
    );
    yield* Effect.log(
      `${dependency} passed TSRS. Without index.d.ts, JavaScript ran and TSRS reported TS7016.`,
    );
    return result;
  });
  const exerciseCore = Effect.gen(function* () {
    // Each invocation registers a skill and initializes a repository in a fresh home.
    const data = yield* fs.makeTempDirectoryScoped({ directory: consumer });
    const project = path.join(data, "project");
    const home = path.join(data, "home");
    const source = path.join(data, "source");
    yield* Effect.forEach([project, home, source], (directory) => fs.makeDirectory(directory));
    yield* expectOutput(
      yield* run(consumer, process.execPath, ["consumer.js", project, home, source]),
      "public core consumer passed",
    );
    return source;
  });
  const source = yield* verifyConsumer(
    consumer,
    "core",
    "scripts/fixtures/core-consumer.ts",
    exerciseCore,
  );

  const cliConsumer = path.join(isolated, "cli-consumer");
  yield* verifyConsumer(
    cliConsumer,
    "cli",
    "packages/cli/test/fixtures/cli-consumer.ts",
    run(cliConsumer, process.execPath, ["consumer.js"]),
  );
  const cliProject = path.join(cliConsumer, "project");
  const cliHome = path.join(cliConsumer, "home");
  yield* fs.makeDirectory(cliProject);
  yield* fs.makeDirectory(cliHome);
  const dotai = path.join(cliConsumer, "node_modules/.bin/dotai");
  const runCli = (args: ReadonlyArray<string>, expectedExit = 0) =>
    run(cliProject, dotai, args, { home: cliHome, expectedExit });
  yield* run(cliProject, dotai, ["--version"], {
    home: cliHome,
    expectedStdout: `dotai v${cli.version}\n`,
  });
  yield* expectOutput(yield* runCli(["--help"]), "registry");
  yield* expectOutput(yield* runCli(["registry", "discover", source]), "alpha");
  yield* expectOutput(
    yield* runCli(["registry", "register", source, "alpha", "--non-interactive"]),
    "alpha",
  );
  yield* expectOutput(
    yield* runCli(["skills", "add", "alpha", "--copy", "--non-interactive"]),
    "alpha",
  );
  yield* expectOutput(yield* runCli(["skills", "list"]), "alpha");
  yield* runCli(["skills", "add", "unknown", "--non-interactive"], 2);
  yield* runCli(["context", "status"]);
  yield* runCli(["skills", "remove", "alpha", "--non-interactive"]);
  yield* runCli(["registry", "unregister", "alpha", "--non-interactive"]);
  yield* expectOutput(yield* runCli(["repos", "init"]), "✓ ~/.dotai/repos    Created");
  yield* expectOutput(yield* runCli(["repos", "list"]), "REPOSITORIES  0");
  const config = yield* Schema.decodeEffect(
    Schema.fromJsonString(Schema.Struct({ access: Schema.Literals(["public", "restricted"]) })),
  )(yield* fs.readFileString(path.join(root, ".changeset/config.json")));
  const coreIntegrity = Base64.encode(
    yield* digest.digest(Digest.sha256, yield* fs.readFile(coreArchive)),
  );
  const cliIntegrity = Base64.encode(
    yield* digest.digest(Digest.sha256, yield* fs.readFile(cliArchive)),
  );
  const plan = yield* Schema.encodeEffect(publishPlanJson)({
    version: 1,
    plan: [
      [
        {
          kind: "publish",
          name: core.name,
          version: core.version,
          access: config.access,
          tag: "latest",
          tarball: { path: "core.tgz", integrity: `sha256-${coreIntegrity}` },
        },
      ],
      [
        {
          kind: "publish",
          name: cli.name,
          version: cli.version,
          access: config.access,
          tag: "latest",
          tarball: { path: "cli.tgz", integrity: `sha256-${cliIntegrity}` },
        },
      ],
    ],
  });
  yield* fs.writeFileString(path.join(artifacts, "publish-plan.json"), plan);
  const probeBin = path.join(isolated, "probe-bin");
  const probeLog = path.join(isolated, "publish-probe.txt");
  yield* fs.makeDirectory(probeBin);
  // Changesets selects a publisher from the workspace. Give it no real package
  // managers, Git, inherited credentials, user config, or network permissions.
  const publisher = path.join(probeBin, "pnpm");
  yield* fs.copyFile(path.join(root, "scripts/fixtures/publish-probe.sh"), publisher);
  yield* fs.chmod(publisher, 0o755);
  const changeset = yield* path.fromFileUrl(new URL(import.meta.resolve("@changesets/cli/bin.js")));
  yield* run(
    root,
    process.execPath,
    [
      "--permission",
      "--allow-fs-read=*",
      "--allow-child-process",
      changeset,
      "publish",
      "--from-pack-dir",
      artifacts,
      "--no-git-tag",
    ],
    {
      home: isolated,
      isolatedEnv: {
        PATH: probeBin,
        DOTAI_PNPM_VERSION: (yield* run(root, "pnpm", ["--version"])).trim(),
        DOTAI_PUBLISH_PROBE: probeLog,
      },
    },
  );
  const publishedPaths = yield* fs.readFileString(probeLog);
  if (publishedPaths !== `${coreArchive}\n${cliArchive}\n`) {
    return yield* DistributionCheckFailed.make({
      reason: "Changesets must hand off exactly the verified core and CLI tarballs in order",
    });
  }
  // Refusing a linked plan must protect its target and both earlier archive destinations.
  const prior = path.join(isolated, "previous-release");
  const target = path.join(isolated, "unrelated");
  yield* retainRelease(artifacts, prior);
  yield* fs.remove(path.join(prior, "publish-plan.json"));
  yield* fs.writeFileString(target, "untouched");
  yield* fs.writeFileString(path.join(prior, "core.tgz"), "previous");
  yield* fs.writeFileString(path.join(prior, "cli.tgz"), "previous");
  yield* fs.symlink(target, path.join(prior, "publish-plan.json"));
  const refusal = yield* Effect.exit(retainRelease(artifacts, prior));
  if (
    refusal._tag !== "Failure" ||
    (yield* fs.readFileString(target)) !== "untouched" ||
    (yield* fs.readFileString(path.join(prior, "core.tgz"))) !== "previous" ||
    (yield* fs.readFileString(path.join(prior, "cli.tgz"))) !== "previous"
  ) {
    return yield* DistributionCheckFailed.make({
      reason: "A linked release destination must block all artifact writes",
    });
  }
  if (artifactOptions.length === 2) {
    const output = path.resolve(root, artifactOptions[1]);
    if (output === root || output === isolated || output === artifacts) {
      return yield* DistributionCheckFailed.make({
        reason: "Choose a separate release artifact directory",
      });
    }
    yield* retainRelease(artifacts, output);
    yield* Effect.log(`Verified release artifacts written to ${output}`);
  }
  yield* Effect.log(
    "Distribution checks passed: clean compiler output, concrete packed manifests, isolated public consumer/typecheck, private export rejection, installed CLI workflows, and Changesets artifact handoff (isolated pnpm probe; no publication or git tags).",
  );
}).pipe(Effect.scoped);

const runtime = ManagedRuntime.make(Layer.mergeAll(NodeServices.layer, NodeCrypto.layerDigest));
NodeRuntime.runMain(
  runtime.contextEffect.pipe(
    Effect.flatMap((context) => Effect.provideContext(main, context)),
    Effect.ensuring(runtime.disposeEffect),
  ),
);
