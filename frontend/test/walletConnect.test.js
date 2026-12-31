import test from "node:test";
import assert from "node:assert/strict";
import {
  getChainParams,
  getWalletConnectProjectId,
  connectWalletConnect,
  disconnectWalletConnect,
  resetWalletConnectCache,
} from "../src/walletConnect.js";

test("returns EIP-3085 chain params for Polygon Amoy and PoS", () => {
  const amoy = getChainParams(80002);
  assert.equal(amoy.chainId, "0x13882");
  assert.equal(amoy.nativeCurrency.symbol, "POL");
  assert.equal(amoy.chainName, "Polygon Amoy");
  assert.ok(amoy.rpcUrls[0].startsWith("https://"));

  const mainnet = getChainParams(137, { explorer: "https://custom.scan" });
  assert.equal(mainnet.chainId, "0x89");
  assert.deepEqual(mainnet.blockExplorerUrls, ["https://custom.scan"]);
  assert.equal(getChainParams(999999), null);
});

test("resolves WalletConnect project ID from config then Vite env", () => {
  assert.equal(getWalletConnectProjectId({ walletConnectProjectId: " abc " }, { VITE_WALLETCONNECT_PROJECT_ID: "def" }), "abc");
  assert.equal(getWalletConnectProjectId({}, { VITE_WALLETCONNECT_PROJECT_ID: " def " }), "def");
  assert.equal(getWalletConnectProjectId(null, null), "");
});

test("rejects missing project ID or invalid chain ID", async () => {
  resetWalletConnectCache();
  await assert.rejects(connectWalletConnect({ projectId: "", chainId: 80002 }), /WALLETCONNECT_PROJECT_ID/);
  await assert.rejects(connectWalletConnect({ projectId: "proj123", chainId: 0 }), /Invalid network chain ID/);
});

test("initializes lazily, reuses active session, and disconnects cleanly", async () => {
  resetWalletConnectCache();
  let initCalls = 0;
  let connectCalls = 0;
  let disconnectCalls = 0;
  let initOptions;
  const fakeProvider = {
    session: null,
    async connect(opts) {
      connectCalls++;
      assert.deepEqual(opts, { optionalChains: [80002] });
      this.session = { topic: "t1" };
    },
    async disconnect() {
      disconnectCalls++;
      this.session = null;
    },
  };
  const loader = async () => ({
    EthereumProvider: {
      async init(opts) {
        initCalls++;
        initOptions = opts;
        return fakeProvider;
      },
    },
  });

  const p1 = await connectWalletConnect({ projectId: "proj_abc", chainId: 80002, origin: "http://localhost:5173" }, loader);
  const p2 = await connectWalletConnect({ projectId: "proj_abc", chainId: 80002, origin: "http://localhost:5173" }, loader);
  assert.equal(p1, fakeProvider);
  assert.equal(p2, fakeProvider);
  assert.equal(initCalls, 1);
  assert.equal(connectCalls, 1);
  assert.equal(initOptions.showQrModal, true);
  assert.deepEqual(initOptions.optionalChains, [80002]);
  assert.equal(initOptions.projectId, "proj_abc");
  assert.ok(initOptions.rpcMap[80002]);

  await disconnectWalletConnect();
  assert.equal(disconnectCalls, 1);
});

test("clears cache if QR connect is rejected so user can retry", async () => {
  resetWalletConnectCache();
  let initCalls = 0;
  const loader = async () => ({
    EthereumProvider: {
      async init() {
        initCalls++;
        return {
          session: null,
          async connect() {
            if (initCalls === 1) throw new Error("User closed modal");
            this.session = { topic: "ok" };
          },
        };
      },
    },
  });

  await assert.rejects(connectWalletConnect({ projectId: "proj_abc", chainId: 80002 }, loader), /User closed modal/);
  const p = await connectWalletConnect({ projectId: "proj_abc", chainId: 80002 }, loader);
  assert.equal(initCalls, 2);
  assert.ok(p.session);
  resetWalletConnectCache();
});
