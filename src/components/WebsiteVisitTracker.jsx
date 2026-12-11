import { useContext, useEffect } from "react";
import { AuthContext } from "../contexts/AuthContext.jsx";
import { createWebsiteVisitTracker } from "../utils/websiteVisits.js";

const track = createWebsiteVisitTracker({ apiBase: import.meta.env.VITE_API_BASE_URL || "" });

export default function WebsiteVisitTracker() {
  const { accessToken, user, loading } = useContext(AuthContext);
  const userId = user?._id || user?.id || null;

  useEffect(() => {
    let lastActivity = 0;
    function record() {
      if (loading || document.visibilityState === "hidden") return;
      const time = Date.now();
      if (time - lastActivity < 1000) return;
      lastActivity = time;
      void track({ accessToken, userId, loading, visible: document.visibilityState !== "hidden" });
    }
    record();
    const events = ["focus", "pageshow", "online", "pointerdown", "keydown", "scroll"];
    events.forEach((event) => window.addEventListener(event, record, { passive: true }));
    document.addEventListener("visibilitychange", record);
    return () => {
      events.forEach((event) => window.removeEventListener(event, record));
      document.removeEventListener("visibilitychange", record);
    };
  }, [accessToken, userId, loading]);

  return null;
}
