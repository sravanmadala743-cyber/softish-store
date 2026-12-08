import { ArrowRight, RotateCcw, Search } from "lucide-react";
import { useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { ProductGrid } from "../components/ProductGrid";
import { gameGenres, licenseTypes, softwareCategories, type LicenseType, type Product, type ProductType } from "../data/products";
import { useDocumentTitle } from "../hooks/useDocumentTitle";
import { useProducts } from "../state/productContext";

type Mode = ProductType | "all";
type SortKey = "recent" | "name-asc" | "name-desc";
const sortOptions: { value: SortKey; label: string }[] = [
  { value: "recent", label: "Recently added" }, { value: "name-asc", label: "Name: A to Z" }, { value: "name-desc", label: "Name: Z to A" },
];

function updateParam(setSearchParams: ReturnType<typeof useSearchParams>[1], key: string, value: string) {
  setSearchParams((current) => {
    const next = new URLSearchParams(current);
    if (value) next.set(key, value); else next.delete(key);
    return next;
  }, { replace: true });
}

function matchesQuery(product: Product, query: string) {
  if (!query.trim()) return true;
  const words = [product.name, product.description, product.detailedDescription, product.category, product.developer, product.license, ...product.genres].join(" ").toLocaleLowerCase();
  return query.trim().toLocaleLowerCase().split(/\s+/).every((term) => words.includes(term));
}

export function CatalogPage({ mode }: { mode: Mode }) {
  const [searchParams, setSearchParams] = useSearchParams();
  const [sort, setSort] = useState<SortKey>("recent");
  const { products, loading, error, refresh } = useProducts();
  const query = searchParams.get("q") ?? "";
  const category = searchParams.get("category") ?? "";
  const genre = searchParams.get("genre") ?? "";
  const platform = searchParams.get("platform") ?? "";
  const license = (searchParams.get("license") ?? "") as LicenseType | "";
  const title = mode === "game" ? "Games" : mode === "software" ? "Software" : mode === "all" && query ? "Search the catalogue" : "Discover";
  useDocumentTitle(title);

  const visibleProducts = useMemo(() => products.filter((product) => {
    if (mode !== "all" && product.type !== mode) return false;
    if (!matchesQuery(product, query)) return false;
    if (category && product.category !== category) return false;
    if (genre && !product.genres.includes(genre)) return false;
    if (platform && !product.operatingSystems.includes(platform)) return false;
    if (license && product.licenseType !== license) return false;
    return true;
  }).sort((a, b) => sort === "name-asc" ? a.name.localeCompare(b.name) : sort === "name-desc" ? b.name.localeCompare(a.name) : b.dateAdded.localeCompare(a.dateAdded)), [category, genre, license, mode, platform, products, query, sort]);

  const resetFilters = () => { setSearchParams(query ? { q: query } : {}, { replace: true }); setSort("recent"); };
  const activeFilters = Boolean(category || genre || platform || license || query);
  const categoryOptions = mode === "game" ? gameGenres : softwareCategories;
  const categoryLabel = mode === "game" ? "Genre" : "Category";

  return (
    <main className="catalog-page page-frame">
      <div className="catalog-heading"><div><span className="eyebrow eyebrow--rule">{mode === "all" ? "One catalogue, many directions" : mode === "game" ? "Find something to play" : "Tools for the way you work"}</span><h1>{title}</h1></div><p>{mode === "game" ? "Explore approved game listings, with publisher supplied details and operating system information." : mode === "software" ? "Browse approved creative apps, developer tools and practical utilities." : "Search approved Softish listings by product, description, category, publisher or license."}</p></div>
      <div className="catalog-controls">
        <label className="filter-field filter-field--search"><span>Search</span><span className="filter-input"><Search size={16} /><input type="search" value={query} onChange={(event) => updateParam(setSearchParams, "q", event.target.value)} placeholder="Name, description, category…" /></span></label>
        {mode !== "all" && <label className="filter-field"><span>{categoryLabel}</span><select value={mode === "game" ? genre : category} onChange={(event) => updateParam(setSearchParams, mode === "game" ? "genre" : "category", event.target.value)}><option value="">All {categoryLabel.toLowerCase()}s</option>{categoryOptions.map((option) => <option key={option} value={option}>{option}</option>)}</select></label>}
        <label className="filter-field"><span>Operating system</span><select value={platform} onChange={(event) => updateParam(setSearchParams, "platform", event.target.value)}><option value="">All platforms</option>{["Windows", "macOS", "Linux"].map((item) => <option key={item} value={item}>{item}</option>)}</select></label>
        <label className="filter-field"><span>License</span><select value={license} onChange={(event) => updateParam(setSearchParams, "license", event.target.value)}>{licenseTypes.map((item) => <option key={item.value || "all"} value={item.value}>{item.label}</option>)}</select></label>
        <label className="filter-field"><span>Sort by</span><select value={sort} onChange={(event) => setSort(event.target.value as SortKey)}>{sortOptions.map((option) => <option value={option.value} key={option.value}>{option.label}</option>)}</select></label>
        {activeFilters && <button className="reset-filters" type="button" onClick={resetFilters}><RotateCcw size={14} /> Reset filters</button>}
      </div>
      {error ? <div className="catalog-error" role="alert"><strong>We could not load the catalogue.</strong><p>{error}</p><button type="button" className="button button--outline" onClick={() => void refresh()}>Try again</button></div> : <>
        <div className="results-line"><span><strong>{loading ? "—" : visibleProducts.length}</strong> {visibleProducts.length === 1 ? "listing" : "listings"}</span><span>{loading ? "Loading approved products…" : "Publisher submitted · reviewed before listing"}</span></div>
        {loading ? <div className="loading-state">Loading approved product listings…</div> : products.length === 0 ? <div className="catalog-empty"><span className="eyebrow">First editions are being prepared</span><h2>The marketplace is preparing for its first publishers.</h2><p>Softish has no approved product listings yet. If you make a legitimate game or useful software, you can send it to the team for review.</p><Link className="button button--primary" to="/publish">Publish your software <ArrowRight size={16} /></Link></div> : <ProductGrid items={visibleProducts} emptyTitle="No listings match these filters" emptyMessage="Try a wider search, or clear some filters to see all available products." />}
      </>}
    </main>
  );
}
