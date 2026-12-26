/** Run each command in a fresh process so later steps observe only persisted state. */
import assert from "node:assert/strict";
import { Effect, FileSystem, Path } from "effect";
import { capture } from "./check-process.ts";

const contextWrite = { Unset: ["ProjectContextState.apply"], Error: ["ProjectContextState.apply"] };
const linkWrite = { Unset: ["RepoLinkRegistry.save"], Error: [] };
const registryWrite = { Unset: ["RegistryStore.save"], Error: [] };
const activationWrite = { Unset: ["ActivationTarget.save", "RegistryStore.save"], Error: [] };
const expectedChildren = {
  "ProjectContext.status": {
    Unset: ["ProjectContextState.read"],
    Error: ["ProjectContextState.read"],
  },
  "ProjectContext.add": contextWrite,
  "ProjectContext.sync": contextWrite,
  "ProjectContext.remove": contextWrite,
  "Repos.init": { Unset: ["ReposDirectory.create"], Error: ["ReposDirectory.create"] },
  "Repos.add": { Unset: ["Git.clone"], Error: ["Git.pull"] },
  "Repos.update": { Unset: ["RepositoryUpdates.run"], Error: [] },
  "Repos.link": linkWrite,
  "Repos.unlink": linkWrite,
  "Repos.delete": linkWrite,
  "Registry.register": registryWrite,
  "Registry.update": registryWrite,
  "Registry.unregister": registryWrite,
  "Skills.list": { Unset: ["RegistryStore.save"], Error: ["RegistryStore.save"] },
  "Skills.add": { ...activationWrite, Error: ["ActivationTarget.save"] },
  "Skills.refresh": activationWrite,
  "Skills.remove": activationWrite,
  "Skills.removeAllTargets": activationWrite,
};
type Operation = keyof typeof expectedChildren;
interface ExpectedTrace {
  readonly operation: Operation;
  readonly status: "Unset" | "Error";
  readonly children: ReadonlyArray<string>;
}

const expectedTrace = (operation: Operation, status: ExpectedTrace["status"]): ExpectedTrace => ({
  operation,
  status,
  children: expectedChildren[operation][status],
});

const skill = "private-skill";
const unknown = "unknown-private";
const secrets = [
  "dotai-traces-",
  "PrivateProject",
  "PrivateMoved",
  ".dotai-write-",
  "PermissionDenied",
  "RejectedTarget",
  "PrivateSource",
  "PrivateContents",
  "PrivateDetails",
  "PrivateEdit",
  "PrivateUnrecorded",
  "PrivateToken",
  skill,
  unknown,
  "SKILL.md",
  "dotai-lock.json",
  "skills-state.json",
  "AGENTS.md",
  "project-skills.json",
  "dotai-context-",
  "PrivateUpstream",
  "PrivateOffline",
  "PrivateUpdate",
  "PrivateAuthor",
  "local@example.invalid",
  ".dotai/repos",
  "private-repo",
  "file://",
  "repo-links.json",
  "README.md",
];

export function checkPrivacy(text: string) {
  assert.ok(!secrets.some((secret) => text.includes(secret)), "Sensitive data reached telemetry");
  assert.ok(
    !/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}/iu.test(text),
    "A domain UUID reached telemetry",
  );
}

const localGit = {
  GIT_ALLOW_PROTOCOL: "file",
  GIT_CONFIG_NOSYSTEM: "1",
  GIT_TERMINAL_PROMPT: "0",
};

interface InvocationOptions {
  readonly nodeArgs?: ReadonlyArray<string>;
  readonly entry?: string;
  readonly cwd?: string;
}

const invoke = Effect.fnUntraced(function* (
  directory: string,
  path: string,
  args: ReadonlyArray<string>,
  settings: Readonly<Record<string, string>>,
  options?: InvocationOptions,
) {
  const paths = yield* Path.Path;
  const cli = yield* paths.fromFileUrl(
    new URL(options?.entry ?? "../packages/cli/dist/cli.js", import.meta.url),
  );
  return yield* capture(process.execPath, [...(options?.nodeArgs ?? []), cli, ...args], {
    cwd: options?.cwd ?? directory,
    env: {
      ...localGit,
      HOME: directory,
      PATH: path,
      OTEL_RESOURCE_ATTRIBUTES: "token=PrivateToken",
      ...settings,
    },
  });
});

