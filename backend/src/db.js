import { dbConfig, loadDriver, windowsAuth } from "./config.js";

const hint = windowsAuth
  ? "\nWindows login is used. Check DB_SERVER in .env and that KittyDb exists (run database/setup_kittydb.sql in SSMS)."
  : "\nCheck DB_USER / DB_PASSWORD in .env.";
const fail = e => { console.error("Could not connect to SQL Server:", e.message, hint); process.exit(1); };

let run; // run(sqlText, valuesInOrder) -> rows[]
if (windowsAuth) {
  // Native driver directly, positional ? parameters (the mssql wrapper breaks on repeated params).
  const msnode = (await import("msnodesqlv8").then(m => m.default).catch(fail));
  const cs = dbConfig().connectionString;
  run = (text, vals) => new Promise((resolve, reject) =>
    msnode.query(cs, text, vals, (err, rows) => (err ? reject(err) : resolve(rows || []))));
  await run("SELECT 1 AS ok", []).catch(fail);
} else {
  const sql = await loadDriver();
  const pool = await new sql.ConnectionPool(dbConfig()).connect().catch(fail);
  run = async (text, vals) => {
    const req = pool.request();
    let i = 0;
    const t = text.replace(/\?/g, () => `@p${++i}`);
    vals.forEach((v, k) => req.input(`p${k + 1}`, v));
    return (await req.query(t)).recordset || [];
  };
}

// $1, $2 placeholders -> one positional parameter per occurrence (injection-safe).
export async function query(text, params = []) {
  const vals = [];
  const t = text.replace(/\$(\d+)/g, (_, n) => { vals.push(params[n - 1]); return "?"; });
  return { rows: await run(t, vals) };
}
