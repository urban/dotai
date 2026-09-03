import styles from "./SourceStrip.module.css";

const sources = ["Local paths", "file:// URLs", "GitHub", "GitLab", "SSH", "Git URLs"] as const;

export const SourceStrip = () => (
  <section className={styles["strip"]} aria-label="Supported source types">
    <span className={styles["label"]}>Source it from</span>
    <div className={styles["list"]}>
      {sources.map((source) => (
        <span key={source}>{source}</span>
      ))}
    </div>
  </section>
);
