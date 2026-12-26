# Your first skill

Create a code review skill, register it in your personal library and activate it in a sample project.

## Create the skill

[Install dotai](/docs/installation/) first. Run `dotai registry list` before you begin. If `code-review` is already registered, stop here to protect that registration.

Use the same terminal for each step. Stop if any command fails. Create a temporary workspace to keep the example separate from your projects.

```sh
workspace="$(mktemp -d)" &&
cd "$workspace" &&
mkdir -p my-skills/skills/code-review app &&
cat > my-skills/skills/code-review/SKILL.md <<'EOF'
---
name: code-review
description: Review code changes for correctness and missing tests.
---

Review the change and its surrounding code. Report actionable findings
with file references, and explain when no actionable findings remain.
EOF
```

The `name` matches the directory. The description helps the agent decide when to use the instructions below it.

## Register the skill

Switch to the sample project and check which skills dotai can find in the neighboring library.

```sh
cd app &&
dotai registry discover ../my-skills
```

Look for `code-review`. Registration saves the source location in your personal library and leaves the project unchanged.

```sh
dotai registry register ../my-skills code-review &&
dotai registry list
```

Stop if registration fails. Only continue with the entry you just created.

## Activate it in the project

Add the registered skill to the current project. By default, dotai creates a live link.

```sh
dotai skills add code-review &&
dotai skills list &&
cat .agents/skills/code-review/SKILL.md
```

Look for `code-review` marked **Linked** and the instructions you wrote. An agent that reads `.agents/skills/` can now use the skill. Reload its instructions if needed and ask it to use `code-review` to review a change.

## Finish the example

Only remove the link and registration you created above. Do this before leaving the example so your library won’t point to a missing directory later.

```sh
dotai skills remove code-review &&
dotai registry unregister code-review
```

To use the skill in your own projects, keep the `my-skills` directory in a permanent location and repeat registration and activation with that path.
