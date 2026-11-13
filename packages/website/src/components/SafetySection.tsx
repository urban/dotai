import shared from "./shared.module.css";
import styles from "./SafetySection.module.css";

export const SafetySection = () => (
  <section className={`${shared["shell"]} ${styles["section"]}`} aria-labelledby="safety-title">
    <div className={styles["visual"]} aria-hidden="true">
      <div className={`${styles["pathCard"]} ${styles["mainCard"]}`}>
        <span>tracked context</span>
        <strong>.agents/context/</strong>
      </div>
      <div className={`${styles["pathCard"]} ${styles["topCard"]}`}>
        <span>copied toolboxes</span>
        <strong>project-skills/</strong>
      </div>
      <div className={`${styles["pathCard"]} ${styles["bottomCard"]}`}>
        <span>routing</span>
        <strong>AGENTS.md</strong>
      </div>
      <div className={`${styles["connector"]} ${styles["connectorOne"]}`} />
      <div className={`${styles["connector"]} ${styles["connectorTwo"]}`} />
    </div>
    <div className={styles["copy"]}>
      <p className={shared["eyebrow"]}>Reviewable by design</p>
      <h2 id="safety-title">Project context stays visible in Git.</h2>
      <p>
        Context owns its marked routing section, ownership manifest, and copied toolboxes. Ordinary
        activations have a separate lifecycle; unrelated files stay outside context ownership.
      </p>
      <ul>
        <li>Preview planned changes before confirmation</li>
        <li>Decline or quit without writing</li>
        <li>Skip updates without removing installed guidance</li>
        <li>Inspect source availability and local drift without fetching</li>
      </ul>
    </div>
  </section>
);
