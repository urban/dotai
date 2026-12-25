import { describe, expect, it } from "@effect/vitest";
import { renderReposUpdate } from "../src/output/RepositoryUpdateOutput.js";
import {
  renderReposAdd,
  renderReposInit,
  renderReposList,
  reposAgentsGuidance,
  renderReposLink,
  renderReposUnlink,
  renderReposDelete,
} from "../src/output/ReposOutput.js";

describe("repository outcome rendering", () => {
  it("lists managed names as read-only findings without a change total", () => {
    expect(renderReposList(["app", "tools"])).toBe(
      "REPOSITORIES  2\n✓ app      Found\n✓ tools    Found",
    );
    expect(renderReposList([])).toBe(
      "REPOSITORIES  0\n  Clone a repository with dotai repos add REPO.",
    );
    expect(renderReposUpdate({ results: [] })).toBe(
      "REPOSITORY UPDATES  0\n  No checkouts to update. Add one with dotai repos add REPO.",
    );
  });

  it("counts updated, unchanged and skipped checkouts separately in the original order", () => {
    expect(
      renderReposUpdate({
        results: [
          { name: "alpha", status: "Ok", changed: true },
          { name: "beta", status: "Skip", reason: "PullFailed" },
          { name: "gamma", status: "Ok", changed: false },
        ],
      }),
    ).toBe(
      [
        "REPOSITORY UPDATES  3",
        "✓ alpha    Updated",
        "! beta     Skipped · fast-forward failed",
        "✓ gamma    Already up to date",
        "",
        "1 updated  ·  1 unchanged  ·  1 skipped",
      ].join("\n"),
    );
  });

  it("keeps long status text together on narrow terminals and escapes control characters", () => {
    expect(
      renderReposUpdate({
        results: [{ name: "local\nonly", status: "Skip", reason: "NoRemote" }],
        columns: 26,
      }),
    ).toBe("REPOSITORY UPDATES  1\n! local�only\n    Skipped · no remote");
  });
  it("reports the observed checkout change independently of Git's language", () => {
    const input = {
      repoName: "example",
      repoPath: "/references/example",
      stdout: "Déjà à jour.",
      stderr: "",
    };
    expect(renderReposAdd({ ...input, action: "Updated", changed: false })).toContain(
      "✓ example    Already up to date",
    );
    expect(renderReposAdd({ ...input, action: "Updated", changed: true })).toContain(
      "✓ example    Updated",
    );
    expect(renderReposAdd({ ...input, action: "Updated" })).toContain(
      "✓ example    Pull completed",
    );
  });
  it("renders creation guidance and unchanged initialization", () => {
    expect(renderReposInit({ created: true }).endsWith("\n\n" + reposAgentsGuidance)).toBe(true);
    expect(renderReposInit({ created: true })).toContain(
      "REPOSITORY STORE  1\n✓ ~/.dotai/repos    Created\n\nNEXT STEP",
    );
    expect(renderReposInit({ created: false })).toContain(
      "REPOSITORY STORE  1\n✓ ~/.dotai/repos    Already exists\n\nNEXT STEP",
    );
  });
  it("reports an ignore-file repair without claiming the existing link was created", () => {
    expect(
      renderReposLink({
        repoName: "my\nrepo",
        repoPath: "/references/my\nrepo",
        linked: false,
        gitignoreUpdated: true,
      }),
    ).toBe(
      "PROJECT LINK  1\n✓ .dotai/repos/my�repo    Already linked\n    Source  /references/my�repo\n    Added /.dotai/repos/ to .gitignore.",
    );
  });
  it("renders links, Git ignore changes and idempotent outcomes", () => {
    expect(
      renderReposLink({
        repoName: "effect",
        repoPath: "/references/effect",
        linked: true,
        gitignoreUpdated: true,
      }),
    ).toBe(
      "PROJECT LINK  1\n✓ .dotai/repos/effect    Linked\n    Source  /references/effect\n    Added /.dotai/repos/ to .gitignore.",
    );
    expect(
      renderReposLink({
        repoName: "effect",
        repoPath: "/references/effect",
        linked: false,
        gitignoreUpdated: false,
      }),
    ).toBe(
      "PROJECT LINK  1\n✓ .dotai/repos/effect    Already linked\n    Source  /references/effect",
    );
    expect(renderReposUnlink({ repoName: "effect", removed: true })).toBe(
      "PROJECT LINK  1\n✓ .dotai/repos/effect    Unlinked\n    The shared checkout is unchanged.",
    );
    expect(renderReposUnlink({ repoName: "effect", removed: false })).toBe(
      "PROJECT LINK  1\n✓ .dotai/repos/effect    Already absent\n    The shared checkout is unchanged.",
    );
  });
  it("renders deletion and retained link diagnostics", () => {
    const multiple = renderReposDelete({
      repoPath: "/references/effect",
      failedLinkPaths: ["/first/link", "/second/link"],
    });
    expect(multiple).toContain("✓ /references/effect    Deleted\n\nLINK CLEANUP REQUIRED");
    expect(multiple).toContain("    /first/link\n    /second/link");
    expect(multiple).toContain("Verify each link still points to the deleted checkout");
    expect(
      renderReposDelete({
        repoPath: "/references/effect",
        failedLinkPaths: ["/project/reference"],
      }),
    ).toBe(
      "SHARED CHECKOUT  1\n✓ /references/effect    Deleted\n\nLINK CLEANUP REQUIRED\n  Dotai could not remove this project link.\n    /project/reference\n\n  If this link still points to the deleted checkout, remove it manually.",
    );
  });
});
