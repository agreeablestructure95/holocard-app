import "@fontsource-variable/libre-baskerville/index.css";
import "@fontsource-variable/libre-baskerville/wght-italic.css";
import "@fontsource-variable/bodoni-moda/index.css";
import "@fontsource-variable/bodoni-moda/wght-italic.css";
import "@fontsource-variable/jost/index.css";
import "@fontsource-variable/unbounded/index.css";
import "@fontsource/courier-prime/400.css";
import "@fontsource/courier-prime/700.css";
import { createRoot } from "react-dom/client";
import { App } from "./ui/App.tsx";
import "./ui/app.css";

createRoot(document.getElementById("root")!).render(<App />);
