import crypto from "node:crypto";

const deriveKey = (env = process.env) => {
  if (env.DATA_KEY && /^[0-9a-fA-F]{64}$/.test(env.DATA_KEY.trim())) {
    return Buffer.from(env.DATA_KEY.trim(), "hex");
  }
  return crypto.createHash("sha256").update(String(env.JWT_SECRET || "dev-only-fallback")).digest();
};

export function encryptSecret(plaintext, env = process.env) {
  if (plaintext == null || plaintext === "") return null;
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", deriveKey(env), iv);
  const enc = Buffer.concat([cipher.update(String(plaintext), "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString("hex")}:${tag.toString("hex")}:${enc.toString("hex")}`;
}

export function decryptSecret(payload, env = process.env) {
  if (!payload) return "";
  const parts = String(payload).split(":");
  if (parts.length !== 3) return "";
  const [ivHex, tagHex, dataHex] = parts;
  const decipher = crypto.createDecipheriv("aes-256-gcm", deriveKey(env), Buffer.from(ivHex, "hex"));
  decipher.setAuthTag(Buffer.from(tagHex, "hex"));
  const dec = Buffer.concat([decipher.update(Buffer.from(dataHex, "hex")), decipher.final()]);
  return dec.toString("utf8");
}

export function maskSecret(payload) {
  return payload ? "••••configured" : "";
}
