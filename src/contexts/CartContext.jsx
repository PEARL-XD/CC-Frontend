/* eslint-disable react-refresh/only-export-components */
import { createContext, useContext, useEffect, useState, useSyncExternalStore } from "react";
import axios from "axios";
import { AuthContext } from "./AuthContext.jsx";
import { createCartStore } from "../utils/cartStore.js";

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL;
const CartContext = createContext(null);

export function CartProvider({ children }) {
  const { user, accessToken } = useContext(AuthContext);
  const userId = user?._id ?? user?.id;
  const [store] = useState(() => createCartStore(async (path, body, token) => {
    const { data } = await axios({
      url: `${API_BASE_URL}/api${path}`,
      method: body === undefined ? "GET" : "POST",
      data: body,
      headers: { Authorization: `Bearer ${token}` },
      timeout: 20000,
    });
    return data;
  }));
  const state = useSyncExternalStore(store.subscribe, store.getSnapshot);

  useEffect(() => { store.setSession(userId, accessToken); }, [store, userId, accessToken]);

  return <CartContext.Provider value={{ ...state, addItem: store.addItem, removeItem: store.removeItem,
    updateQuantity: store.updateQuantity, clearCart: store.clearCart, reloadCart: store.reload }}>
    {children}
  </CartContext.Provider>;
}

export function useCart() {
  const ctx = useContext(CartContext);
  if (!ctx) throw new Error("useCart must be used within CartProvider");
  return ctx;
}
