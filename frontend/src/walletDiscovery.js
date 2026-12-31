export function listenWallets(browser, publish) {
  const choices=[];
  function add(provider,name,key) {
    if(typeof provider?.request!=="function" || choices.some(c=>c.provider===provider)) return;
    const label=name || (provider.isBitKeep || provider.isBitgetWallet ? "Bitget Wallet"
      : provider.isCoinbaseWallet ? "Coinbase Wallet" : provider.isTrust ? "Trust Wallet"
      : provider.isRabby ? "Rabby" : provider.isMetaMask ? "MetaMask" : "Browser wallet");
    choices.push({provider,label,key:key || label});
    publish([...choices]);
  }
  const announce=({detail})=>add(detail?.provider,detail?.info?.name,detail?.info?.rdns);
  browser.addEventListener("eip6963:announceProvider",announce);
  browser.dispatchEvent(new Event("eip6963:requestProvider"));
  add(browser.bitkeep?.ethereum,"Bitget Wallet");
  add(browser.bitgetWallet?.ethereum,"Bitget Wallet");
  add(browser.coinbaseWalletExtension,"Coinbase Wallet");
  add(browser.trustwallet?.ethereum,"Trust Wallet");
  add(browser.okxwallet,"OKX Wallet");
  for(const provider of browser.ethereum?.providers || []) add(provider);
  if(!choices.length || !browser.ethereum?.providers?.length) add(browser.ethereum);
  return ()=>browser.removeEventListener("eip6963:announceProvider",announce);
}