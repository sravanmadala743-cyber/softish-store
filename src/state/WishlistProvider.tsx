import { useCallback, useEffect, useMemo, useState, type PropsWithChildren } from "react";
import { supabase } from "../lib/supabase";
import { useAuth } from "./authContext";
import { WishlistContext } from "./wishlistContext";

const EMPTY_IDS: string[] = [];

export function WishlistProvider({ children }: PropsWithChildren) {
  const { user } = useAuth();
  const userId = user?.id ?? null;
  const [wishlist, setWishlist] = useState<{ userId: string | null; ids: string[]; error: string }>({ userId: null, ids: [], error: "" });
  const ids = userId && wishlist.userId === userId ? wishlist.ids : EMPTY_IDS;
  const error = userId && wishlist.userId === userId ? wishlist.error : "";

  useEffect(() => {
    let active = true;
    if (!userId || !supabase) return () => { active = false; };
    void supabase.from("wishlist").select("product_id").eq("user_id", userId).then(({ data, error: readError }) => {
      if (!active) return;
      setWishlist({ userId, ids: data?.map((row) => row.product_id) ?? [], error: readError?.message ?? "" });
    });
    return () => { active = false; };
  }, [userId]);

  const toggle = useCallback(async (id: string) => {
    if (!userId || !supabase) return;
    const wasSaved = ids.includes(id);
    setWishlist((current) => {
      const currentIds = current.userId === userId ? current.ids : [];
      return { userId, ids: wasSaved ? currentIds.filter((entry) => entry !== id) : [...currentIds, id], error: "" };
    });
    const result = wasSaved
      ? await supabase.from("wishlist").delete().eq("user_id", userId).eq("product_id", id)
      : await supabase.from("wishlist").insert({ user_id: userId, product_id: id });
    if (result.error) {
      setWishlist((current) => {
        const currentIds = current.userId === userId ? current.ids : [];
        return { userId, ids: wasSaved ? [...new Set([...currentIds, id])] : currentIds.filter((entry) => entry !== id), error: result.error.message };
      });
    }
  }, [ids, userId]);

  const value = useMemo(() => ({ ids, error, contains: (id: string) => ids.includes(id), toggle }), [ids, error, toggle]);
  return <WishlistContext.Provider value={value}>{children}</WishlistContext.Provider>;
}
