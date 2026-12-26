---
"@urban/dotai": patch
"@urban/dotai-core": patch
---

Keep the writer lock through an interrupted registry change, skill installation, refresh, removal or project move. Finish the current change before stopping so a late write cannot overwrite a later command's changes.