export const checkOptIn = Effect.fnUntraced(function* (
  directory: string,
  path: string,
  port: number,
) {
  const args = ["context", "status", "."];
  const disabled = yield* invoke(directory, path, args, {
    OTEL_EXPORTER_OTLP_TRACES_ENDPOINT: `http://127.0.0.1:${port}/v1/traces`,
  });
  assert.equal(disabled.code, 0);
  assert.equal(disabled.stderr, "");
  assert.match(disabled.stdout, /PROJECT SKILLS {2}0/);
  const invalid = yield* invoke(directory, path, args, { DOTAI_MAPLE_PORT: "PrivateToken" });
  assert.equal(invalid.code, 2);
  assert.equal(invalid.stdout, "");
  assert.match(invalid.stderr, /^ERROR\n {2}DOTAI_MAPLE_PORT must be/);
  checkPrivacy(invalid.stderr);
});

const makeProject = Effect.fnUntraced(function* (directory: string) {
  const fs = yield* FileSystem.FileSystem;
  const paths = yield* Path.Path;
  const home = yield* fs.makeTempDirectoryScoped({ directory });
  const project = paths.join(home, "PrivateProject");
  const source = paths.join(home, "PrivateSource");
  const original = paths.join(source, skill, "SKILL.md");
  const contents = `---\nname: ${skill}\ndescription: PrivateDetails\n---\n\nPrivateContents\n`;
  const updated = contents + "PrivateContents updated\n";
  yield* fs.makeDirectory(project);
  yield* fs.writeFileString(paths.join(project, "AGENTS.md"), "PrivateContents\n");
  yield* fs.makeDirectory(paths.dirname(original), { recursive: true });
  yield* fs.writeFileString(original, contents);
  return { home, project, source, original, contents, updated };
});

