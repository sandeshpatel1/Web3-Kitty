import { Interface } from "ethers";

const abi = new Interface(["event Transfer(address indexed from,address indexed to,uint256 value)"]);

export async function inspectDeposit(receipt, cfg) {
  if (!receipt || receipt.status !== 1) throw Error("Wait for a successful on-chain withdrawal.");
  const hits = receipt.logs
    .filter(l => l.address.toLowerCase() === cfg.token.toLowerCase() && l.topics[0] === abi.getEvent("Transfer").topicHash)
    .map(l => abi.parseLog(l).args)
    .filter(a => a.to.toLowerCase() === cfg.treasury.toLowerCase());
  if (hits.length !== 1) throw Error("Expected one transfer of the configured token to the treasury. Contact support.");
  const { from, value } = hits[0];
  if (from.toLowerCase() === cfg.treasury.toLowerCase()) throw Error("Treasury cannot pay itself");
  if (value <= 0n || value > 9000000000000000000n) throw Error("Unsupported withdrawal amount. Contact support.");
  if (await receipt.confirmations() < cfg.minConf) throw Error("Waiting for network confirmations. Try again shortly.");
  return { sender: from.toLowerCase(), units: String(value), block: receipt.blockNumber };
}
