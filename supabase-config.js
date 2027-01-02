/* KONFIGURASI STAGING RAJAWALI EVENT ORGANIZER
 * Khusus branch staging/renang-test.
 * Isi kedua nilai di bawah melalui GitHub editor menggunakan kredensial
 * Project Settings > API milik project REO-RENANG-TEST.
 * Jangan menyalin konfigurasi produksi ke branch ini.
 */
window.SUPABASE_URL = "ISI_URL_PROJECT_REO_RENANG_TEST";
window.SUPABASE_ANON_KEY = "ISI_PUBLISHABLE_KEY_REO_RENANG_TEST";

const validStagingUrl =
  /^https:\/\/[a-z0-9-]+\.supabase\.co$/i.test(window.SUPABASE_URL) &&
  !window.SUPABASE_URL.includes("ISI_URL");

const validStagingKey =
  typeof window.SUPABASE_ANON_KEY === "string" &&
  window.SUPABASE_ANON_KEY.length > 20 &&
  !window.SUPABASE_ANON_KEY.includes("ISI_PUBLISHABLE_KEY");

window.SUPABASE_READY = !!(window.supabase && validStagingUrl && validStagingKey);
window.db = window.SUPABASE_READY
  ? window.supabase.createClient(window.SUPABASE_URL, window.SUPABASE_ANON_KEY)
  : null;

if (!window.SUPABASE_READY) {
  console.warn("STAGING: konfigurasi REO-RENANG-TEST belum diisi. Koneksi database dinonaktifkan agar tidak menyentuh produksi.");
}