const checkSkills = Effect.fnUntraced(function* (directory: string, path: string, port: number) {
  const fs = yield* FileSystem.FileSystem;
  const paths = yield* Path.Path;
  const { home, project, source, original, updated } = yield* makeProject(directory);
  const installed = paths.join(project, ".agents", "skills", skill);
  const copy = paths.join(installed, "SKILL.md");
  const backup = paths.join(home, "PrivateEdit");
  const edited = updated + "PrivateEdit\n";
  yield* fs.writeFileString(paths.join(home, "RejectedTarget"), "PrivateContents");
  const traces: Array<ExpectedTrace> = [];
  const run = Effect.fnUntraced(function* (
    operation: Operation,
    args: ReadonlyArray<string>,
    code: 0 | 1 | 2,
    output: RegExp,
    options?: InvocationOptions,
  ) {
    const result = yield* invoke(home, path, args, { DOTAI_MAPLE_PORT: String(port) }, options);
    assert.equal(result.code, code, operation + " " + result.stderr);
    assert.equal(code === 0 ? result.stderr : result.stdout, "");
    assert.match(code === 0 ? result.stdout : result.stderr, output);
    const status = code === 0 ? "Unset" : "Error";
    traces.push(expectedTrace(operation, status));
    return result.stdout;
  });

  const status = yield* run(
    "ProjectContext.status",
    ["context", "status", "PrivateProject"],
    0,
    /^PROJECT CONTEXT/,
  );
  assert.match(status, /PROJECT SKILLS {2}0/);
  yield* run(
    "ProjectContext.status",
    ["context", "status", "RejectedTarget"],
    1,
    /^ERROR\n {2}Expected an existing target directory\.\n {2}Could not inspect target for .*RejectedTarget\./,
  );
  const register = ["registry", "register", source];
  yield* run(
    "Registry.register",
    [...register, unknown, "--non-interactive"],
    2,
    /Unknown source skill unknown-private/,
  );
  yield* run(
    "Registry.register",
    [...register, skill, "--non-interactive"],
    0,
    /REGISTRATIONS {2}1\n✓ private-skill +Registered/,
  );
  yield* fs.writeFileString(original, updated);
  yield* run(
    "Registry.update",
    ["registry", "update", unknown, "--non-interactive"],
    2,
    /Unknown registered skill unknown-private/,
  );
  yield* run(
    "Registry.update",
    ["registry", "update", skill, "--non-interactive"],
    0,
    /private-skill.*Recorded local changes/,
  );

  const target = ["--target", project, "--non-interactive"];
  const add = ["skills", "add", skill, "--copy", ...target];
  const refresh = ["skills", "refresh", skill, ...target];
  const remove = ["skills", "remove", skill, ...target];
  const removeAll = ["skills", "remove", skill, "--all-targets", "--non-interactive"];
  // Permit the copy and writer lock, but deny the project-level manifest write.
  // The writer uses a child process to remove its empty lock directory.
  const agents = paths.join(project, ".agents");
  yield* fs.makeDirectory(agents);
  yield* run("Skills.add", add, 1, /dotai-lock\.json[\s\S]*Manual inspection required/, {
    nodeArgs: [
      "--permission",
      "--allow-fs-read=*",
      "--allow-child-process",
      ...(process.allowedNodeEnvironmentFlags.has("--allow-net") ? ["--allow-net"] : []),
      "--allow-fs-write=" + paths.join(home, ".dotai"),
      "--allow-fs-write=" + agents,
    ],
  });
  assert.equal(yield* fs.exists(paths.join(project, "dotai-lock.json")), false);
  assert.equal(yield* fs.readFileString(copy), updated);
  const replay = yield* invoke(home, path, add, {});
  assert.equal(replay.code, 1);
  assert.equal(replay.stdout, "");
  assert.match(replay.stderr, /Unmanaged destination collision/);
  assert.equal(yield* fs.readFileString(copy), updated);
  const unrecorded = paths.join(home, "PrivateUnrecorded");
  yield* fs.rename(installed, unrecorded);

  yield* run("Skills.add", add, 0, /private-skill.*Copied/);
  assert.equal(yield* fs.readFileString(copy), updated);
  yield* fs.writeFileString(copy, edited);
  yield* run("Skills.refresh", refresh, 1, /edit/i);
  assert.equal(yield* fs.readFileString(copy), edited);
  yield* run("Skills.remove", remove, 1, /edit/i);
  assert.equal(yield* fs.readFileString(copy), edited);
  yield* run("Skills.removeAllTargets", removeAll, 1, /edit/i);
  assert.equal(yield* fs.readFileString(copy), edited);

  // Preserve the user's version outside the target and recover the missing copy on restart.
  yield* fs.rename(installed, backup);
  yield* run("Skills.refresh", refresh, 0, /private-skill.*Refreshed/);
  assert.equal(yield* fs.readFileString(copy), updated);
  yield* run("Skills.remove", remove, 0, /private-skill.*Removed/);
  assert.equal(yield* fs.exists(installed), false);

  const link = yield* invoke(home, path, ["skills", "add", skill, "--link", ...target], {});
  assert.equal(link.code, 0, link.stderr);
  assert.equal(link.stderr, "");
  assert.match(link.stdout, /private-skill.*Linked/);
  const unregister = ["registry", "unregister", skill, "--non-interactive"];
  yield* run("Registry.unregister", unregister, 1, /active managed link/);
  assert.equal(yield* fs.realPath(copy), original);

  const moved = paths.join(home, "PrivateMoved");
  yield* fs.rename(project, moved);
  const list = ["skills", "list", "--target", moved];
  const state = paths.join(home, ".dotai", "skills-state.json");
  const before = yield* fs.readFileString(state);
  yield* run(
    "Skills.list",
    list,
    1,
    /^ERROR[\s\S]*skills-state\.json[\s\S]*retained temporary material/,
    { entry: "../packages/cli/test/fixtures/maple-list.ts" },
  );
  assert.equal(yield* fs.readFileString(state), before);
  const listed = yield* run(
    "Skills.list",
    list,
    0,
    /Updated the registered location of this project\./,
  );
  assert.match(listed, /private-skill +Linked +Current/);
  const movedLink = paths.join(moved, ".agents", "skills", skill);
  assert.equal(yield* fs.realPath(paths.join(movedLink, "SKILL.md")), original);
  yield* run(
    "Skills.removeAllTargets",
    removeAll,
    0,
    /REMOVAL TARGETS {2}1\n✓ .+ +Removed 1 skill[\s\S]*private-skill/,
  );
  assert.equal(yield* fs.exists(movedLink), false);
  yield* run("Registry.unregister", unregister, 0, /private-skill.*Unregistered/);
  assert.equal(yield* fs.readFileString(original), updated);
  assert.equal(yield* fs.readFileString(paths.join(backup, "SKILL.md")), edited);
  assert.equal(yield* fs.readFileString(paths.join(unrecorded, "SKILL.md")), updated);
  return traces;
}, Effect.scoped);

