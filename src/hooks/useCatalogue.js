import { useEffect, useState } from "react";
import { sortSectionsByPriority } from "../utils/categoryMeta";

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL;
const EMPTY_BANNER = { enabled: false, title: "", message: "", tone: "info" };

export default function useCatalogue() {
  const [sections, setSections] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [banner, setBanner] = useState(EMPTY_BANNER);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 15000);

    async function loadItems() {
      try {
        const response = await fetch(`${API_BASE_URL}/api/items`, { signal: controller.signal });
        if (!response.ok) throw new Error("Catalogue request failed");
        const data = await response.json();
        if (!Array.isArray(data) || data.some((section) =>
          !section || typeof section.title !== "string" || !Array.isArray(section.articles))) {
          throw new Error("Invalid catalogue response");
        }
        if (active) setSections(sortSectionsByPriority(data));
      } catch {
        if (active) setError("Could not load the menu right now. Please try again.");
      } finally {
        if (active) setLoading(false);
      }
    }

    async function loadBanner() {
      try {
        const response = await fetch(`${API_BASE_URL}/api/storefront`, { signal: controller.signal });
        if (!response.ok) return;
        const { settings } = await response.json();
        if (active && settings && typeof settings === "object") {
          setBanner({
            enabled: settings.bannerEnabled === true,
            title: String(settings.bannerTitle || ""),
            message: String(settings.bannerMessage || ""),
            tone: String(settings.bannerTone || "info"),
          });
        }
      } catch {
        // A missing optional announcement must not hide or delay the menu.
      }
    }

    Promise.allSettled([loadItems(), loadBanner()]).finally(() => clearTimeout(timeout));
    return () => {
      active = false;
      clearTimeout(timeout);
      controller.abort();
    };
  }, [attempt]);

  function retry() {
    setLoading(true);
    setError("");
    setAttempt((value) => value + 1);
  }

  return { sections, loading, error, banner, retry };
}
