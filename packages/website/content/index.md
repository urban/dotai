# Introduction

dotai is a command-line tool for sharing agent skills, project guidance and reference repositories across your projects.

## A skill you can reuse

Say you want your coding agent to flag missing tests whenever it reviews a change. Write that instruction once in a `SKILL.md` file and register the skill in your personal library.

In each project that needs it, run the same command.

```sh
dotai skills add code-review
```

dotai links the skill into `.agents/skills/`. Edit the original instructions and every linked project sees the change.

## What to share

- **Skills** give an agent a repeatable task. Link a skill for live edits or copy it to keep a project on a particular version.
- **Context** puts guidance in Git alongside your code. Routes in `AGENTS.md` tell agents when to read it.
- **Reference repositories** give agents local examples to inspect. Clone a repository once and link it into several projects.

## Get started

[Install dotai](/docs/installation/) and [create your first skill](/docs/first-skill/). If you already have a skill library, see [how it works](/docs/how-it-works/) to choose between links, copies and tracked context. Look up flags and examples in the [command reference](/docs/reference/).
