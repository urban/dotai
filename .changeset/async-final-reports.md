---
"@urban/dotai": patch
"@urban/dotai-core": patch
---

Use the same final report rows for single and batch operations, including every `dotai repos` command. Resolve `github:` and `gitlab:` skill sources with optional Git refs. Repository commands now exit with status 1 on operational failures. A completed `repos update` reports skipped checkouts separately from unchanged ones and exits successfully.
