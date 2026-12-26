const theme = document.querySelector<HTMLFieldSetElement>("footer fieldset");
if (theme !== null) {
  const root = document.documentElement;
  const options = theme.querySelectorAll<HTMLInputElement>('input[name="theme"]');
  const key = "dotai-theme";
  const select = (choice: string | null) => {
    if (choice === "light" || choice === "dark") {
      root.dataset["theme"] = choice;
    } else {
      delete root.dataset["theme"];
    }
    options.forEach((option) => {
      option.checked = option.value === (root.dataset["theme"] ?? "system");
    });
  };
  const restore = () => {
    try {
      select(localStorage.getItem(key));
    } catch {
      // Storage can be disabled. Keep the choice for this page.
      select(root.dataset["theme"] ?? "system");
    }
  };
  restore();
  window.addEventListener("pageshow", (event) => {
    if (event.persisted) {
      restore();
    }
  });
  options.forEach((option) => {
    option.addEventListener("change", () => {
      select(option.value);
      try {
        if (option.value === "system") {
          localStorage.removeItem(key);
        } else {
          localStorage.setItem(key, option.value);
        }
      } catch {
        // The current page still reflects the selection.
      }
    });
  });
  theme.hidden = false;
}

const sidebar = document.querySelector(".sidebar");
if (sidebar !== null) {
  const current = sidebar.querySelector<HTMLAnchorElement>('a[aria-current="page"]');
  if (
    current !== null &&
    current.getBoundingClientRect().bottom > sidebar.getBoundingClientRect().bottom
  ) {
    const sectionTop = current.closest("details")?.offsetTop ?? 0;
    const centered = current.offsetTop - (sidebar.clientHeight - current.offsetHeight) / 2;
    sidebar.scrollTop = Math.max(sectionTop, centered);
  }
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
