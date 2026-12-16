const hre = require("hardhat");
async function main() {
  const [deployer] = await hre.ethers.getSigners();
  const usdc = await (await hre.ethers.getContractFactory("MockUSDC")).deploy(); await usdc.waitForDeployment();
  const vault = await (await hre.ethers.getContractFactory("CircleVault")).deploy(await usdc.getAddress(), deployer.address); await vault.waitForDeployment();
  const anchor = await (await hre.ethers.getContractFactory("LedgerAnchor")).deploy(deployer.address); await anchor.waitForDeployment();
  console.log("MockUSDC     :", await usdc.getAddress());
  console.log("CircleVault  :", await vault.getAddress());
  console.log("LedgerAnchor :", await anchor.getAddress());
  console.log("\nPut these in backend/.env:\nCHAIN_RPC_URL=http://127.0.0.1:8545\nANCHOR_ADDRESS=" + await anchor.getAddress() +
    "\nANCHOR_PRIVATE_KEY=0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80   (Hardhat test account #0, local only!)");
}
main().catch(e => { console.error(e); process.exit(1); });
