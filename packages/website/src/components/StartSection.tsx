import shared from "./shared.module.css";
import styles from "./StartSection.module.css";

type StartSectionProps = {
  readonly githubUrl: string;
};

export const StartSection = ({ githubUrl }: StartSectionProps) => (
  <section className={styles["section"]} id="start" aria-labelledby="start-title">
    <div className={styles["shell"]}>
      <div>
        <p className={styles["eyebrow"]}>Start from a checkout</p>
        <h2 id="start-title">See what dotai can manage.</h2>
        <p>Install dependencies with Bun, then open the CLI help from the monorepo root.</p>
      </div>
      <div className={styles["command"]}>
        <code>bun install</code>
        <code>bun run cli -- --help</code>
      </div>
      <a className={`${shared["button"]} ${styles["button"]}`} href={githubUrl}>
        View the repository <span aria-hidden="true">↗</span>
      </a>
    </div>
  </section>
);
