if (import.meta.env.DEV) {
  void import("react-grab");
}

import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import { App } from "./App";

const rootElement = globalThis.document.getElementById("root");

if (rootElement instanceof HTMLElement) {
  createRoot(rootElement).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
} else {
  globalThis.document.body.textContent = "dotai could not start.";
}
