# How it works

Your personal registry records where skills live. Each project chooses which skills to use and how to receive updates.

## Sources and registration

A skill directory contains `SKILL.md` and any scripts, examples or assets the instructions need. Register the directory from a local library or a Git source. One registration can serve many projects.

Run `dotai registry list --verbose` to see the sources in your library. Run `dotai skills list --verbose` from a project to see its active skills.

## Links and copies

**Link** a skill when you want changes to reach every linked project. A local edit is visible through the link immediately. For a managed Git source, run `dotai registry update` with the skill name to bring in upstream changes.

**Copy** a skill when you want to pick the moment a project receives an update. For example, in a fresh project with `code-review` registered, add an independent copy.

```sh
dotai skills add code-review --copy
```

After the source changes, run `dotai skills refresh code-review` to update the copy.

## Guidance for teammates

A live link points to a location on your machine. To share guidance through Git, use `dotai context`. It copies selected material into the project and adds routes to `AGENTS.md`. Review the changes and commit them with the project.

## Local references

Use `dotai repos` to keep a shared checkout of a dependency or example project. Link it into each project where the agent needs to read the source. Updating the shared checkout changes what all of those projects see.
