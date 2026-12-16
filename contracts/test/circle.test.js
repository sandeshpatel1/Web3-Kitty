const { expect } = require("chai");
const { ethers } = require("hardhat");
const { time } = require("@nomicfoundation/hardhat-network-helpers");

const U = n => BigInt(n) * 10n ** 6n;
async function setup() {
  const [owner, a, b, c, x] = await ethers.getSigners();
  const usdc = await (await ethers.getContractFactory("MockUSDC")).deploy();
  const vault = await (await ethers.getContractFactory("CircleVault")).deploy(await usdc.getAddress(), owner.address);
  for (const s of [a, b, c]) { await usdc.mint(s.address, U(1000)); await usdc.connect(s).approve(await vault.getAddress(), U(1000)); }
  await vault.connect(a).createCircle(U(100), 3, 3000, 86400, 3600);
  await vault.connect(b).join(1); await vault.connect(c).join(1); await vault.connect(a).start(1);
  return { owner, a, b, c, x, usdc, vault };
}

describe("CircleVault", () => {
  it("runs a full cycle: highest discount wins, dividend is shared, accounting is exact", async () => {
    const { a, b, c, usdc, vault } = await setup();
    for (const s of [a, b, c]) await vault.connect(s).contribute(1);
    await vault.connect(b).bid(1, 2000); await vault.connect(c).bid(1, 1000);
    await expect(vault.connect(a).close(1)).to.emit(vault, "CycleClosed").withArgs(1, 1, b.address, 2000, U(240), U(20));
    expect(await vault.claimable(b.address)).to.equal(U(260));
    expect(await vault.claimable(a.address)).to.equal(U(20));
    expect(await vault.claimable(c.address)).to.equal(U(20));
    expect(await usdc.balanceOf(await vault.getAddress())).to.equal(U(300)); // 260 + 20 + 20 = pot
    await vault.connect(b).withdraw();
    expect(await usdc.balanceOf(b.address)).to.equal(U(1000) - U(100) + U(260));
    await expect(vault.connect(b).withdraw()).to.be.revertedWith("nothing to withdraw");
  });
  it("winner of an earlier cycle cannot bid again and the circle completes", async () => {
    const { a, b, c, vault } = await setup();
    for (let cyc = 0; cyc < 3; cyc++) {
      for (const s of [a, b, c]) await vault.connect(s).contribute(1);
      if (cyc === 0) await vault.connect(b).bid(1, 500);
      if (cyc === 1) await expect(vault.connect(b).bid(1, 500)).to.be.revertedWith("not eligible");
      await vault.connect(a).close(1);
    }
    expect((await vault.circles(1)).phase).to.equal(3); // Done
    for (const s of [a, b, c]) expect(await vault.hasWon(1, s.address)).to.equal(true);
  });
  it("rejects outsiders, double payment and over-limit bids", async () => {
    const { a, b, c, x, vault } = await setup();
    await expect(vault.connect(x).contribute(1)).to.be.revertedWith("not member");
    await vault.connect(a).contribute(1);
    await expect(vault.connect(a).contribute(1)).to.be.revertedWith("already paid");
    for (const s of [b, c]) await vault.connect(s).contribute(1);
    await expect(vault.connect(b).bid(1, 3001)).to.be.revertedWith("above max");
    await expect(vault.connect(x).close(1)).to.be.revertedWith("too early");
    await time.increase(3601);
    await vault.connect(x).close(1); // anyone can close after the window
  });
  it("refunds everyone if members stop paying (escape hatch)", async () => {
    const { a, b, vault } = await setup();
    await vault.connect(a).contribute(1); await vault.connect(b).contribute(1);
    await expect(vault.cancelStuck(1)).to.be.revertedWith("not stuck");
    await time.increase(86400 + 7 * 86400 + 5);
    await vault.cancelStuck(1);
    expect(await vault.claimable(a.address)).to.equal(U(100));
    expect(await vault.claimable(b.address)).to.equal(U(100));
  });
  it("owner can pause new activity but cannot touch funds; withdrawals still work", async () => {
    const { owner, a, b, c, vault } = await setup();
    for (const s of [a, b, c]) await vault.connect(s).contribute(1);
    await vault.connect(a).close(1);
    await vault.connect(owner).pause();
    await expect(vault.connect(a).createCircle(U(1), 2, 0, 3600, 60)).to.be.revertedWithCustomError(vault, "EnforcedPause");
    await vault.connect(a).withdraw(); // not blocked by pause
    expect(vault.interface.fragments.filter(f => f.type === "function" && /rescue|sweep|emergency/i.test(f.name))).to.have.length(0);
  });
});
describe("LedgerAnchor", () => {
  it("is write-once and owner-only", async () => {
    const [o, x] = await ethers.getSigners();
    const an = await (await ethers.getContractFactory("LedgerAnchor")).deploy(o.address);
    const id = ethers.id("circle-1"), h = ethers.id("payload");
    await an.anchor(id, 1, h);
    expect(await an.anchors(id, 1)).to.equal(h);
    await expect(an.anchor(id, 1, ethers.id("other"))).to.be.revertedWith("already anchored");
    await expect(an.connect(x).anchor(id, 2, h)).to.be.revertedWithCustomError(an, "OwnableUnauthorizedAccount");
  });
});
