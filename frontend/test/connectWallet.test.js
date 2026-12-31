import test from "node:test";
import assert from "node:assert/strict";
import { connectWallet, findWallet } from "../src/connectWallet.js";

const config = { chainId: 11155111, chainName: "Sepolia" };
const account = "0x" + "AB".repeat(20);

test("reuses access without prompting or switching networks", async () => {
  const calls = [];
  const address = await connectWallet({ request({ method }) {
    calls.push(method);
    return method === "eth_accounts" ? [account] : "0xaa36a7";
  } }, config);
  assert.equal(address, account.toLowerCase());
  assert.deepEqual(calls, ["eth_accounts", "eth_chainId"]);
});

test("requests permission and verifies a network change", async () => {
  let chain = "0x1";
  const address = await connectWallet({ request({ method, params }) {
    if (method === "eth_accounts") return [];
    if (method === "eth_requestAccounts") return [account];
    if (method === "eth_chainId") return chain;
    assert.equal(method, "wallet_switchEthereumChain");
    chain = params[0].chainId;
  } }, config);
  assert.equal(chain, "0xaa36a7");
  assert.equal(address, account.toLowerCase());
});

test("a stalled chain ID lookup times out and the user can retry", async t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let stalled = true;
  const provider = { request({ method }) {
    if (method === "eth_accounts") return [account];
    return stalled ? new Promise(() => {}) : "0xaa36a7";
  } };
  const pending = connectWallet(provider, config);
  await new Promise(resolve => setImmediate(resolve));
  t.mock.timers.tick(8000);
  await assert.rejects(pending, /not responding/);
  stalled = false;
  assert.equal(await connectWallet(provider, config), account.toLowerCase());
});

for (const [code, message] of [[4001, /rejected/], [-32002, /already pending/], [4900, /disconnected/]]) {
  test(`explains wallet error ${code}`, async () => {
    const provider = { request: () => Promise.reject({ code }) };
    await assert.rejects(connectWallet(provider, config), message);
  });
}

test("prefers an announced MetaMask over a broken default provider", () => {
  const browser = new EventTarget();
  browser.ethereum = { request() { throw new Error("broken"); } };
  const provider = { request() {} };
  browser.addEventListener("eip6963:requestProvider", () => {
    browser.dispatchEvent(new CustomEvent("eip6963:announceProvider", {
      detail: { info: { rdns: "io.metamask" }, provider }
    }));
  }, { once: true });
  assert.equal(findWallet(browser), provider);
  assert.equal(findWallet(browser), browser.ethereum);
});

test("reports a missing wallet", async () => {
  await assert.rejects(connectWallet(undefined, config), /No wallet detected/);
});

test("shows the failing method and nested extension error", async () => {
  const provider = { request() {
    throw new Error("Failed to connect to MetaMask", { cause: new Error("MetaMask extension not found") });
  } };
  await assert.rejects(connectWallet(provider, config), /eth_accounts failed.*MetaMask extension not found/);
});

test("adds Polygon Amoy on error 4902 and retries switching", async () => {
  let chain = "0x1";
  let added = null;
  const calls = [];
  const amoy = { chainId: 80002, chainName: "Polygon Amoy" };
  const address = await connectWallet({ request({ method, params }) {
    calls.push(method);
    if (method === "eth_accounts") return [account];
    if (method === "eth_chainId") return chain;
    if (method === "wallet_switchEthereumChain" && !added) throw { code: 4902, message: "Unrecognized chain ID" };
    if (method === "wallet_addEthereumChain") { added = params[0]; return null; }
    if (method === "wallet_switchEthereumChain") { chain = params[0].chainId; return null; }
  } }, amoy);
  assert.equal(address, account.toLowerCase());
  assert.equal(added.chainId, "0x13882");
  assert.equal(added.nativeCurrency.symbol, "POL");
  assert.deepEqual(calls, ["eth_accounts", "eth_chainId", "wallet_switchEthereumChain", "wallet_addEthereumChain", "wallet_switchEthereumChain", "eth_chainId"]);
});
