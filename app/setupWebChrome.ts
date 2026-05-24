import { theme } from "./utils/theme";

const STYLE_ID = "kalshi-web-chrome";

/** Paint html/body/#root black so fast scroll / overscroll does not flash white on web. */
export function setupWebChrome(): void {
  if (typeof document === "undefined") return;

  const bg = theme.screen;

  if (!document.getElementById(STYLE_ID)) {
    const style = document.createElement("style");
    style.id = STYLE_ID;
    style.textContent = `
      html, body, #root {
        background-color: ${bg} !important;
        min-height: 100%;
      }
      body {
        overscroll-behavior: none;
      }
    `;
    document.head.appendChild(style);
  }

  document.documentElement.style.backgroundColor = bg;
  document.body.style.backgroundColor = bg;
  const root = document.getElementById("root");
  if (root) {
    root.style.backgroundColor = bg;
    root.style.minHeight = "100%";
  }
}
