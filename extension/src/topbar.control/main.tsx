import React from "react";
import ReactDOM from "react-dom/client";
import {TopbarControlBoundary} from "../panel/TopbarControlBoundary";
import {enablePanelTarget} from "../panel/target";
enablePanelTarget();
const token=/^#[a-f0-9-]{36}$/.test(location.hash)?location.hash.slice(1):"";
ReactDOM.createRoot(document.getElementById("root")!).render(<React.StrictMode><TopbarControlBoundary token={token}/></React.StrictMode>);
