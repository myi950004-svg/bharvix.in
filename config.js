/* =========================================
   BHARVIX MASTER PORTAL
   Custom Backend Server Configuration
   ========================================= */

// Leave API_BASE_URL empty ("") when the frontend and server.js run on the same domain
// (for example: AI Studio preview, localhost:3000, or a single Node.js host).
//
// When hosting the frontend separately on Cloudflare Pages / GitHub Pages
// and running server.js on a custom Node.js backend server, set your HTTPS backend URL
// below (without a trailing slash). Example:
//   API_BASE_URL: "https://api.bharvix.in",
//
// Also add your frontend domain to ALLOWED_ORIGINS on the backend server:
//   ALLOWED_ORIGINS=https://bharvix.in,https://www.bharvix.in
window.BHARVIX_CONFIG = Object.freeze({
  API_BASE_URL: "https://p60zetr5.up.railway.app",
});
