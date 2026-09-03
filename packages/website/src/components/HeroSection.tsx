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
        dotai is a command-line tool for installing reusable agent skills and synchronizing complete
        project context from local or Git-backed sources.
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
        <p>Discover a source</p>
        <code>
          <span>$</span> dotai skills discover ./skills-source
        </code>
        <p>Install a selected set</p>
        <code>
          <span>$</span> dotai skills install ./skills-source alpha beta
        </code>
        <p>Synchronize project context</p>
        <code>
          <span>$</span> dotai context sync --source ./skills-source
        </code>
        <div className={styles["cursor"]} aria-hidden="true">
          <span>$</span>
          <i />
        </div>
      </div>
    </div>
  </section>
);
