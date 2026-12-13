export type ProductType = "game" | "software";
export type LicenseType = "open-source" | "freeware" | "free-commercial" | "paid-commercial" | "unknown";
export type DistributionType = "official-external" | "listing-only" | "softish-hosted" | "external-checkout";
export type ProductPrice =
  | { kind: "free" }
  | { kind: "paid"; amount: number | null; currency: string }
  | { kind: "not-listed" };

export interface Product {
  id: string;
  slug: string;
  name: string;
  description: string;
  detailedDescription: string;
  developer: string;
  category: string;
  type: ProductType;
  genres: string[];
  operatingSystems: string[];
  license: string;
  licenseType: LicenseType;
  licenseUrl: string | null;
  price: ProductPrice;
  distributionType: DistributionType;
  officialWebsite: string | null;
  externalCheckoutUrl: string | null;
  officialDownloadUrl: string | null;
  artwork: string;
  artworkUrl?: string | null;
  iconUrl?: string | null;
  screenshots: string[];
  dateAdded: string;
  featured: boolean;
  status: "live";
  version: string | null;
  systemRequirements: string | null;
}

// Listings are loaded from approved Supabase products. There are no seeded catalogue records.
export const products: Product[] = [];

export const gameGenres = ["Action", "Adventure", "RPG", "Strategy", "Simulation", "Racing", "Horror", "Indie", "Other"];
export const softwareCategories = ["Development", "Video editing", "Image editing", "3D and animation", "Productivity", "Audio", "Utilities", "Security", "Other"];
export const licenseTypes: { value: LicenseType | ""; label: string }[] = [
  { value: "", label: "All license types" },
  { value: "open-source", label: "Open-source" },
  { value: "freeware", label: "Freeware" },
  { value: "free-commercial", label: "Free commercial" },
  { value: "paid-commercial", label: "Paid commercial" },
  { value: "unknown", label: "Not confirmed" },
];

export function findProduct(slug: string | undefined) {
  return products.find((product) => product.slug === slug);
}
