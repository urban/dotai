# Introduction

dotai is a command-line tool for sharing agent skills, project guidance and reference repositories across your projects.

## A skill you can reuse

Say you want your coding agent to flag missing tests whenever it reviews a change. Write that instruction once in a `SKILL.md` file and register the skill in your personal library.

In each project that needs it, run the same command.

```sh
dotai skills add code-review
```

dotai links the skill into `.agents/skills/`. Edit the local source and every linked project sees the change. For a Git source, [update the registration](/docs/reference/registry/update/) to bring in upstream changes.

## What to share

- **Skills** give an agent a repeatable task. Link a skill for live edits or copy it to keep a project on a particular version.
- **Context** puts guidance in Git alongside your code. Routes in `AGENTS.md` tell agents when to read it.
- **Reference repositories** give agents local examples to inspect. Clone a repository once and link it into several projects.

## Get started

[Install dotai](/docs/installation/) and [create your first skill](/docs/first-skill/). If you already have a skill library, see [how it works](/docs/how-it-works/) to choose between links, copies and tracked context. Look up flags and examples in the [command reference](/docs/reference/).

## Choose a workflow

- [Build a skill library](/docs/guides/skill-library/) from a local directory or Git, then [link or copy a skill](/docs/guides/links-and-copies/).
- [Share team context](/docs/guides/team-context/) through `AGENTS.md` or [link a reference repository](/docs/guides/reference-repositories/) for local reading.
- [Update skills](/docs/guides/updates/), [set up a worktree](/docs/guides/worktrees/) or [recover from a failed change](/docs/guides/troubleshooting/).

See [Configuration](/docs/reference/configuration/) for targets and scripting, and [Files and storage](/docs/reference/files-and-storage/) for what to commit.
