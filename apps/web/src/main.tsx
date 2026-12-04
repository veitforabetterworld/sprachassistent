import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import { VeitThemeProvider } from "@veit/react-theme";
import { App } from "./App";
import "./tailwind.css";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <VeitThemeProvider>
      <BrowserRouter>
        <App />
      </BrowserRouter>
    </VeitThemeProvider>
  </StrictMode>,
);
