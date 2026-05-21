import React from "react";
import ReactDOM from "react-dom/client";
import { QuickCapture } from "@/components/QuickCapture";
import "./App.css";

ReactDOM.createRoot(document.getElementById("quick-capture-root")!).render(
  <React.StrictMode>
    <QuickCapture />
  </React.StrictMode>
);
