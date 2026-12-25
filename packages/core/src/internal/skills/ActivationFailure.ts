/** A rejected plan and a partly applied batch need different recovery messages. */
export const activationFailure = (input: {
  readonly failed: string;
  readonly completed: ReadonlyArray<{ readonly name: string; readonly status: string }>;
  readonly published: boolean;
}) => {
  if (!input.published && input.completed.length === 0) {
    return input.failed === "preflight"
      ? "No skills completed."
      : `Failed on ${input.failed}. No skills completed.`;
  }
  const done = input.completed.map((entry) => `${entry.name} (${entry.status})`).join(", ");
  return `Completed: ${done || "none"}. Failed: ${input.failed}. Later skills were not completed.`;
};
