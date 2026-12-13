import { useCallback, useEffect, useMemo, useState, type PropsWithChildren } from "react";
import type { Product, ProductType, LicenseType } from "../data/products";
import { supabase } from "../lib/supabase";
import { ProductContext } from "./productContext";

type ProductRow = {
  id: string; slug: string; name: string; developer: string; category: string;
  type: ProductType; genres: string[] | null; operating_systems: string[] | null;
  license: string | null; license_type: LicenseType | null; official_website: string | null; external_checkout_url: string | null;
  short_description: string; description: string; version: string | null;
  banner_path: string | null; icon_path: string | null; screenshot_paths: string[] | null;
  pricing_status: "unlisted" | "free" | "paid"; price_amount_minor: number | null; pricing_currency: string;
  created_at: string; status: "active";
};

function fromRow(row: ProductRow): Product {
  return {
    id: row.id, slug: row.slug, name: row.name, description: row.short_description, detailedDescription: row.description,
    developer: row.developer, category: row.category, type: row.type,
    genres: row.genres ?? [], operatingSystems: row.operating_systems ?? [],
    license: row.license ?? "Not provided", licenseType: row.license_type ?? "unknown",
    licenseUrl: null,
    price: row.pricing_status === "paid"
      ? { kind: "paid", amount: row.price_amount_minor === null ? null : row.price_amount_minor / 100, currency: row.pricing_currency }
      : row.pricing_status === "free" ? { kind: "free" } : { kind: "not-listed" },
    distributionType: row.pricing_status === "unlisted" ? "listing-only" : row.pricing_status === "paid" ? "external-checkout" : "softish-hosted",
    officialWebsite: row.official_website, externalCheckoutUrl: row.external_checkout_url, officialDownloadUrl: null, artwork: "listing",
    artworkUrl: row.banner_path && supabase
      ? supabase.storage.from("published-product-banners").getPublicUrl(row.banner_path).data.publicUrl
      : null,
    iconUrl: row.icon_path && supabase
      ? supabase.storage.from("published-product-banners").getPublicUrl(row.icon_path).data.publicUrl
      : null,
    screenshots: (row.screenshot_paths ?? []).flatMap((path) => supabase
      ? [supabase.storage.from("published-product-banners").getPublicUrl(path).data.publicUrl]
      : []),
    dateAdded: row.created_at.slice(0, 10), featured: false, status: "live",
    version: row.version, systemRequirements: null,
  };
}

async function requestProducts(): Promise<Product[]> {
  if (!supabase) throw new Error("Supabase is not configured.");
  const { data, error } = await supabase.from("products")
    .select("id,slug,name,developer,category,type,genres,operating_systems,license,license_type,official_website,external_checkout_url,short_description,description,version,banner_path,icon_path,screenshot_paths,pricing_status,price_amount_minor,pricing_currency,created_at,status")
    .eq("status", "active").order("created_at", { ascending: false });
  if (error) throw error;
  return ((data ?? []) as ProductRow[]).map(fromRow);
}

export function ProductProvider({ children }: PropsWithChildren) {
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(Boolean(supabase));
  const [error, setError] = useState(supabase ? "" : "Supabase is not configured.");

  const refresh = useCallback(async () => {
    if (!supabase) { setLoading(false); setError("Supabase is not configured."); return; }
    setLoading(true); setError("");
    try { setProducts(await requestProducts()); }
    catch (requestError) {
      setProducts([]);
      setError(requestError instanceof Error ? requestError.message : "The catalogue could not be loaded.");
    } finally { setLoading(false); }
  }, []);

  useEffect(() => {
    if (!supabase) return;
    let active = true;
    void requestProducts().then((loaded) => {
      if (!active) return;
      setProducts(loaded); setLoading(false); setError("");
    }, (requestError: unknown) => {
      if (!active) return;
      setProducts([]); setLoading(false);
      setError(requestError instanceof Error ? requestError.message : "The catalogue could not be loaded.");
    });
    return () => { active = false; };
  }, []);
  const value = useMemo(() => ({ products, loading, error, refresh }), [products, loading, error, refresh]);
  return <ProductContext.Provider value={value}>{children}</ProductContext.Provider>;
}
