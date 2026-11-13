import shared from "./shared.module.css";
import styles from "./HeroSection.module.css";

type HeroSectionProps = {
  readonly githubUrl: string;
};

export const HeroSection = ({ githubUrl }: HeroSectionProps) => (
  <section className={`${shared["shell"]} ${styles["hero"]}`} aria-labelledby="hero-title">
    <div className={styles["copy"]}>
      <p className={styles["kicker"]}>Bun 1.4+ · Effect v4</p>
      <h1 id="hero-title">
        Give coding agents a <em>better working set.</em>
      </h1>
      <p className={styles["summary"]}>
        Register reusable skills from local or Git-backed sources, activate them selectively, and
        update copied project context when you choose.
      </p>
      <div className={styles["actions"]}>
        <a className={`${shared["button"]} ${shared["primaryButton"]}`} href="#start">
          Get started <span aria-hidden="true">↓</span>
        </a>
        <a className={shared["button"]} href={`${githubUrl}#readme`}>
          Read the documentation
        </a>
      </div>
    </div>

    <div className={styles["terminal"]} role="group" aria-label="Example dotai commands">
      <div className={styles["terminalBar"]}>
        <div className={styles["terminalDots"]} aria-hidden="true">
          <span />
          <span />
          <span />
        </div>
        <span>~/your-project</span>
        <span className={styles["terminalState"]}>ready</span>
      </div>
      <div className={styles["terminalBody"]}>
        <p>Register independent skills</p>
        <code>
          <span>$</span> dotai registry register ./skills-source alpha
        </code>
        <p>Link a registered name</p>
        <code>
          <span>$</span> dotai skills add alpha
        </code>
        <p>Add tracked project context</p>
        <code>
          <span>$</span> dotai context add --registry
        </code>
        <div className={styles["cursor"]} aria-hidden="true">
          <span>$</span>
          <i />
        </div>
      </div>
    </div>
  </section>
);
