import { ethers } from "ethers";
// Optional: anchors a hash of every closed cycle on-chain (write-once). Works with any EVM network (local Hardhat, Polygon, ...).
const { CHAIN_RPC_URL: url, ANCHOR_ADDRESS: addr, ANCHOR_PRIVATE_KEY: pk } = process.env;
const abi = ["function anchor(bytes32,uint256,bytes32)", "function anchors(bytes32,uint256) view returns (bytes32)"];
const provider = url ? new ethers.JsonRpcProvider(url) : null;
const contract = provider && addr ? new ethers.Contract(addr, abi, pk ? new ethers.Wallet(pk, provider) : provider) : null;
export const chainOn = () => !!contract;
export const hashOf = p => ethers.keccak256(ethers.toUtf8Bytes(JSON.stringify(p)));
const idOf = k => ethers.keccak256(ethers.toUtf8Bytes(String(k).toLowerCase()));
export async function anchorCycle(p) {
  if (!contract || !pk) return null;
  try { const hash = hashOf(p), tx = await contract.anchor(idOf(p.k), p.n, hash); await tx.wait(); return { hash, tx: tx.hash }; }
  catch (e) { console.error("anchor failed:", e.shortMessage || e.message); return null; }
}
export async function onChainHash(p) {
  if (!contract) return null;
  const h = await contract.anchors(idOf(p.k), p.n);
  return h === ethers.ZeroHash ? null : h;
}
