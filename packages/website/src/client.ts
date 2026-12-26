const root = document.documentElement;
const theme = document.querySelector<HTMLButtonElement>("#theme");
const dark = window.matchMedia("(prefers-color-scheme: dark)");
const currentDark = () =>
  root.dataset["theme"] === "dark" || (root.dataset["theme"] === undefined && dark.matches);
const refresh = () => theme?.setAttribute("aria-pressed", String(currentDark()));
if (theme !== null) {
  try {
    const choice = localStorage.getItem("dotai-theme");
    if (choice === "light" || choice === "dark") {
      root.dataset["theme"] = choice;
    }
  } catch {
    // Private browsing can disable storage.
  }
  refresh();
  dark.addEventListener("change", refresh);
  theme.addEventListener("click", () => {
    const scheme = currentDark() ? "light" : "dark";
    root.dataset["theme"] = scheme;
    refresh();
    try {
      localStorage.setItem("dotai-theme", scheme);
    } catch {
      // Retain the selected theme for this page.
    }
  });
  theme.hidden = false;
}

const message = document.querySelector('[role="status"]');
let timer: number | undefined;
const notify = (text: string) => {
  if (message === null) {
    return;
  }
  message.textContent = text;
  window.clearTimeout(timer);
  timer = window.setTimeout(() => {
    message.textContent = "";
  }, 3000);
};

const source = document.querySelector<HTMLAnchorElement>("a.source");
if (navigator.clipboard?.writeText !== undefined) {
  document.querySelectorAll<HTMLButtonElement>("button.copy").forEach((button) => {
    const code = button.closest("figure")?.querySelector("code") ?? undefined;
    const read = () => {
      if (code !== undefined) {
        return Promise.resolve(code.textContent);
      }
      if (source === null) {
        return Promise.reject(new Error("Missing Markdown"));
      }
      return window.fetch(source.href).then((response) => {
        if (!response.ok) {
          throw new Error("Markdown unavailable");
        }
        return response.text();
      });
    };
    button.addEventListener("click", () => {
      button.disabled = true;
      read()
        .then((text) => navigator.clipboard.writeText(text))
        .then(
          () => notify(code !== undefined ? "Code copied" : "Markdown copied"),
          () =>
            notify(
              code !== undefined
                ? "Select the code to copy it manually."
                : "Open View .md to copy manually.",
            ),
        )
        .finally(() => {
          button.disabled = false;
        });
    });
    button.hidden = false;
  });
}
