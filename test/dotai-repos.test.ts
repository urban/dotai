import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";

import { Effect, Layer, ManagedRuntime } from "effect";
import { describe, expect, it } from "@effect/vitest";

import { deriveManagedRepoName, Repos, runDotaiCli, WorkIndicator } from "../src/index";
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
    expect(existsSync(join(fixturePaths.projectRoot, ".dotai", "repos", "effect"))).toBe(true);
    expect(readFileSync(gitignorePath, "utf8")).toContain("/.dotai/repos/");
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
