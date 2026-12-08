import { createContext, useContext } from "react";
import type { Product } from "../data/products";

export type ProductContextValue = { products: Product[]; loading: boolean; error: string; refresh: () => Promise<void> };
export const ProductContext = createContext<ProductContextValue | null>(null);

export function useProducts() {
  const context = useContext(ProductContext);
  if (!context) throw new Error("useProducts must be used inside ProductProvider");
  return context;
}
