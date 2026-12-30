import React from "react";
import ReactDOM from "react-dom/client";
import {TaskShell} from "../task/TaskPanel";
import "../task/dev-shell.css";
ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode><TaskShell privacyUrl="https://github.com/lokeshpapana/hush/blob/dot/hush-edge-store-next-20261230/store-assets/PRIVACY_1_1.md" /></React.StrictMode>
);
