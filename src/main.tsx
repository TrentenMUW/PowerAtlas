import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import "./styles.css";

ReactDOM.createRoot(document.getElementById("root")!).render(<React.StrictMode><App /></React.StrictMode>);

// Offline caching is only needed on the web; the desktop app already bundles every file.
// Draft previews are never cached, so stale unreviewed data cannot linger in a browser.
if (import.meta.env.PROD && import.meta.env.MODE !== "drafts" && "serviceWorker" in navigator && /^https?:$/.test(location.protocol)) {
    window.addEventListener("load", () => {
        navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`, { updateViaCache: "none" }).catch((error: unknown) => {
            console.error("Offline support could not be enabled.", error);
        });
    });
}
