import { describe, expect, it } from "@effect/vitest";
import { deriveManagedRepoName } from "../src/internal/repos/Repos.js";
describe("repository names", () => {
  it("derives managed repository names like the shell helper", () => {
    expect(deriveManagedRepoName("https://github.com/effect-ts/effect.git")).toBe("effect");
    expect(deriveManagedRepoName("git@github.com:effect-ts/effect.git")).toBe("effect");
    expect(deriveManagedRepoName("git@github.com:effect-ts/effect/")).toBe("effect");
  });
});
