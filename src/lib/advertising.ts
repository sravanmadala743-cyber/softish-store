export type AdPlacement = "home" | "catalog" | "product";

type AdSlotConfig = {
  client: string;
  slot: string;
};

const env = import.meta.env;
const client = typeof env.VITE_ADSENSE_CLIENT === "string" ? env.VITE_ADSENSE_CLIENT.trim() : "";
const consentConfigured = env.VITE_ADSENSE_CONSENT_CONFIGURED === "true";

const slotByPlacement: Record<AdPlacement, string> = {
  home: typeof env.VITE_ADSENSE_HOME_SLOT === "string" ? env.VITE_ADSENSE_HOME_SLOT.trim() : "",
  catalog: typeof env.VITE_ADSENSE_CATALOG_SLOT === "string" ? env.VITE_ADSENSE_CATALOG_SLOT.trim() : "",
  product: typeof env.VITE_ADSENSE_PRODUCT_SLOT === "string" ? env.VITE_ADSENSE_PRODUCT_SLOT.trim() : "",
};

const configByPlacement = Object.fromEntries(
  (Object.keys(slotByPlacement) as AdPlacement[]).map((placement) => {
    const slot = slotByPlacement[placement];
    return [placement, /^ca-pub-\d{16}$/.test(client) && /^\d+$/.test(slot) && consentConfigured ? { client, slot } : null];
  }),
) as Record<AdPlacement, AdSlotConfig | null>;

export function getAdSlotConfig(placement: AdPlacement): AdSlotConfig | null {
  return configByPlacement[placement];
}

export function isAdSensePublisherConfigured() {
  return /^ca-pub-\d{16}$/.test(client);
}

