import styles from "./SiteHeader.module.css";

type SiteHeaderProps = {
  readonly githubUrl: string;
};

export const SiteHeader = ({ githubUrl }: SiteHeaderProps) => (
  <header className={styles["header"]}>
    <nav className={styles["nav"]} aria-label="Primary navigation">
      <a href="#capabilities">Capabilities</a>
      <a href="#workflow">Workflow</a>
      <a href="#start">Get started</a>
    </nav>
    <a className={styles["githubLink"]} href={githubUrl}>
      GitHub <span aria-hidden="true">↗</span>
    </a>
  </header>
);
