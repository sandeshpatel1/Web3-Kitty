import "dotenv/config";
import {query} from "./db.js";
import {resetLink} from "./recovery.js";
const email=process.argv[2]?.trim().toLowerCase();
if(process.env.NODE_ENV==="production" || process.env.DB_SERVER!=="localhost" ||
   process.env.DB_NAME!=="KittyDb" || process.env.DB_USER || new URL(process.env.APP_URL).origin!=="http://localhost:5173")
  throw Error("Use this command only on the local Windows development database");
if(!email) throw Error("Run npm run recover -- you@example.com");
const {rows:[user]}=await query("SELECT id FROM users WHERE email=$1",[email]);
if(!user) throw Error("No local account with this email");
await query("INSERT INTO audit_log(user_id,action,ip) VALUES($1,'local_reset_requested','localhost')",[user.id]);
console.log("Private one-time password setup link. Open within 30 minutes on this computer.");
console.log(await resetLink(user.id));
