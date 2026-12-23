require("dotenv").config();
const { PrismaClient } = require("@prisma/client");
const { PrismaPg } = require("@prisma/adapter-pg");


const databaseUrl = new URL(process.env.DATABASE_URL);
// Render's external Postgres endpoint requires TLS. Prisma migrations and
// node-postgres use different connection defaults, so be explicit here.
if (databaseUrl.hostname.endsWith("-postgres.render.com") &&
    !databaseUrl.searchParams.has("sslmode") &&
    !databaseUrl.searchParams.has("ssl")) {
  databaseUrl.searchParams.set("sslmode", "verify-full");
}

const adapter = new PrismaPg({
  connectionString: databaseUrl.toString(),
  connectionTimeoutMillis: 10000,
  query_timeout: 15000,
});

const prisma = new PrismaClient({ adapter });

module.exports = prisma;

