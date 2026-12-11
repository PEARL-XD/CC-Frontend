/* eslint-disable react-refresh/only-export-components */
import React, {
  createContext,
  useState,
  useEffect,
  useCallback,
  useRef,
} from "react";

export const AuthContext = createContext();

const REFRESH_INTERVAL = 15 * 60 * 1000;
const API_BASE_URL = import.meta.env.VITE_API_BASE_URL;

async function sessionRequest(url, options = {}) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15000);
  try {
    const response = await fetch(url, { ...options, signal: controller.signal });
    const data = response.ok ? await response.json() : null;
    return { ok: response.ok, status: response.status, statusText: response.statusText, data };
  } finally {
    clearTimeout(timeout);
  }
}

export function AuthProvider({ children }) {
  const [accessToken, commitAccessToken] = useState(null);
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);

  const isRefreshing = useRef(false);
  const refreshIntervalRef = useRef(null);
  const sessionVersion = useRef(0);
  const tokenRef = useRef(null);
  const profileRequests = useRef(new Map());
  const loadedProfileToken = useRef(null);

  const setAccessToken = useCallback((token) => {
    sessionVersion.current += 1;
    tokenRef.current = token;
    loadedProfileToken.current = null;
    commitAccessToken(token);
    setUser(null);
    setLoading(false);
  }, []);

  const clearAuth = useCallback(() => {
    setAccessToken(null);
    setUser(null);
  }, [setAccessToken]);

  const fetchUserProfile = useCallback(
    async (token) => {

      if (!token) {
        return false;
      }

      const version = sessionVersion.current;
      const requestKey = `${version}:${token}`;
      if (loadedProfileToken.current === token) return true;
      if (profileRequests.current.has(requestKey)) return profileRequests.current.get(requestKey);
      const isCurrent = () => version === sessionVersion.current && token === tokenRef.current;
      const request = (async () => {
        try {
          const response = await sessionRequest(`${API_BASE_URL}/api/me`, {
            headers: {
              Authorization: `Bearer ${token}`,
            },
          });

          if (response.ok) {
            const data = response.data;
            if (!isCurrent()) return false;
            loadedProfileToken.current = token;
            setUser(data.user);
            return true;
          }

          if (response.status === 401 || response.status === 403) {
            if (isCurrent()) clearAuth();
            return false;
          }

          console.error("Failed to fetch user profile:", response.statusText);
          return false;
        } catch (error) {
          console.error("Error fetching user profile:", error);
          return false;
        }
      })();
      profileRequests.current.set(requestKey, request);
      try { return await request; }
      finally { profileRequests.current.delete(requestKey); }
    },
    [clearAuth]
  );

  const fetchAccessToken = useCallback(async () => {
    if (isRefreshing.current) return false;
    isRefreshing.current = true;
    const version = sessionVersion.current;

    try {
      const response = await sessionRequest(`${API_BASE_URL}/api/refresh-token`, {
        method: "POST",
        credentials: "include",
      });

      if (version !== sessionVersion.current) return false;

      if (response.ok) {
        const data = response.data;
        if (version !== sessionVersion.current) return false;
        const newToken = data.accessToken;

        if (!newToken) {
          clearAuth();
          return false;
        }

        tokenRef.current = newToken;
        commitAccessToken(newToken);
        await fetchUserProfile(newToken);
        return true;
      }

      if (response.status === 401 || response.status === 403) {
        clearAuth();
        return false;
      }

      console.error("Failed to refresh access token:", response.statusText);
      return false;
    } catch (error) {
      console.error("Network error during access token refresh:", error);
      return false;
    } finally {
      isRefreshing.current = false;
      setLoading(false);
    }
  }, [clearAuth, fetchUserProfile]);

  useEffect(() => {
    fetchAccessToken();
  }, [fetchAccessToken]);

  useEffect(() => {
    if (!accessToken) {
      return;
    }

    fetchUserProfile(accessToken);
  }, [accessToken, fetchUserProfile]);

  useEffect(() => {
    if (!accessToken) {
      if (refreshIntervalRef.current) {
        clearInterval(refreshIntervalRef.current);
        refreshIntervalRef.current = null;
      }
      return;
    }

    refreshIntervalRef.current = setInterval(() => {
      void fetchAccessToken();
    }, REFRESH_INTERVAL);

    return () => {
      if (refreshIntervalRef.current) {
        clearInterval(refreshIntervalRef.current);
        refreshIntervalRef.current = null;
      }
    };
  }, [accessToken, fetchAccessToken]);

  const logout = async () => {
    clearAuth();
    try {
      await sessionRequest(`${API_BASE_URL}/api/logout`, {
        method: "POST",
        credentials: "include",
      });
    } catch {
      // Ignore logout network errors
    }

  };

  return (
    <AuthContext.Provider
      value={{
        accessToken,
        setAccessToken,
        user,
        setUser,
        loading,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}
