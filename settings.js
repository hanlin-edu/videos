// 從 Firestore 讀取網站設定（公開讀取，不需要登入）。前台與後台共用。
window.loadSiteSettings = async function () {
  const cfg = window.FIREBASE_CONFIG;
  if (!cfg || !cfg.projectId) return null;
  const url = `https://firestore.googleapis.com/v1/projects/${cfg.projectId}/databases/(default)/documents/settings/site`;
  try {
    const r = await fetch(url, { cache: "no-store" });
    if (!r.ok) return null;
    const doc = await r.json();
    return decode({ mapValue: { fields: doc.fields || {} } });
  } catch (e) {
    return null;
  }
  function decode(v) {
    if ("stringValue" in v) return v.stringValue;
    if ("integerValue" in v) return Number(v.integerValue);
    if ("doubleValue" in v) return v.doubleValue;
    if ("booleanValue" in v) return v.booleanValue;
    if ("nullValue" in v) return null;
    if ("timestampValue" in v) return v.timestampValue;
    if ("arrayValue" in v) return (v.arrayValue.values || []).map(decode);
    if ("mapValue" in v) {
      const o = {};
      for (const [k, x] of Object.entries(v.mapValue.fields || {})) o[k] = decode(x);
      return o;
    }
    return null;
  }
};
