import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "@fontsource-variable/geist";
import "@fontsource-variable/geist-mono";
import "./index.css";
import App from "./App";
import { connect } from "./lib/api";
import { startDesktop } from "./lib/desktop";
import { startListening } from "./lib/speech";

startDesktop();
startListening();
connect();
createRoot(document.getElementById("root")!).render(<StrictMode><App /></StrictMode>);
