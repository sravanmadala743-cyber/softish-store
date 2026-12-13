export function canGrantDownload({ productStatus, pricingStatus, entitlement, malwareScanStatus, safetyStatus }) {
  if (productStatus !== "active" || malwareScanStatus !== "clean" || safetyStatus !== "scanned") return false;
  return pricingStatus === "free" || (pricingStatus === "paid" && entitlement === true);
}
