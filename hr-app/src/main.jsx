import React from "react";
import { createRoot } from "react-dom/client";
import App from "./app.jsx";
import { bootstrapAuth } from "./auth.jsx";
import { mountVersionBadge } from "./version-badge.js";
import "./styles.css";
import "./modal-a11y.js";

bootstrapAuth().finally(() => {
  createRoot(document.getElementById("root")).render(
    <React.StrictMode>
      <App />
    </React.StrictMode>
  );
  mountVersionBadge();
});
