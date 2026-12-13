export function canGrantDownload({ productStatus, pricingStatus, entitlement, malwareScanStatus, safetyStatus }) {
  if (productStatus !== "active") return false;
  const eligibleFile = (malwareScanStatus === "not_configured" && safetyStatus === "unverified")
    || (malwareScanStatus === "clean" && safetyStatus === "scanned");
  if (!eligibleFile) return false;
  return pricingStatus === "free" || (pricingStatus === "paid" && entitlement === true);
}
