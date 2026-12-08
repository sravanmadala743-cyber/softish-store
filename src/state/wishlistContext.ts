import { createContext } from "react";

export type WishlistContextValue = { ids: string[]; error: string; contains: (id: string) => boolean; toggle: (id: string) => Promise<void> };
export const WishlistContext = createContext<WishlistContextValue | null>(null);
