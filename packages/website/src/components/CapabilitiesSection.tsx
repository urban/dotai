import shared from "./shared.module.css";
import styles from "./CapabilitiesSection.module.css";

const capabilities = [
  {
    eyebrow: "Skills",
    title: "Register once, activate selectively",
    body: "Register independent toolboxes, then link selected names into projects or take copies that advance only with explicit refresh.",
    detail: "registry · add · refresh · remove",
  },
  {
    eyebrow: "Context",
    title: "Update the context you choose",
    body: "Add tracked toolbox copies and AGENTS.md routes. Sync selected stale entries; skipped guidance stays installed until explicitly removed.",
    detail: "add · sync · remove · status",
  },
  {
    eyebrow: "References",
    title: "Keep source close at hand",
    body: "Manage reference repository checkouts globally, then link the ones a project needs under its local .dotai/repos directory.",
    detail: "init · add · list · update · link",
  },
];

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
