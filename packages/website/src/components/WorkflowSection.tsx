import shared from "./shared.module.css";
import styles from "./WorkflowSection.module.css";

const workflow = [
  {
    number: "01",
    title: "Register independent skills",
    body: "Use a live local development source or managed Git content. Registration alone activates nothing.",
  },
  {
    number: "02",
    title: "Choose deliberately",
    body: "Link registered names in chosen projects, or take independent copies with --copy. Each target owns its selection.",
  },
  {
    number: "03",
    title: "Advance explicitly",
    body: "Local edits reach linked projects immediately. Registry updates, copy refreshes, and context sync remain separate actions.",
  },
  {
    number: "04",
    title: "Review change",
    body: "Context additions, selected stale updates, and explicit removals each require preview and confirmation. Skipping an update preserves it.",
  },
];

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
