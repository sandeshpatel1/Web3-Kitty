import fs from "fs";
import { dbConfig, dbName, loadDriver } from "./config.js";

if (!/^\w+$/.test(dbName)) throw new Error("DB_NAME may only contain letters, numbers and underscores");
const sql = await loadDriver();
try {
  const master = await new sql.ConnectionPool(dbConfig("master")).connect();
  await master.request().query(`IF DB_ID('${dbName}') IS NULL CREATE DATABASE [${dbName}]`);
  await master.close();
  const db = await new sql.ConnectionPool(dbConfig()).connect();
  // Each file runs as its own batch. All statements are idempotent, so re-running is safe.
  for (const f of ["schema.sql", "schema_v4.sql", "schema_v5.sql", "schema_v6.sql", "schema_v7.sql", "schema_v8.sql", "schema_v9.sql", "schema_v10.sql"]) await db.request().query(fs.readFileSync(new URL("./" + f, import.meta.url), "utf8"));
  await db.close();
  console.log(`Database ${dbName} ready, schema applied`);
} catch (e) { console.error("Migration failed:", e.message); process.exit(1); }