const checkContext = Effect.fnUntraced(function* (directory: string, path: string, port: number) {
  const fs = yield* FileSystem.FileSystem;
  const paths = yield* Path.Path;
  const { home, project, source, original, contents, updated } = yield* makeProject(directory);
  const traces: Array<ExpectedTrace> = [];
  const routes = paths.join(project, "AGENTS.md");
  const context = paths.join(project, ".agents", "context");
  const toolbox = paths.join(context, "project-skills", skill);
  const guidance = paths.join(toolbox, "SKILL.md");
  const manifest = paths.join(context, "project-skills.json");
  const mutate = Effect.fnUntraced(function* (
    mode: "add" | "sync" | "remove",
    preview: "stale" | "current",
  ) {
    const stale = preview === "stale";
    const operation: Operation = `ProjectContext.${mode}`;
    const args = ["context", mode, ...(mode === "remove" ? [] : ["--source", source])];
    const result = yield* invoke(
      home,
      path,
      args,
      { DOTAI_MAPLE_PORT: String(port), DOTAI_TEST_STALE_PREVIEW: String(stale) },
      { entry: "../packages/cli/test/fixtures/maple-context.ts", cwd: project },
    );
    assert.equal(result.code, stale ? 1 : 0, operation + " " + result.stderr);
    assert.match(result.stdout, /^PROJECT CONTEXT PREVIEW[\s\S]*private-skill/);
    if (stale) {
      assert.match(
        result.stderr,
        /^ERROR[\s\S]*no managed content was published[\s\S]*Could not recheck context/,
      );
      assert.doesNotMatch(result.stdout, /[✓✔]/);
    } else {
      assert.equal(result.stderr, "");
      assert.match(
        result.stdout,
        {
          add: /✓ private-skill +Added/,
          sync: /✓ private-skill +Updated/,
          remove: /✓ private-skill +Removed/,
        }[mode],
      );
    }
    const outcome = stale ? "Error" : "Unset";
    traces.push(expectedTrace(operation, outcome));
  });
  yield* mutate("add", "stale");
  assert.equal(yield* fs.readFileString(routes), "PrivateContents\nPrivateEdit\n");
  assert.equal(yield* fs.exists(manifest), false);
  assert.equal(yield* fs.exists(toolbox), false);
  yield* mutate("add", "current");
  assert.equal(yield* fs.readFileString(guidance), contents);
  const installedRoutes = yield* fs.readFileString(routes);
  assert.match(installedRoutes, /PrivateContents\nPrivateEdit[\s\S]*private-skill/);
  const initialManifest = yield* fs.readFileString(manifest);
  yield* fs.writeFileString(original, updated);
  yield* mutate("sync", "stale");
  assert.equal(yield* fs.readFileString(routes), installedRoutes + "PrivateEdit\n");
  assert.equal(yield* fs.readFileString(manifest), initialManifest);
  assert.equal(yield* fs.readFileString(guidance), contents);
  yield* mutate("sync", "current");
  assert.equal(yield* fs.readFileString(guidance), updated);
  const syncedManifest = yield* fs.readFileString(manifest);
  assert.notEqual(syncedManifest, initialManifest);
  yield* mutate("remove", "stale");
  assert.equal(yield* fs.readFileString(manifest), syncedManifest);
  assert.equal(yield* fs.readFileString(guidance), updated);
  yield* mutate("remove", "current");
  assert.equal(yield* fs.exists(toolbox), false);
  assert.equal(
    yield* fs.readFileString(routes),
    "PrivateContents\nPrivateEdit\nPrivateEdit\nPrivateEdit\n",
  );
  const restarted = yield* invoke(home, path, ["context", "status", project], {});
  assert.equal(restarted.code, 0);
  assert.equal(restarted.stderr, "");
  assert.match(restarted.stdout, /PROJECT SKILLS {2}0/);
  assert.equal(yield* fs.readFileString(original), updated);
  return traces;
}, Effect.scoped);

