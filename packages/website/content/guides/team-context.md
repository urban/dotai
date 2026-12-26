# Share team context

Give teammates a copy of code-review and a route in AGENTS.md so their agents can find it from a fresh clone.

## Preview the change

Start in the root of the `team-app` Git project with a clean working tree and [code-review registered](/docs/guides/skill-library/). Use a terminal and check that the skill is safe to share, including its scripts and hidden files.

```sh
dotai context add --registry
```

In [context add](/docs/reference/context/add/), move from **Select all** to **code-review** with the arrow keys. Press Space to select it and Enter to preview. Confirm with **y** only if the plan matches your selection. Declining leaves the project unchanged.

## Review and commit

```sh
dotai context status --verbose &&
git status --short --untracked-files=all --ignored -- AGENTS.md .agents/context
```

Look for **Copy intact** and **Source matches**. Check any tracking warnings from [context status](/docs/reference/context/status/). Inspect untracked files (`??`) and ignored files (`!!`) directly before staging.

- The marked section in `AGENTS.md` tells agents when to read the skill. Keep custom guidance outside that section.
- `.agents/context/project-skills.json` records ownership and origin. Check source paths and URLs for private information. If they’re sensitive, stop and recreate the context from a shareable source. Leave the generated manifest intact.
- `.agents/context/project-skills/code-review/` contains the complete skill.

Check the staged changes against the complete skill before committing all three together. Git omits empty directories, but they affect the skill’s digest. Remove unused empty directories or add a README to each required one in the source, then [update and sync](/docs/guides/updates/) so a fresh clone matches.

Teammates can read the committed files without access to your registry. Personal [links and copies](/docs/guides/links-and-copies/) remain separate.

## Maintain the route

Use [context sync](/docs/guides/updates/#sync-team-app) for later revisions. If the team retires the guidance, run [context remove](/docs/reference/context/remove/) in the project, select the skill and check the preview. Review and commit the resulting changes together.
