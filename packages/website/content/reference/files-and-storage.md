# Files and storage

Commit guidance your team should receive in every clone. Keep personal activations and machine-specific links local.

## Commit team guidance

Review and commit [team context](/docs/guides/team-context/) as a unit.

- `AGENTS.md` contains a marked section for dotai routes. Other instructions remain yours.
- `.agents/context/project-skills.json` identifies the managed copies and their origins.
- `.agents/context/project-skills/` holds the skill directories, including scripts and assets.

## Keep activations local

Add these root patterns to the project’s `.gitignore` for [ordinary links and copies](/docs/guides/links-and-copies/).

```gitignore
/.agents/skills/
/dotai-lock.json
```

The lockfile records ownership for this target. Each [worktree](/docs/guides/worktrees/) needs its own identity. Keep `.agents/context/` trackable. Ignore rules leave already tracked files in Git.

[repos link](/docs/reference/repos/link/) can add `/.dotai/repos/` to `.gitignore`. Review and commit the ignore rules, keeping the links local.

## Personal library

- `~/.dotai/skills-state.json` records registrations and target usage. `~/.dotai/skills/` provides stable references to registered skills.
- Live local sources stay where you registered them. dotai keeps managed Git revisions under `~/.dotai/`.
- Global activations live in `~/.agents/skills/` with ownership in `~/.agents/.dotai-lock.json`.
- Shared checkouts live in `~/.dotai/repos/`. The file `~/.dotai/repo-links.json` records their project links.

Use a local disk on macOS or Linux. If a write fails, [inspect and back up the affected state](/docs/guides/troubleshooting/) before retrying.
