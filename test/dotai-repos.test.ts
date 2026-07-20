import { execFileSync } from "node:child_process";
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { basename, join } from "node:path";

import { Effect, Layer, ManagedRuntime } from "effect";
import { describe, expect, it } from "@effect/vitest";

import {
  deriveManagedRepoName,
  RepoLinkRegistry,
  Repos,
  runDotaiCli,
  WorkIndicator,
} from "../src/index";
import {
  bunCliTestLayer,
  bunCommandLayer,
  createBareGitSkillSource,
  initializeGitRepository,
  makeDotaiFixturePaths,
  makeDotaiTestLayer,
  makePromptTerminalLayer,
  writeSkillFixture,
} from "./dotai-test-kit";

const captureConsole = async (
  run: () => Promise<void>,
  method: "error" | "log",
): Promise<string> => {
  const output: Array<string> = [];
  const original = console[method];

  console[method] = (...args: ReadonlyArray<unknown>) => {
    output.push(args.map((value) => String(value)).join(" "));
  };

  try {
    await run();
  } finally {
    console[method] = original;
  }

  return output.join("\n");
};

describe("dotai repos", () => {
  it("derives managed repository names like the shell helper", () => {
    expect(deriveManagedRepoName("https://github.com/effect-ts/effect.git")).toBe("effect");
    expect(deriveManagedRepoName("git@github.com:effect-ts/effect.git")).toBe("effect");
    expect(deriveManagedRepoName("git@github.com:effect-ts/effect/")).toBe("effect");
  });

  it("initializes the global repos directory and prints AGENTS.md guidance", async () => {
    const fixturePaths = makeDotaiFixturePaths("dotai-repos-init-");
    const runtime = ManagedRuntime.make(
      Layer.mergeAll(bunCommandLayer, makeDotaiTestLayer(fixturePaths)),
    );

    const rendered = await captureConsole(
      () => runtime.runPromise(runDotaiCli(["repos", "init"])),
      "log",
    );

    expect(existsSync(join(fixturePaths.homeRoot, ".dotai", "repos"))).toBe(true);
    expect(rendered).toContain("~/.dotai/repos created");
    expect(rendered).toContain("Add the following to your AGENTS.md file:");
    expect(rendered).toContain("This project vendors external repositories under `.dotai/repos/`");
  });

  it("lists only managed git repos under the global repos directory", async () => {
    const fixturePaths = makeDotaiFixturePaths("dotai-repos-list-");
    const reposRoot = join(fixturePaths.homeRoot, ".dotai", "repos");

    mkdirSync(join(reposRoot, "alpha", ".git"), { recursive: true });
    mkdirSync(join(reposRoot, "beta", ".git"), { recursive: true });
    mkdirSync(join(reposRoot, "not-git"), { recursive: true });
    writeFileSync(join(reposRoot, ".DS_Store"), "metadata\n");

    const runtime = ManagedRuntime.make(
      Layer.mergeAll(bunCommandLayer, makeDotaiTestLayer(fixturePaths)),
    );

    await runtime.runPromise(
      Effect.gen(function* () {
        const repos = yield* Repos;
        const result = yield* repos.list();

        expect(result).toEqual(["alpha", "beta"]);
      }),
    );
  });

  it("clones a managed repo with repos add and lists it by derived name", async () => {
    const fixturePaths = makeDotaiFixturePaths("dotai-repos-add-");
    const reposRoot = join(fixturePaths.homeRoot, ".dotai", "repos");
    const sourceUrl = createBareGitSkillSource(
      fixturePaths.fixtureRoot,
      "library-source",
      (workingTreePath) => {
        writeSkillFixture(workingTreePath, ".", {
          description: "Library source fixture",
          name: "library-source",
        });
      },
    );

    mkdirSync(reposRoot, { recursive: true });

    const runtime = ManagedRuntime.make(
      Layer.mergeAll(bunCommandLayer, makeDotaiTestLayer(fixturePaths)),
    );

    await runtime.runPromise(
      Effect.gen(function* () {
        yield* runDotaiCli(["repos", "add", sourceUrl]);
        const repos = yield* Repos;
        const result = yield* repos.list();

        expect(result).toEqual([basename(new URL(sourceUrl).pathname, ".git")]);
      }),
    );
  });

  it("links one managed repo into the project and updates .gitignore when needed", async () => {
    const fixturePaths = makeDotaiFixturePaths("dotai-repos-link-");
    const managedRepoPath = join(fixturePaths.homeRoot, ".dotai", "repos", "effect");
    const gitignorePath = join(fixturePaths.projectRoot, ".gitignore");
    const localRepoPath = join(fixturePaths.projectRoot, ".dotai", "repos", "effect");
    const registryPath = join(fixturePaths.homeRoot, ".dotai", "repo-links.json");

    mkdirSync(managedRepoPath, { recursive: true });
    writeFileSync(gitignorePath, "dist\n");

    const runtime = ManagedRuntime.make(
      Layer.mergeAll(bunCommandLayer, makeDotaiTestLayer(fixturePaths)),
    );

    const rendered = await captureConsole(
      () => runtime.runPromise(runDotaiCli(["repos", "link", "effect"])),
      "log",
    );

    expect(rendered).toContain("added /.dotai/repos/ to .gitignore");
    expect(rendered).toContain(`linked .dotai/repos/effect -> ${managedRepoPath}`);
    expect(existsSync(localRepoPath)).toBe(true);
    expect(readFileSync(gitignorePath, "utf8")).toContain("/.dotai/repos/");
    expect(readFileSync(registryPath, "utf8")).toBe(
      `{"version":1,"links":{"effect":["${localRepoPath}"]}}\n`,
    );
    expect(existsSync(`${registryPath}.tmp`)).toBe(false);
  });

  it("repairs the registry for an already-correct project link", async () => {
    const fixturePaths = makeDotaiFixturePaths("dotai-repos-link-repair-");
    const managedRepoPath = join(fixturePaths.homeRoot, ".dotai", "repos", "effect");
    const localReposPath = join(fixturePaths.projectRoot, ".dotai", "repos");
    const localRepoPath = join(localReposPath, "effect");
    const registryPath = join(fixturePaths.homeRoot, ".dotai", "repo-links.json");

    mkdirSync(managedRepoPath, { recursive: true });
    mkdirSync(localReposPath, { recursive: true });
    symlinkSync(managedRepoPath, localRepoPath);

    const runtime = ManagedRuntime.make(
      Layer.mergeAll(bunCommandLayer, makeDotaiTestLayer(fixturePaths)),
    );

    const rendered = await captureConsole(
      () => runtime.runPromise(runDotaiCli(["repos", "link", "effect"])),
      "log",
    );

    expect(rendered).toContain(".dotai/repos/effect already linked");
    expect(readFileSync(registryPath, "utf8")).toBe(
      `{"version":1,"links":{"effect":["${localRepoPath}"]}}\n`,
    );
  });

  it("retains every registered project path for a managed repository", async () => {
    const fixturePaths = makeDotaiFixturePaths("dotai-repos-link-projects-");
    const secondProjectRoot = join(fixturePaths.fixtureRoot, "second-project");
    const managedRepoPath = join(fixturePaths.homeRoot, ".dotai", "repos", "effect");
    const registryPath = join(fixturePaths.homeRoot, ".dotai", "repo-links.json");
    const firstLinkPath = join(fixturePaths.projectRoot, ".dotai", "repos", "effect");
    const secondLinkPath = join(secondProjectRoot, ".dotai", "repos", "effect");

    mkdirSync(managedRepoPath, { recursive: true });
    mkdirSync(secondProjectRoot);

    const firstRuntime = ManagedRuntime.make(
      Layer.mergeAll(bunCommandLayer, makeDotaiTestLayer(fixturePaths)),
    );
    const secondRuntime = ManagedRuntime.make(
      Layer.mergeAll(
        bunCommandLayer,
        makeDotaiTestLayer({
          homeRoot: fixturePaths.homeRoot,
          projectRoot: secondProjectRoot,
        }),
      ),
    );

    await firstRuntime.runPromise(runDotaiCli(["repos", "link", "effect"]));
    await secondRuntime.runPromise(runDotaiCli(["repos", "link", "effect"]));

    expect(readFileSync(registryPath, "utf8")).toBe(
      `{"version":1,"links":{"effect":["${firstLinkPath}","${secondLinkPath}"]}}\n`,
    );

    await firstRuntime.runPromise(runDotaiCli(["repos", "unlink", "effect"]));

    expect(readFileSync(registryPath, "utf8")).toBe(
      `{"version":1,"links":{"effect":["${secondLinkPath}"]}}\n`,
    );
    expect(existsSync(firstLinkPath)).toBe(false);
    expect(existsSync(secondLinkPath)).toBe(true);
  });

  it("writes registry entries in deterministic repository-name order", async () => {
    const fixturePaths = makeDotaiFixturePaths("dotai-repos-link-order-");
    const registryPath = join(fixturePaths.homeRoot, ".dotai", "repo-links.json");

    for (const repoName of ["beta", "alpha"]) {
      mkdirSync(join(fixturePaths.homeRoot, ".dotai", "repos", repoName), {
        recursive: true,
      });
    }

    const runtime = ManagedRuntime.make(
      Layer.mergeAll(bunCommandLayer, makeDotaiTestLayer(fixturePaths)),
    );

    await runtime.runPromise(runDotaiCli(["repos", "link", "beta"]));
    await runtime.runPromise(runDotaiCli(["repos", "link", "alpha"]));

    const localReposPath = join(fixturePaths.projectRoot, ".dotai", "repos");

    expect(readFileSync(registryPath, "utf8")).toBe(
      `{"version":1,"links":{"alpha":["${join(localReposPath, "alpha")}"],"beta":["${join(localReposPath, "beta")}"]}}\n`,
    );
    expect(existsSync(`${registryPath}.tmp`)).toBe(false);
  });

  it("links and unlinks prototype-like repository names", async () => {
    const fixturePaths = makeDotaiFixturePaths("dotai-repos-link-prototype-name-");
    const repoName = "__proto__";
    const managedRepoPath = join(fixturePaths.homeRoot, ".dotai", "repos", repoName);
    const localRepoPath = join(fixturePaths.projectRoot, ".dotai", "repos", repoName);
    const registryPath = join(fixturePaths.homeRoot, ".dotai", "repo-links.json");

    mkdirSync(managedRepoPath, { recursive: true });

    const runtime = ManagedRuntime.make(
      Layer.mergeAll(bunCommandLayer, makeDotaiTestLayer(fixturePaths)),
    );

    await runtime.runPromise(runDotaiCli(["repos", "link", repoName]));

    const registeredPaths = await runtime.runPromise(
      Effect.gen(function* () {
        const registry = yield* RepoLinkRegistry;

        return yield* registry.lookup(repoName);
      }),
    );

    expect(registeredPaths).toEqual([localRepoPath]);
    expect(existsSync(localRepoPath)).toBe(true);
    expect(readFileSync(registryPath, "utf8")).toBe(
      `{"version":1,"links":{"__proto__":["${localRepoPath}"]}}\n`,
    );

    await runtime.runPromise(runDotaiCli(["repos", "unlink", repoName]));
    await runtime.runPromise(runDotaiCli(["repos", "unlink", repoName]));

    const remainingRegisteredPaths = await runtime.runPromise(
      Effect.gen(function* () {
        const registry = yield* RepoLinkRegistry;

        return yield* registry.lookup(repoName);
      }),
    );

    expect(remainingRegisteredPaths).toEqual([]);
    expect(existsSync(localRepoPath)).toBe(false);
    expect(existsSync(managedRepoPath)).toBe(true);
    expect(readFileSync(registryPath, "utf8")).toBe(`{"version":1,"links":{}}\n`);
  });

  it("unlinks the current project without deleting the managed checkout", async () => {
    const fixturePaths = makeDotaiFixturePaths("dotai-repos-unlink-");
    const managedRepoPath = join(fixturePaths.homeRoot, ".dotai", "repos", "effect");
    const localRepoPath = join(fixturePaths.projectRoot, ".dotai", "repos", "effect");
    const registryPath = join(fixturePaths.homeRoot, ".dotai", "repo-links.json");

    mkdirSync(managedRepoPath, { recursive: true });

    const runtime = ManagedRuntime.make(
      Layer.mergeAll(bunCommandLayer, makeDotaiTestLayer(fixturePaths)),
    );

    await runtime.runPromise(runDotaiCli(["repos", "link", "effect"]));
    const rendered = await captureConsole(
      () => runtime.runPromise(runDotaiCli(["repos", "unlink", "effect"])),
      "log",
    );

    expect(rendered).toContain("unlinked .dotai/repos/effect");
    expect(existsSync(localRepoPath)).toBe(false);
    expect(existsSync(managedRepoPath)).toBe(true);
    expect(readFileSync(registryPath, "utf8")).toBe(`{"version":1,"links":{}}\n`);
  });

  it("unlinks a repointed symlink regardless of its target", async () => {
    const fixturePaths = makeDotaiFixturePaths("dotai-repos-unlink-repointed-");
    const alternateTarget = join(fixturePaths.fixtureRoot, "alternate-target");
    const localReposPath = join(fixturePaths.projectRoot, ".dotai", "repos");
    const localRepoPath = join(localReposPath, "effect");
    const registryPath = join(fixturePaths.homeRoot, ".dotai", "repo-links.json");

    mkdirSync(alternateTarget, { recursive: true });
    mkdirSync(localReposPath, { recursive: true });
    mkdirSync(join(fixturePaths.homeRoot, ".dotai"), { recursive: true });
    symlinkSync(alternateTarget, localRepoPath);
    writeFileSync(registryPath, `{"version":1,"links":{"effect":["${localRepoPath}"]}}\n`);

    const runtime = ManagedRuntime.make(
      Layer.mergeAll(bunCommandLayer, makeDotaiTestLayer(fixturePaths)),
    );

    await runtime.runPromise(runDotaiCli(["repos", "unlink", "effect"]));

    expect(existsSync(localRepoPath)).toBe(false);
    expect(existsSync(alternateTarget)).toBe(true);
    expect(readFileSync(registryPath, "utf8")).toBe(`{"version":1,"links":{}}\n`);
  });

  it("removes a stale current-path registry entry when unlink is already absent", async () => {
    const fixturePaths = makeDotaiFixturePaths("dotai-repos-unlink-absent-");
    const localRepoPath = join(fixturePaths.projectRoot, ".dotai", "repos", "effect");
    const registryPath = join(fixturePaths.homeRoot, ".dotai", "repo-links.json");

    mkdirSync(join(fixturePaths.homeRoot, ".dotai"), { recursive: true });
    writeFileSync(registryPath, `{"version":1,"links":{"effect":["${localRepoPath}"]}}\n`);

    const runtime = ManagedRuntime.make(
      Layer.mergeAll(bunCommandLayer, makeDotaiTestLayer(fixturePaths)),
    );

    const rendered = await captureConsole(
      () => runtime.runPromise(runDotaiCli(["repos", "unlink", "effect"])),
      "log",
    );

    expect(rendered).toContain(".dotai/repos/effect already unlinked");
    expect(readFileSync(registryPath, "utf8")).toBe(`{"version":1,"links":{}}\n`);
    expect(existsSync(join(fixturePaths.homeRoot, ".dotai", "repos", "effect"))).toBe(false);
  });

  it("refuses to unlink regular files and directories", async () => {
    for (const occupiedType of ["File", "Directory"]) {
      const fixturePaths = makeDotaiFixturePaths(
        `dotai-repos-unlink-${occupiedType.toLowerCase()}-`,
      );
      const localReposPath = join(fixturePaths.projectRoot, ".dotai", "repos");
      const localRepoPath = join(localReposPath, "effect");

      mkdirSync(localReposPath, { recursive: true });

      if (occupiedType === "File") {
        writeFileSync(localRepoPath, "do not remove\n");
      } else {
        mkdirSync(localRepoPath);
      }

      const runtime = ManagedRuntime.make(
        Layer.mergeAll(bunCommandLayer, makeDotaiTestLayer(fixturePaths)),
      );

      const rendered = await captureConsole(
        () => runtime.runPromise(runDotaiCli(["repos", "unlink", "effect"])),
        "error",
      );

      expect(rendered).toContain("error: .dotai/repos/effect already exists and is not a symlink");
      expect(lstatSync(localRepoPath).isSymbolicLink()).toBe(false);
    }
  });

  it("blocks link and unlink mutations when the registry is malformed", async () => {
    const linkFixturePaths = makeDotaiFixturePaths("dotai-repos-link-malformed-");
    const linkRegistryPath = join(linkFixturePaths.homeRoot, ".dotai", "repo-links.json");
    const gitignorePath = join(linkFixturePaths.projectRoot, ".gitignore");

    mkdirSync(join(linkFixturePaths.homeRoot, ".dotai", "repos", "effect"), {
      recursive: true,
    });
    writeFileSync(linkRegistryPath, "not json\n");
    writeFileSync(gitignorePath, "dist\n");

    const linkRuntime = ManagedRuntime.make(
      Layer.mergeAll(bunCommandLayer, makeDotaiTestLayer(linkFixturePaths)),
    );

    const linkError = await captureConsole(
      () => linkRuntime.runPromise(runDotaiCli(["repos", "link", "effect"])),
      "error",
    );

    expect(linkError).toContain(`${linkRegistryPath} is malformed`);
    expect(existsSync(join(linkFixturePaths.projectRoot, ".dotai", "repos"))).toBe(false);
    expect(readFileSync(gitignorePath, "utf8")).toBe("dist\n");

    const unlinkFixturePaths = makeDotaiFixturePaths("dotai-repos-unlink-malformed-");
    const unlinkRegistryPath = join(unlinkFixturePaths.homeRoot, ".dotai", "repo-links.json");
    const localReposPath = join(unlinkFixturePaths.projectRoot, ".dotai", "repos");
    const localRepoPath = join(localReposPath, "effect");
    const alternateTarget = join(unlinkFixturePaths.fixtureRoot, "alternate-target");

    mkdirSync(alternateTarget);
    mkdirSync(localReposPath, { recursive: true });
    mkdirSync(join(unlinkFixturePaths.homeRoot, ".dotai"), { recursive: true });
    symlinkSync(alternateTarget, localRepoPath);
    writeFileSync(unlinkRegistryPath, "{}\n");

    const unlinkRuntime = ManagedRuntime.make(
      Layer.mergeAll(bunCommandLayer, makeDotaiTestLayer(unlinkFixturePaths)),
    );

    const unlinkError = await captureConsole(
      () => unlinkRuntime.runPromise(runDotaiCli(["repos", "unlink", "effect"])),
      "error",
    );

    expect(unlinkError).toContain(`${unlinkRegistryPath} is malformed`);
    expect(lstatSync(localRepoPath).isSymbolicLink()).toBe(true);
  });

  it("blocks link mutation when registry state is unreadable", async () => {
    const fixturePaths = makeDotaiFixturePaths("dotai-repos-link-unreadable-");
    const registryPath = join(fixturePaths.homeRoot, ".dotai", "repo-links.json");

    mkdirSync(join(fixturePaths.homeRoot, ".dotai", "repos", "effect"), {
      recursive: true,
    });
    mkdirSync(registryPath);

    const runtime = ManagedRuntime.make(
      Layer.mergeAll(bunCommandLayer, makeDotaiTestLayer(fixturePaths)),
    );

    const rendered = await captureConsole(
      () => runtime.runPromise(runDotaiCli(["repos", "link", "effect"])),
      "error",
    );

    expect(rendered).toContain("error:");
    expect(existsSync(join(fixturePaths.projectRoot, ".dotai", "repos"))).toBe(false);
  });

  it("reports successful repo updates in the final summary", async () => {
    const fixturePaths = makeDotaiFixturePaths("dotai-repos-update-");
    const reposRoot = join(fixturePaths.homeRoot, ".dotai", "repos");
    const sourceUrl = createBareGitSkillSource(
      fixturePaths.fixtureRoot,
      "updatable-source",
      (workingTreePath) => {
        writeSkillFixture(workingTreePath, ".", {
          description: "Updatable source fixture",
          name: "updatable-source",
        });
      },
    );
    const managedRepoName = basename(new URL(sourceUrl).pathname, ".git");
    const managedRepoPath = join(reposRoot, managedRepoName);
    const updateWorktreePath = join(fixturePaths.fixtureRoot, "remote-update-worktree");

    mkdirSync(reposRoot, { recursive: true });
    execFileSync("git", ["clone", sourceUrl, managedRepoPath], { stdio: "ignore" });
    execFileSync("git", ["clone", sourceUrl, updateWorktreePath], { stdio: "ignore" });
    execFileSync("git", ["-C", updateWorktreePath, "config", "user.email", "dotai@example.com"]);
    execFileSync("git", ["-C", updateWorktreePath, "config", "user.name", "dotai"]);
    writeFileSync(join(updateWorktreePath, "UPDATE.md"), "remote update\n");
    execFileSync("git", ["-C", updateWorktreePath, "add", "."]);
    execFileSync("git", ["-C", updateWorktreePath, "commit", "-m", "remote update"]);
    execFileSync("git", ["-C", updateWorktreePath, "push", "origin", "HEAD"]);

    const runtime = ManagedRuntime.make(
      Layer.mergeAll(bunCommandLayer, makeDotaiTestLayer(fixturePaths)),
    );

    const rendered = await captureConsole(
      () => runtime.runPromise(runDotaiCli(["repos", "update"])),
      "log",
    );

    expect(rendered).toContain(`ok ${managedRepoName}`);
  });

  it("reports update skips for repos that cannot fast-forward from a remote", async () => {
    const fixturePaths = makeDotaiFixturePaths("dotai-repos-update-");
    const managedRepoPath = join(fixturePaths.homeRoot, ".dotai", "repos", "local-only");

    mkdirSync(managedRepoPath, { recursive: true });
    writeFileSync(join(managedRepoPath, "README.md"), "# local only\n");
    initializeGitRepository(managedRepoPath);

    const runtime = ManagedRuntime.make(
      Layer.mergeAll(bunCommandLayer, makeDotaiTestLayer(fixturePaths)),
    );

    const rendered = await captureConsole(
      () => runtime.runPromise(runDotaiCli(["repos", "update"])),
      "log",
    );

    expect(rendered).toContain("SKIP local-only (not ff or no remote)");
  });

  it("ignores macOS .DS_Store directories when updating repos", async () => {
    const fixturePaths = makeDotaiFixturePaths("dotai-repos-update-");
    const reposRoot = join(fixturePaths.homeRoot, ".dotai", "repos");
    const managedRepoPath = join(reposRoot, "alpha");

    mkdirSync(managedRepoPath, { recursive: true });
    writeFileSync(join(managedRepoPath, "README.md"), "# alpha\n");
    initializeGitRepository(managedRepoPath);
    mkdirSync(join(reposRoot, ".DS_Store", ".git"), { recursive: true });

    const runtime = ManagedRuntime.make(
      Layer.mergeAll(bunCommandLayer, makeDotaiTestLayer(fixturePaths)),
    );

    await runtime.runPromise(
      Effect.gen(function* () {
        const repos = yield* Repos;
        const result = yield* repos.list();

        expect(result).toEqual(["alpha"]);
      }),
    );

    const rendered = await captureConsole(
      () => runtime.runPromise(runDotaiCli(["repos", "update"])),
      "log",
    );

    expect(rendered).toContain("SKIP alpha (not ff or no remote)");
    expect(rendered).not.toContain(".DS_Store");
  });

  it("shows per-repository update progress before rendering the final summary", async () => {
    const fixturePaths = makeDotaiFixturePaths("dotai-repos-update-");
    const terminalOutput: Array<string> = [];

    for (const repoName of ["alpha", "beta"]) {
      const managedRepoPath = join(fixturePaths.homeRoot, ".dotai", "repos", repoName);

      mkdirSync(managedRepoPath, { recursive: true });
      writeFileSync(join(managedRepoPath, "README.md"), `# ${repoName}\n`);
      initializeGitRepository(managedRepoPath);
    }

    const runtime = ManagedRuntime.make(
      makeDotaiTestLayer(fixturePaths, {
        workIndicatorLayer: WorkIndicator.layer,
      }).pipe(
        Layer.provideMerge(
          Layer.mergeAll(bunCliTestLayer, makePromptTerminalLayer([], terminalOutput)),
        ),
      ),
    );

    const rendered = await captureConsole(
      () => runtime.runPromise(runDotaiCli(["repos", "update"])),
      "log",
    );

    expect(terminalOutput).toContain("\r⠋ Updating alpha...");
    expect(terminalOutput).toContain("\r⠋ Updating beta...");
    expect(terminalOutput.filter((text) => text === "\r\u001B[2K\r")).toHaveLength(2);
    expect(rendered).toContain("SKIP alpha (not ff or no remote)");
    expect(rendered).toContain("SKIP beta (not ff or no remote)");
  });
});
