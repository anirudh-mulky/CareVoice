import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "@/app/App";
import { registerServiceWorker } from "@/shared/pwa";
import "@fontsource-variable/instrument-sans";
import "@fontsource-variable/newsreader";
import "./index.css";

const root = document.getElementById("root");
if (!root) throw new Error("Root element #root not found");

registerServiceWorker();

createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
