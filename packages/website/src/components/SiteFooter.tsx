import styles from "./SiteFooter.module.css";

type SiteFooterProps = {
  readonly githubUrl: string;
};

export const SiteFooter = ({ githubUrl }: SiteFooterProps) => (
  <footer className={styles["footer"]}>
    <p>Skills and project context for coding agents.</p>
    <a href={githubUrl}>GitHub ↗</a>
  </footer>
);
