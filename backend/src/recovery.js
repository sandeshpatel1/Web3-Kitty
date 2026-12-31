import {randomBytes,createHash} from "node:crypto";
import {query} from "./db.js";
export const digest=value=>createHash("sha256").update(value).digest("hex");

export async function resetLink(userId, actor){
  const token=randomBytes(32).toString("hex");
  const base=new URL(process.env.APP_URL);
  base.hash="reset="+token;
  if (actor) {
    const {rows:[result]}=await query(`SET NOCOUNT ON; SET XACT_ABORT ON; BEGIN TRAN;
      DECLARE @actor UNIQUEIDENTIFIER=$1, @target UNIQUEIDENTIFIER=$2, @issued INT=0;
      IF EXISTS(SELECT 1 FROM users WITH(HOLDLOCK) WHERE id=@actor AND role='superadmin' AND session_version=$3)
        AND EXISTS(SELECT 1 FROM users WITH(UPDLOCK,HOLDLOCK) WHERE id=@target)
      BEGIN
        UPDATE password_resets SET used=1 WHERE user_id=@target AND used=0;
        INSERT password_resets(user_id,token_hash,expires_at) VALUES(@target,$4,DATEADD(minute,30,SYSUTCDATETIME()));
        INSERT audit_log(user_id,action,ip) VALUES(@actor,'admin_reset_link:'+CONVERT(varchar(36),@target),$5);
        SET @issued=1;
      END;
      COMMIT; SELECT @issued AS issued;`,[actor.id,userId,actor.version,digest(token),actor.ip]);
    if (!result?.issued) return null;
  } else await query("INSERT INTO password_resets(user_id,token_hash,expires_at) VALUES($1,$2,DATEADD(minute,30,SYSUTCDATETIME()))",[userId,digest(token)]);
  return base.href;
}

export async function redeem(token,passwordHash){
  const {rows}=await query(`SET NOCOUNT ON; SET XACT_ABORT ON; BEGIN TRAN;
    DECLARE @uid UNIQUEIDENTIFIER,@ok INT=0;
    SELECT @uid=user_id FROM password_resets WHERE token_hash=$1;
    IF @uid IS NOT NULL
    BEGIN
      SELECT @uid=id FROM users WITH(UPDLOCK,HOLDLOCK) WHERE id=@uid;
      UPDATE password_resets SET used=1 WHERE token_hash=$1 AND used=0 AND expires_at>SYSUTCDATETIME();
      IF @@ROWCOUNT=1
      BEGIN
        UPDATE users SET password_hash=$2,failed_attempts=0,locked_until=NULL,session_version=session_version+1 WHERE id=@uid;
        UPDATE password_resets SET used=1 WHERE user_id=@uid AND used=0;
        SET @ok=1;
      END;
    END;
    COMMIT; SELECT @uid AS user_id WHERE @ok=1;`,[digest(token),passwordHash]);
  return rows[0];
}