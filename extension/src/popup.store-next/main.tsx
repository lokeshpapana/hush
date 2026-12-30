import React from "react";
import ReactDOM from "react-dom/client";
import {SidePanelBoundary} from "../panel/SidePanelBoundary";
import {enablePanelTarget} from "../panel/target";
enablePanelTarget();
ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode><SidePanelBoundary privacyUrl="https://github.com/lokeshpapana/hush/blob/dot/hush-local-speech-sidepanel-review-20261230/store-assets/PRIVACY_1_1.md" /></React.StrictMode>
);
