// Older plans and company settings used several names for this page.
// Preserve unrelated keys exactly as stored.
export const canonicalAssetPageKey = (value) => {
  const raw = String(value || '').trim();
  const key = raw.toLowerCase().replace(/^\/+|\/+$/g, '');
  return /^(?:(?:ciisuser|ciis-network)\/)?(?:company-assets|companyassets|asset-management)$/.test(key)
    ? 'company-assets'
    : raw;
};
