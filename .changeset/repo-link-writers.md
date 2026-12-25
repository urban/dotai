---
"@urban/dotai": patch
"@urban/dotai-core": patch
---

Serialize repository link changes across projects sharing a home so concurrent links remain registered and `dotai repos delete` can clean them up. Report occupied locks and preserve existing registry data on failed saves.
