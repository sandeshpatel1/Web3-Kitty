import "dotenv/config";
export const dbName = process.env.DB_NAME || "KittyDb";
// Leave DB_USER empty in .env => Windows Authentication (no password). Fill it => SQL login.
export const windowsAuth = !process.env.DB_USER;
const server = process.env.DB_SERVER || "localhost";

export async function loadDriver() {
  try { return (await import(windowsAuth ? "mssql/msnodesqlv8.js" : "mssql")).default; }
  catch (e) {
    console.error(windowsAuth
      ? "Windows Authentication needs the msnodesqlv8 package (Windows + Node 20/22 LTS). Run: npm i msnodesqlv8\n" + e.message
      : e.message);
    process.exit(1);
  }
}
export const dbConfig = (database = dbName) => windowsAuth
  ? { driver: "msnodesqlv8", connectionString: `Driver={${process.env.DB_ODBC_DRIVER || "SQL Server"}};Server=${server};Database=${database};Trusted_Connection=Yes;` }
  : { server, port: Number(process.env.DB_PORT || 1433), user: process.env.DB_USER, password: process.env.DB_PASSWORD, database,
      options: { encrypt: false, trustServerCertificate: true }, connectionTimeout: 8000 };
