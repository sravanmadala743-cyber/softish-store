import { useEffect, useRef, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { getAdSlotConfig, type AdPlacement } from "../lib/advertising";
import type { Product } from "../data/products";
import { useProducts } from "../state/productContext";

declare global {
  interface Window {
    adsbygoogle?: unknown[];
  }
}

let scriptRequest: Promise<boolean> | null = null;

function loadAdSense(client: string): Promise<boolean> {
  if (typeof window === "undefined") return Promise.resolve(false);
  if (document.querySelector<HTMLScriptElement>("script[data-softish-adsense]")?.dataset.loaded === "true") {
    return Promise.resolve(true);
  }
  if (scriptRequest) return scriptRequest;

  const request = new Promise<boolean>((resolve) => {
    const existing = document.querySelector<HTMLScriptElement>("script[data-softish-adsense]");
    const script = existing ?? document.createElement("script");
    const timeout = window.setTimeout(() => resolve(false), 15000);
    const finish = (loaded: boolean) => {
      window.clearTimeout(timeout);
      if (loaded) script.dataset.loaded = "true";
      resolve(loaded);
    };
    script.addEventListener("load", () => finish(true), { once: true });
    script.addEventListener("error", () => finish(false), { once: true });
    if (!existing) {
      script.async = true;
      script.crossOrigin = "anonymous";
      script.dataset.softishAdsense = "true";
      script.src = `https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${encodeURIComponent(client)}`;
      document.head.append(script);
    }
  }).finally(() => {
    scriptRequest = null;
  });
  scriptRequest = request;
  return request;
}

function productMatches(product: Product, pathname: string, params: URLSearchParams) {
  if (pathname === "/games" && product.type !== "game") return false;
  if (pathname === "/software" && product.type !== "software") return false;
  const type = params.get("type");
  const query = params.get("q")?.trim().toLocaleLowerCase() ?? "";
  const category = params.get("category") ?? "";
  const genre = params.get("genre") ?? "";
  const platform = params.get("platform") ?? "";
  const license = params.get("license") ?? "";
  const price = params.get("price") ?? "";
  if (type && product.type !== type) return false;
  if (query) {
    const searchable = [product.name, product.developer, product.category, product.description, product.detailedDescription, product.license, product.type, ...product.genres].join(" ").toLocaleLowerCase();
    if (!query.split(/\s+/).every((term) => searchable.includes(term))) return false;
  }
  if (category && product.category !== category && !(product.type === "game" && product.genres.includes(category))) return false;
  if (genre && !product.genres.includes(genre)) return false;
  if (platform && !product.operatingSystems.includes(platform)) return false;
  if (license && product.licenseType !== license) return false;
  if (price === "free" && product.price.kind !== "free") return false;
  if (price === "paid" && product.price.kind !== "paid") return false;
  return true;
}

function RouteAdSlot() {
  const location = useLocation();
  const { products, loading } = useProducts();
  const path = location.pathname;
  const params = new URLSearchParams(location.search);
  let placement: AdPlacement | null = null;

  if (path === "/") placement = "home";
  else if (["/games", "/software", "/discover", "/search"].includes(path)) placement = "catalog";
  else if (/^\/product\/[^/]+$/.test(path)) placement = "product";
  if (!placement || loading) return null;

  const eligibleProducts = path === "/"
    ? products
    : path.startsWith("/product/")
      ? products.filter((product) => product.slug === path.slice("/product/".length))
      : products.filter((product) => productMatches(product, path, params));
  if (!eligibleProducts.length) return null;

  return <AdSlot key={`${placement}:${path}`} placement={placement} />;
}

export function AdSlot({ placement }: { placement: AdPlacement }) {
  const config = getAdSlotConfig(placement);
  const asideRef = useRef<HTMLElement>(null);
  const adRef = useRef<HTMLModElement>(null);
  const [nearViewport, setNearViewport] = useState(() => typeof IntersectionObserver === "undefined");
  const [ready, setReady] = useState(false);
  const [unavailable, setUnavailable] = useState(false);

  useEffect(() => {
    const element = asideRef.current;
    if (!element || !config || unavailable) return;
    if (!("IntersectionObserver" in window)) return;
    const observer = new IntersectionObserver(([entry]) => {
      if (entry?.isIntersecting) {
        setNearViewport(true);
        observer.disconnect();
      }
    }, { rootMargin: "240px 0px" });
    observer.observe(element);
    return () => observer.disconnect();
  }, [config, unavailable]);

  useEffect(() => {
    if (!config || !nearViewport || unavailable) return;
    let active = true;
    void loadAdSense(config.client).then((loaded) => {
      if (!active) return;
      if (!loaded) {
        setUnavailable(true);
        return;
      }
      const ad = adRef.current;
      if (!ad) return;
      try {
        if (ad.dataset.requested !== "true") {
          window.adsbygoogle = window.adsbygoogle ?? [];
          window.adsbygoogle.push({});
          ad.dataset.requested = "true";
        }
        setReady(true);
      } catch {
        setUnavailable(true);
      }
    });
    return () => { active = false; };
  }, [config, nearViewport, unavailable]);

  useEffect(() => {
    const ad = adRef.current;
    if (!ready || !ad || unavailable) return;
    const inspect = () => {
      if (ad.dataset.adStatus === "unfilled") setUnavailable(true);
    };
    const observer = new MutationObserver(inspect);
    observer.observe(ad, { attributes: true, attributeFilter: ["data-ad-status"] });
    const timeout = window.setTimeout(inspect, 15000);
    inspect();
    return () => {
      observer.disconnect();
      window.clearTimeout(timeout);
    };
  }, [ready, unavailable]);

  if (!config || unavailable) return null;
  return <aside className="ad-slot page-frame" ref={asideRef} aria-label="Advertisement" data-state={ready ? "ready" : "reserved"}>
    <div className="ad-slot__heading"><span>Advertisement</span><Link to="/why-ads">Why ads?</Link></div>
    <ins ref={adRef} className="adsbygoogle ad-slot__unit" style={{ display: "block" }} data-ad-client={config.client} data-ad-slot={config.slot} data-ad-format="horizontal" data-full-width-responsive="true" />
  </aside>;
}

export function RouteAdPlacement() {
  return <RouteAdSlot />;
}

