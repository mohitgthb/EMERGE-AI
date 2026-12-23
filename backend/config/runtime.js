const { JWT_SECRET, DATABASE_URL, FRONTEND_URLS, NODE_ENV } = process.env;
if (!DATABASE_URL) throw new Error("DATABASE_URL is required");
if (!JWT_SECRET || JWT_SECRET.trim().length < 32) {
  throw new Error("Set JWT_SECRET to at least 32 random characters");
}
const origins = (FRONTEND_URLS ?? "http://localhost:8080").split(",").map(s => s.trim());
for (const value of origins) {
  const url = new URL(value);
  if (url.origin !== value || !["http:", "https:"].includes(url.protocol) ||
      (NODE_ENV === "production" && url.protocol !== "https:")) {
    throw new Error("Invalid FRONTEND_URLS origin. Production requires HTTPS");
  }
}
module.exports = { origins, JWT_SECRET };
