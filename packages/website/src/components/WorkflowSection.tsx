import shared from "./shared.module.css";
import styles from "./WorkflowSection.module.css";

const workflow = [
  {
    number: "01",
    title: "Point to a source",
    body: "Use a local directory, file URL, GitHub or GitLab shorthand, SSH source, or Git URL.",
  },
  {
    number: "02",
    title: "Choose deliberately",
    body: "Select skills interactively, or name exactly what should be installed from the command line.",
  },
  {
    number: "03",
    title: "Record provenance",
    body: "dotai stores source and dependency information in its lock file so later updates know where to look.",
  },
  {
    number: "04",
    title: "Review change",
    body: "Project-context synchronization previews additions, replacements, retained items, and deletions before writing.",
  },
] as const;

export const WorkflowSection = () => (
  <section className={styles["section"]} id="workflow" aria-labelledby="workflow-title">
    <div className={`${shared["shell"]} ${styles["shell"]}`}>
      <div className={styles["intro"]}>
        <p className={styles["eyebrow"]}>An inspectable workflow</p>
        <h2 id="workflow-title">From source to working context.</h2>
        <p>
          dotai keeps selection explicit and records the information it needs to update what was
          installed later.
        </p>
      </div>
      <ol className={styles["list"]}>
        {workflow.map((step) => (
          <li key={step.number}>
            <span className={styles["number"]}>{step.number}</span>
            <div>
              <h3>{step.title}</h3>
              <p>{step.body}</p>
            </div>
          </li>
        ))}
      </ol>
    </div>
  </section>
);
