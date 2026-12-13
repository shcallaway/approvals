import { syncSystemTheme } from "@shcallaway/gui";
import { tokens } from "@shcallaway/gui/tokens";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import { App } from "./App";
import { registerServiceWorker } from "./lib/push";
import "./index.css";

syncSystemTheme();
// Browser chrome colour from the design tokens (a <meta> can't read CSS variables).
for (const scheme of ["light", "dark"] as const) {
  const meta = document.createElement("meta");
  meta.name = "theme-color";
  meta.content = tokens.colorHex[scheme].background;
  meta.media = `(prefers-color-scheme: ${scheme})`;
  document.head.append(meta);
}
registerServiceWorker();

const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: 1, refetchOnWindowFocus: true } },
});

const rootEl = document.getElementById("root");
if (!rootEl) throw new Error("missing #root element");
createRoot(rootEl).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <App />
      </BrowserRouter>
    </QueryClientProvider>
  </StrictMode>,
);
