import React from "react";
import ReactDOM from "react-dom/client";
import { TaskPanel } from "../task/TaskPanel";
ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode><div className="hush-task-shell"><p style={{ margin: "8px 12px 0", fontSize: 12 }}><a href="https://github.com/lokeshpapana/hush/blob/dot/hush-edge-store-candidate-20261229/store-assets/PRIVACY.md" target="_blank" rel="noopener noreferrer" style={{ color: "#6ee7cc", textDecoration: "underline" }}>Privacy notice</a> · Review how page data is used.</p><TaskPanel /></div></React.StrictMode>
);