const checkRepos = Effect.fnUntraced(function* (directory: string, path: string, port: number) {
  const fs = yield* FileSystem.FileSystem;
  const paths = yield* Path.Path;
  const home = yield* fs.makeTempDirectoryScoped({ directory });
  const project = paths.join(home, "PrivateProject");
  const origin = paths.join(home, "PrivateUpstream");
  const repository = "private-repo";
  const store = paths.join(home, ".dotai", "repos");
  const checkout = paths.join(store, repository);
  const projectRepos = paths.join(project, ".dotai", "repos");
  const link = paths.join(projectRepos, repository);
  const checkoutFile = paths.join(checkout, "README.md");
  const upstreamFile = paths.join(origin, "README.md");
  const url = (yield* paths.toFileUrl(origin)).href;
  const traces: Array<ExpectedTrace> = [];
  yield* fs.makeDirectory(projectRepos, { recursive: true });
  yield* fs.makeDirectory(origin);
  const git = Effect.fnUntraced(function* (...args: Array<string>) {
    const result = yield* capture("git", args, {
      cwd: origin,
      env: { HOME: home, PATH: path, ...localGit },
    });
    assert.equal(result.code, 0, result.stderr);
  });
  const commit = Effect.fnUntraced(function* (contents: string) {
    yield* fs.writeFileString(upstreamFile, contents);
    yield* git("add", "README.md");
    yield* git(
      "-c",
      "user.name=PrivateAuthor",
      "-c",
      "user.email=local@example.invalid",
      "commit",
      "-m",
      contents,
    );
  });
  const command = (args: ReadonlyArray<string>, tracing: boolean) =>
    invoke(home, path, ["repos", ...args], tracing ? { DOTAI_MAPLE_PORT: String(port) } : {}, {
      cwd: project,
    });
  const run = Effect.fnUntraced(function* (
    name: "init" | "add" | "update" | "link" | "unlink" | "delete",
    args: ReadonlyArray<string>,
    status: ExpectedTrace["status"],
    output: RegExp,
  ) {
    const operation: Operation = `Repos.${name}`;
    const result = yield* command([name, ...args], true);
    assert.equal(result.code, status === "Error" ? 1 : 0, operation + " " + result.stderr);
    assert.equal(status === "Error" ? result.stdout : result.stderr, "");
    assert.match(status === "Error" ? result.stderr : result.stdout, output);
    traces.push(expectedTrace(operation, status));
  });

  yield* run("update", [], "Error", /^ERROR\n {2}Repository store missing/);
  assert.equal(yield* fs.exists(store), false);
  yield* fs.makeDirectory(paths.dirname(store));
  yield* fs.writeFileString(store, "PrivateContents");
  yield* run("init", [], "Error", /^ERROR[\s\S]*\.dotai\/repos/);
  assert.equal(yield* fs.readFileString(store), "PrivateContents");
  yield* fs.remove(store);
  yield* run("init", [], "Unset", /^REPOSITORY STORE {2}1\n✓ ~\/\.dotai\/repos {4}Created/);
  assert.deepEqual(yield* fs.readDirectory(store), []);

  yield* git("init", "--initial-branch=main");
  yield* commit("PrivateContents");
  yield* run("add", [url, repository], "Unset", /private-repo +Cloned/);
  assert.equal(yield* fs.readFileString(checkoutFile), "PrivateContents");
  const offline = paths.join(home, "PrivateOffline");
  yield* fs.rename(origin, offline);
  yield* run("add", [url, repository], "Error", /^ERROR\n {2}Git pull failed/);
  assert.equal(yield* fs.readFileString(checkoutFile), "PrivateContents");
  yield* fs.rename(offline, origin);
  yield* commit("PrivateUpdate");
  yield* run("update", [], "Unset", /^REPOSITORY UPDATES {2}1\n✓ private-repo {4}Updated\n$/);
  assert.equal(yield* fs.readFileString(checkoutFile), "PrivateUpdate");

  yield* fs.writeFileString(link, "PrivateContents");
  yield* run("link", [repository], "Error", /^ERROR[\s\S]*exists and is not a link/);
  assert.equal(yield* fs.readFileString(link), "PrivateContents");
  yield* run("unlink", [repository], "Error", /^ERROR[\s\S]*exists and is not a link/);
  assert.equal(yield* fs.readFileString(link), "PrivateContents");
  yield* fs.remove(link);
  yield* run(
    "link",
    [repository],
    "Unset",
    /^PROJECT LINK {2}1\n✓ \.dotai\/repos\/private-repo {4}Linked/,
  );
  assert.equal(yield* fs.realPath(link), checkout);
  yield* run(
    "unlink",
    [repository],
    "Unset",
    /^PROJECT LINK {2}1\n✓ \.dotai\/repos\/private-repo {4}Unlinked/,
  );
  assert.deepEqual(yield* fs.readDirectory(projectRepos), []);
  assert.equal(yield* fs.readFileString(checkoutFile), "PrivateUpdate");

  // A fresh invocation must discover and clean the saved link when deleting the checkout.
  const linked = yield* command(["link", repository], false);
  assert.equal(linked.code, 0);
  assert.equal(linked.stderr, "");
  assert.match(linked.stdout, /✓ \.dotai\/repos\/private-repo {4}Linked/);
  yield* fs.writeFileString(checkoutFile, "PrivateEdit");
  yield* run("delete", [repository], "Error", /^ERROR[\s\S]*has uncommitted changes/);
  assert.equal(yield* fs.realPath(link), checkout);
  assert.equal(yield* fs.readFileString(checkoutFile), "PrivateEdit");
  yield* fs.writeFileString(checkoutFile, "PrivateUpdate");
  yield* run("delete", [repository], "Unset", /^SHARED CHECKOUT {2}1\n✓ .*private-repo {4}Deleted/);
  assert.deepEqual(yield* fs.readDirectory(projectRepos), []);
  assert.deepEqual(yield* fs.readDirectory(store), []);
  assert.equal(yield* fs.readFileString(upstreamFile), "PrivateUpdate");
  const list = yield* command(["list"], false);
  assert.equal(list.code, 0);
  assert.equal(list.stderr, "");
  assert.match(list.stdout, /^REPOSITORIES {2}0/);
  return traces;
}, Effect.scoped);

// The raw receiver associates each process with its exported batch in this order.
export const exercise = Effect.fnUntraced(function* (
  directory: string,
  port: number,
  path: string,
) {
  const traces = [
    ...(yield* checkSkills(directory, path, port)),
    ...(yield* checkContext(directory, path, port)),
    ...(yield* checkRepos(directory, path, port)),
  ];
  assert.deepEqual(
    new Set(traces.map((trace) => trace.operation)),
    new Set(Object.keys(expectedChildren)),
  );
  return traces;
});
