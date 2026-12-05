/** Install packed release artifacts outside the workspace and verify their public boundaries. */
import * as BunCrypto from "@effect/platform-bun/BunCrypto";
import { Base64 } from "effect/encoding";
import { Digest } from "effect/crypto";
import * as BunRuntime from "@effect/platform-bun/BunRuntime";
import * as BunServices from "@effect/platform-bun/BunServices";
import { Config, Effect, FileSystem, ManagedRuntime, Layer, Path, Schema, Stream } from "effect";
import { ChildProcess, ChildProcessSpawner } from "effect/process";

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
    overrides: Schema.Record(Schema.String, Schema.String),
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

const main = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const digest = yield* Digest.Digest;
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
  const root = yield* path.fromFileUrl(new URL("../", import.meta.url));
  const isolated = yield* fs.makeTempDirectoryScoped({ prefix: "dotai-distribution-" });
  const artifacts = path.join(isolated, "artifacts");
  const consumer = path.join(isolated, "consumer");
  yield* fs.makeDirectory(artifacts);
  yield* fs.makeDirectory(consumer);

  const run = Effect.fn("DistributionCheck.run")(function* (
    cwd: string,
    executable: string,
    args: ReadonlyArray<string>,
    options?: {
      readonly expectedExit?: number;
      readonly home?: string;
      readonly env?: Readonly<Record<string, string>>;
    },
  ) {
    const child = yield* spawner.spawn(
      ChildProcess.make(executable, args, {
        cwd,
        stdin: "ignore",
        stdout: "pipe",
        stderr: "pipe",
        env: {
          BUN_TMPDIR: isolated,
          ...(options?.home === undefined ? {} : { HOME: options.home }),
          ...options?.env,
        },
        extendEnv: true,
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
    return result.output + result.error;
  });
  const expectOutput = (output: string, expected: string) =>
    output.includes(expected)
      ? Effect.void
      : DistributionCheckFailed.make({
          reason: `Expected output ${JSON.stringify(expected)} in:\n${output}`,
        });

  const archives: Record<string, string> = {};
  for (const name of ["core", "cli"]) {
    const filename = path.join(artifacts, `${name}.tgz`);
    yield* run(path.join(root, "packages", name), "bun", [
      "pm",
      "pack",
      "--filename",
      filename,
      "--quiet",
    ]);
    archives[name] = filename;
  }
  const coreArchive = archives["core"];
  const cliArchive = archives["cli"];
  if (coreArchive === undefined || cliArchive === undefined) {
    return yield* DistributionCheckFailed.make({ reason: "Expected both release archives" });
  }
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
  const platformVersion = cli.dependencies?.["@effect/platform-bun"];
  const effectVersion = core.dependencies?.["effect"];
  const sharedPlatformVersion = cli.dependencies?.["@effect/platform-node-shared"];
  const nodeTypes = yield* Schema.decodeEffect(packageJson)(
    yield* fs.readFileString(path.join(root, "node_modules/@types/node/package.json")),
  );
  if (
    platformVersion === undefined ||
    effectVersion === undefined ||
    sharedPlatformVersion !== platformVersion
  ) {
    return yield* DistributionCheckFailed.make({
      reason: "Expected explicit Effect/platform dependencies",
    });
  }
  yield* fs.writeFileString(
    path.join(consumer, "package.json"),
    yield* Schema.encodeEffect(consumerJson)({
      name: "dotai-isolated-consumer",
      private: true,
      type: "module",
      overrides: { "@urban/dotai-core": `file:${coreArchive}` },
      dependencies: {
        "@urban/dotai-core": `file:${coreArchive}`,
        "@effect/platform-bun": platformVersion,
        "@effect/platform-node-shared": sharedPlatformVersion,
        "@types/node": nodeTypes.version,
        effect: effectVersion,
      },
    }),
  );
  yield* run(consumer, "bun", ["install", "--offline", "--ignore-scripts"]);
  const isolatedRoot = yield* fs.realPath(isolated);
  const installedCore = yield* fs.realPath(path.join(consumer, "node_modules/@urban/dotai-core"));
  if (!installedCore.startsWith(`${isolatedRoot}${path.sep}`)) {
    return yield* DistributionCheckFailed.make({
      reason: "Installed packages must not resolve to workspace symlinks",
    });
  }
  yield* fs.copyFile(
    path.join(root, "scripts/fixtures/core-consumer.ts"),
    path.join(consumer, "consumer.ts"),
  );
  yield* fs.writeFileString(
    path.join(consumer, "tsconfig.json"),
    `{
    "compilerOptions": {
      "target": "ESNext", "module": "Preserve", "moduleResolution": "Bundler",
      "strict": true, "noEmit": true, "skipLibCheck": false, "types": ["node"]
    },
    "include": ["consumer.ts"]
  }\n`,
  );
  yield* run(consumer, "bun", [
    path.join(root, "node_modules/typescript/bin/tsc"),
    "-p",
    "tsconfig.json",
  ]);
  const project = path.join(consumer, "project");
  const home = path.join(consumer, "home");
  const source = path.join(consumer, "source");
  yield* Effect.forEach([project, home, source], (directory) => fs.makeDirectory(directory));
  yield* expectOutput(
    yield* run(consumer, "bun", ["consumer.ts", project, home, source]),
    "public core consumer passed",
  );

  const cliConsumer = path.join(isolated, "cli-consumer");
  yield* fs.makeDirectory(cliConsumer);
  yield* fs.writeFileString(
    path.join(cliConsumer, "package.json"),
    yield* Schema.encodeEffect(consumerJson)({
      name: "dotai-isolated-cli",
      private: true,
      type: "module",
      overrides: { "@urban/dotai-core": `file:${coreArchive}` },
      dependencies: { "@urban/dotai": `file:${cliArchive}` },
    }),
  );
  yield* run(cliConsumer, "bun", ["install", "--offline", "--ignore-scripts"]);
  const installedCli = yield* fs.realPath(path.join(cliConsumer, "node_modules/@urban/dotai"));
  if (!installedCli.startsWith(`${isolatedRoot}${path.sep}`)) {
    return yield* DistributionCheckFailed.make({
      reason: "Installed CLI must not resolve to a workspace symlink",
    });
  }
  const cliProject = path.join(cliConsumer, "project");
  const cliHome = path.join(cliConsumer, "home");
  yield* fs.makeDirectory(cliProject);
  yield* fs.makeDirectory(cliHome);
  const dotai = path.join(cliConsumer, "node_modules/.bin/dotai");
  const runCli = (args: ReadonlyArray<string>, expectedExit = 0) =>
    run(cliProject, dotai, args, { home: cliHome, expectedExit });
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
  yield* expectOutput(yield* runCli(["repos", "init"]), "~/.dotai/repos created");
  yield* expectOutput(yield* runCli(["repos", "list"]), "no repos found");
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
  yield* fs.copyFile(
    path.join(root, "scripts/fixtures/publish-probe.sh"),
    path.join(probeBin, "npm"),
  );
  yield* fs.chmod(path.join(probeBin, "npm"), 0o755);
  const inheritedPath = yield* Config.String("PATH").pipe(Config.withDefault(""));
  yield* run(
    root,
    path.join(root, "node_modules/.bin/changeset"),
    ["publish", "--from-pack-dir", artifacts, "--no-git-tag"],
    {
      env: { PATH: `${probeBin}:${inheritedPath}`, DOTAI_PUBLISH_PROBE: probeLog },
    },
  );
  const publishArguments = yield* fs.readFileString(probeLog);
  yield* expectOutput(publishArguments, "core.tgz");
  yield* expectOutput(publishArguments, "cli.tgz");
  if (artifactOptions.length === 2) {
    const output = path.resolve(root, artifactOptions[1]);
    if (output === root || output === isolated || output === artifacts) {
      return yield* DistributionCheckFailed.make({
        reason: "Choose a separate release artifact directory",
      });
    }
    yield* fs.makeDirectory(output, { recursive: true });
    yield* fs.copyFile(coreArchive, path.join(output, "core.tgz"));
    yield* fs.copyFile(cliArchive, path.join(output, "cli.tgz"));
    yield* fs.writeFileString(path.join(output, "publish-plan.json"), plan);
    yield* Effect.log(`Verified release artifacts written to ${output}`);
  }
  yield* Effect.log(
    "Distribution checks passed: concrete packed manifests, isolated public consumer/typecheck, private export rejection, installed CLI workflows, and Changesets artifact handoff (local npm probe; no publication or git tags).",
  );
}).pipe(Effect.scoped);

const runtime = ManagedRuntime.make(Layer.mergeAll(BunServices.layer, BunCrypto.layerDigest));
BunRuntime.runMain(
  runtime.contextEffect.pipe(
    Effect.flatMap((context) => Effect.provideContext(main, context)),
    Effect.ensuring(runtime.disposeEffect),
  ),
);
