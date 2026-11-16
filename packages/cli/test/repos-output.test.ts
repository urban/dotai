import { describe, expect, it } from "@effect/vitest";
import {
  renderReposInit,
  renderReposLink,
  renderReposUnlink,
  renderReposDelete,
} from "../src/output/ReposOutput";

describe("repository outcome rendering", () => {
  it("renders creation guidance and unchanged initialization", () => {
    expect(renderReposInit({ created: true })).toContain("~/.dotai/repos created");
    expect(renderReposInit({ created: false })).toContain("~/.dotai/repos already exists");
  });
  it("renders links, Git ignore changes and idempotent outcomes", () => {
    expect(
      renderReposLink({
        repoName: "effect",
        repoPath: "/references/effect",
        linked: true,
        gitignoreUpdated: true,
      }),
    ).toBe("added /.dotai/repos/ to .gitignore\nlinked .dotai/repos/effect -> /references/effect");
    expect(
      renderReposLink({
        repoName: "effect",
        repoPath: "/references/effect",
        linked: false,
        gitignoreUpdated: false,
      }),
    ).toBe(".dotai/repos/effect already linked");
    expect(renderReposUnlink({ repoName: "effect", removed: true })).toBe(
      "unlinked .dotai/repos/effect",
    );
    expect(renderReposUnlink({ repoName: "effect", removed: false })).toBe(
      ".dotai/repos/effect already unlinked",
    );
  });
  it("renders deletion and retained link diagnostics", () => {
    expect(
      renderReposDelete({
        repoPath: "/references/effect",
        failedLinkPaths: ["/project/reference"],
      }),
    ).toBe(
      "deleted /references/effect\nwarning: could not remove registered link /project/reference; remove it manually",
    );
  });
});
