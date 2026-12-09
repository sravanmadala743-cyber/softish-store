import { ArrowRight, RotateCcw, Search, SlidersHorizontal } from "lucide-react";
import { useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { ProductGrid } from "../components/ProductGrid";
import { gameGenres, licenseTypes, softwareCategories, type LicenseType, type Product, type ProductType } from "../data/products";
import { useDocumentTitle } from "../hooks/useDocumentTitle";
import { useProducts } from "../state/productContext";

type Mode = ProductType | "all";
type SortKey = "recent" | "name-asc" | "name-desc";
const sortOptions: { value: SortKey; label: string }[] = [
  { value: "recent", label: "Recently added" },
  { value: "name-asc", label: "Name: A to Z" },
  { value: "name-desc", label: "Name: Z to A" },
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
  const fields = [product.name, product.description, product.detailedDescription, product.category, product.developer, product.license, product.type, ...product.genres];
  const words = fields.join(" ").toLocaleLowerCase();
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
  const price = searchParams.get("price") ?? "";
  const typeFilter = searchParams.get("type") ?? "";
  const title = mode === "game" ? "Games" : mode === "software" ? "Software" : query ? "Search results" : "Discover";
  const hasPriceData = products.some((product) => product.price.kind !== "not-listed");
  const categoryOptions = mode === "game" ? gameGenres : mode === "software" ? softwareCategories : [...gameGenres, ...softwareCategories];
  const categoryKey = mode === "game" ? "genre" : "category";
  const categoryValue = mode === "game" ? genre : category;
  const categoryLabel = mode === "game" ? "Genre" : "Category";
  useDocumentTitle(title);

  const visibleProducts = useMemo(() => products.filter((product) => {
    if (mode !== "all" && product.type !== mode) return false;
    if (mode === "all" && typeFilter && product.type !== typeFilter) return false;
    if (!matchesQuery(product, query)) return false;
    if (mode === "game" && genre && !product.genres.includes(genre)) return false;
    if (mode === "software" && category && product.category !== category) return false;
    if (mode === "all" && category && !(product.category === category || (product.type === "game" && product.genres.includes(category)))) return false;
    if (platform && !product.operatingSystems.includes(platform)) return false;
    if (license && product.licenseType !== license) return false;
    if (price === "free" && product.price.kind !== "free") return false;
    if (price === "paid" && product.price.kind !== "paid") return false;
    return true;
  }).sort((a, b) => sort === "name-asc" ? a.name.localeCompare(b.name) : sort === "name-desc" ? b.name.localeCompare(a.name) : b.dateAdded.localeCompare(a.dateAdded)), [category, genre, license, mode, platform, price, products, query, sort, typeFilter]);

  const activeFilters = Boolean(category || genre || platform || license || price || typeFilter || query);
  const resetFilters = () => { setSearchParams({}, { replace: true }); setSort("recent"); };
  const variant = mode === "game" || typeFilter === "game" ? "games" : mode === "software" || typeFilter === "software" ? "software" : "mixed";

  return (
    <main className="catalog-page page-frame">
      <header className="catalog-heading">
        <div><span className="eyebrow eyebrow--rule">{mode === "game" ? "Find something to play" : mode === "software" ? "Tools for the way you work" : query ? "Search Softish" : "The full catalogue"}</span><h1>{title}</h1></div>
        <p>{mode === "game" ? "Browse games by genre and platform. Product information comes from each publisher and passes automated checks before listing." : mode === "software" ? "Explore creative applications, developer tools and useful software from independent publishers." : "Search published listings by product, publisher, description or category."}</p>
      </header>

      <section className="catalog-toolbar" aria-label="Filter catalogue">
        <label className="catalog-search">
          <span className="sr-only">Search by name, publisher, description or category</span>
          <Search size={18} aria-hidden="true" />
          <input type="search" value={query} onChange={(event) => updateParam(setSearchParams, "q", event.target.value)} placeholder="Search games, apps and publishers" />
        </label>
        <div className="catalog-filters">
          {mode === "all" && <label className="filter-field"><span>Type</span><select value={typeFilter} onChange={(event) => updateParam(setSearchParams, "type", event.target.value)}><option value="">Games & software</option><option value="game">Games</option><option value="software">Software</option></select></label>}
          <label className="filter-field"><span>{categoryLabel}</span><select value={categoryValue} onChange={(event) => updateParam(setSearchParams, categoryKey, event.target.value)}><option value="">All {categoryLabel.toLowerCase()}s</option>{categoryOptions.map((option, index) => <option key={`${option}-${index}`} value={option}>{option}</option>)}</select></label>
          <label className="filter-field"><span>Platform</span><select value={platform} onChange={(event) => updateParam(setSearchParams, "platform", event.target.value)}><option value="">All platforms</option>{["Windows", "macOS", "Linux"].map((item) => <option key={item} value={item}>{item}</option>)}</select></label>
          <label className="filter-field"><span>License</span><select value={license} onChange={(event) => updateParam(setSearchParams, "license", event.target.value)}>{licenseTypes.map((item) => <option key={item.value || "all"} value={item.value}>{item.label}</option>)}</select></label>
          {hasPriceData && <label className="filter-field"><span>Price</span><select value={price} onChange={(event) => updateParam(setSearchParams, "price", event.target.value)}><option value="">Any price</option><option value="free">Free</option><option value="paid">Paid</option></select></label>}
        </div>
        {activeFilters && <button className="reset-filters" type="button" onClick={resetFilters}><RotateCcw size={14} />Clear filters</button>}
      </section>

      <div className="results-line"><span><SlidersHorizontal size={15} /><strong>{loading ? "—" : visibleProducts.length}</strong> {visibleProducts.length === 1 ? "listing" : "listings"}</span><label>Sort by <select value={sort} onChange={(event) => setSort(event.target.value as SortKey)}>{sortOptions.map((option) => <option value={option.value} key={option.value}>{option.label}</option>)}</select></label></div>

      {error ? <div className="catalog-error" role="alert"><strong>We could not load the catalogue.</strong><p>{error}</p><button type="button" className="button button--outline" onClick={() => void refresh()}>Try again</button></div> : loading ? <div className="loading-state" role="status"><span className="loading-indicator" />Loading approved listings…</div> : products.length === 0 ? (
        <div className="catalog-empty"><span className="eyebrow">A new shelf is taking shape</span><h2>Softish is preparing for its first publishers.</h2><p>There are no listings yet. Publishers can submit a real product; it appears here after files and product details pass automated checks.</p><Link className="button button--primary" to="/publish">Publish a product <ArrowRight size={17} /></Link></div>
      ) : <ProductGrid items={visibleProducts} variant={variant} emptyTitle="No listings match these filters" emptyMessage="Try another category or clear a filter to browse the full catalogue." />}
    </main>
  );
}
