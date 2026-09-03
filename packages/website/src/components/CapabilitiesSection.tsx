import shared from "./shared.module.css";
import styles from "./CapabilitiesSection.module.css";

const capabilities = [
  {
    eyebrow: "Skills",
    title: "Install what an agent needs",
    body: "Discover skills, choose the useful ones, and install their dependencies into local or global .agents/skills directories.",
    detail: "discover · install · update · uninstall",
  },
  {
    eyebrow: "Context",
    title: "Synchronize the complete set",
    body: "Keep project guidance under .agents/context/project-skills and maintain its ownership registry and AGENTS.md routes together.",
    detail: "sync · status · drift reporting",
  },
  {
    eyebrow: "References",
    title: "Keep source close at hand",
    body: "Manage reference repository checkouts globally, then link the ones a project needs under its local .dotai/repos directory.",
    detail: "init · add · list · update · link",
  },
] as const;

export const CapabilitiesSection = () => (
  <section
    className={`${shared["shell"]} ${styles["section"]}`}
    id="capabilities"
    aria-labelledby="capabilities-title"
  >
    <div className={styles["heading"]}>
      <p className={shared["eyebrow"]}>One CLI, distinct lifecycles</p>
      <h2 id="capabilities-title">Own the inputs to agent work.</h2>
      <p>
        Skills, tracked project context, and reference repositories stay separate, each with an
        interface shaped around what it manages.
      </p>
    </div>
    <div className={styles["grid"]}>
      {capabilities.map((capability, index) => (
        <article className={styles["card"]} key={capability.eyebrow}>
          <div className={styles["index"]} aria-hidden="true">
            0{index + 1}
          </div>
          <p className={styles["cardEyebrow"]}>{capability.eyebrow}</p>
          <h3>{capability.title}</h3>
          <p>{capability.body}</p>
          <div className={styles["detail"]}>{capability.detail}</div>
        </article>
      ))}
    </div>
  </section>
);
