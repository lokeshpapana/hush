import React from "react";
import ReactDOM from "react-dom/client";
import { TaskPanel } from "../task/TaskPanel";
ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode><div className="hush-task-shell"><TaskPanel /></div></React.StrictMode>
);
