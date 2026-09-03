import { CapabilitiesSection } from "./components/CapabilitiesSection";
import { HeroSection } from "./components/HeroSection";
import { SafetySection } from "./components/SafetySection";
import { SiteFooter } from "./components/SiteFooter";
import { SiteHeader } from "./components/SiteHeader";
import { SourceStrip } from "./components/SourceStrip";
import { StartSection } from "./components/StartSection";
import { WorkflowSection } from "./components/WorkflowSection";
import styles from "./App.module.css";

export const githubUrl = "https://github.com/urban/dotai";

export const App = () => (
  <div className={styles["page"]}>
    <SiteHeader githubUrl={githubUrl} />
    <main id="top">
      <HeroSection githubUrl={githubUrl} />
      <SourceStrip />
      <CapabilitiesSection />
      <WorkflowSection />
      <SafetySection />
      <StartSection githubUrl={githubUrl} />
    </main>
    <SiteFooter githubUrl={githubUrl} />
  </div>
);
