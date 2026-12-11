import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./index.css";
import App from "./App.jsx";
import { AuthProvider } from "./contexts/AuthContext.jsx";
import MeasurementConsent from "./components/MeasurementConsent.jsx";
import WebsiteVisitTracker from "./components/WebsiteVisitTracker.jsx";

createRoot(document.getElementById("root")).render(
  <StrictMode>
    <AuthProvider>
      <WebsiteVisitTracker />
      <App />
    </AuthProvider>
    <MeasurementConsent />
  </StrictMode>
);
