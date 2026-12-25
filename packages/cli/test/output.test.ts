import { describe, expect, it } from "@effect/vitest";
import { stripVTControlCharacters, styleText } from "node:util";
import { CliOutput } from "effect/cli";
import { indent, row } from "../src/output/Output.js";
import { renderCompletedBatch } from "../src/output/ProgressOutput.js";
import { renderProjectContextReceipt } from "../src/output/ProjectContextOutput.js";

describe("terminal layout", () => {
  it("keeps single and batch results aligned and moves long labels below narrow rows", () => {
    const changed = { name: "技能-review", label: "Refreshed", changed: true };
    const current = { name: "app", label: "Unchanged", changed: false };
    const entries = [changed, current];
    const single = renderCompletedBatch({ entries: [changed], columns: 80, verb: "refreshed" });
    expect(single).toBe("✓ 技能-review    Refreshed");
    expect(renderCompletedBatch({ entries, columns: 80, verb: "refreshed" })).toBe(
      single + "\n✓ app            Unchanged\n\n1 refreshed  ·  1 unchanged",
    );
    const narrow = renderCompletedBatch({ entries: [changed], columns: 12 });
    expect(narrow).toBe("✓ 技能-revie\n  w\n    Refreshe\n    d");
  });

  it("lists only applied context skills and separates file impact from the total", () => {
    const report = renderProjectContextReceipt({
      target: { rootPath: "/app" },
      changes: { added: ["alpha", "beta"], updated: [], removed: [], catalogChanged: false },
    });
    expect(report).toContain(
      "PROJECT CONTEXT  2\n  /app\n\n✓ alpha    Added\n✓ beta     Added\n\n2 added\n\n  Updated AGENTS.md.",
    );
    expect(report).toContain("NEXT STEP\n  Review and commit");
  });

  it("preserves names and status at every width with and without ANSI", () => {
    const plain = "技能-review-with-a-long-name";
    const colored = styleText("cyan", plain, { validateStream: false });
    for (let columns = 16; columns <= 100; columns++) {
      for (const name of [plain, colored]) {
        const output = row({
          cells: [
            [name, 22],
            ["Copied", 12],
          ],
          last: "Update available",
          columns,
        });
        for (const line of output.split("\n")) {
          expect(CliOutput.displayWidth(line)).toBeLessThanOrEqual(columns);
          expect(line.startsWith("  ")).toBe(true);
        }
        const visible = stripVTControlCharacters(output);
        expect(visible.replaceAll(/\s/g, "")).toBe(plain + "CopiedUpdateavailable");
        const width = CliOutput.displayWidth(plain);
        const full = `  ${plain}  Copied      Update available`;
        const fits = columns >= width + 2 + 2 + 12 + "Update available".length;
        expect(visible === full).toBe(fits);
      }
    }
  });

  it("indents continuations and leaves unbounded output intact", () => {
    const text = "Read the full description";
    expect(indent({ text, spaces: 4, columns: 18 })).toBe("    Read the full\n    description");
    expect(indent({ text, spaces: 4, columns: 0 })).toBe("    " + text);
  });
});
