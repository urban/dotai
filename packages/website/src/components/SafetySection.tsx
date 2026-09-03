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
        <span>provenance</span>
        <strong>dotai-lock.json</strong>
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
        Synchronization owns only its marked routing section, registry, and managed toolbox
        directories. Unrelated files and ordinary skill installations remain outside that boundary.
      </p>
      <ul>
        <li>Preview planned changes before confirmation</li>
        <li>Decline or quit without writing</li>
        <li>Inspect source availability and local drift with status</li>
      </ul>
    </div>
  </section>
);
