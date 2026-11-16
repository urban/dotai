---
"@urban/dotai": minor
"@urban/dotai-core": minor
---

Extract reusable Registry, Skills, ProjectContext and Repos Effect services into
`@urban/dotai-core`. Keep `@urban/dotai` as the CLI adapter and publish both on one
coordinated release train. Verify packed packages with an isolated public consumer
and CLI smoke workflows before publication.
