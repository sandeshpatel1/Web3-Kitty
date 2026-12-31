export function quote(paise, rate, decimals) {
  if (!Number.isSafeInteger(rate) || rate<1 || rate>2147483647 || !Number.isInteger(decimals) || decimals<0 || decimals>18)
    throw Error("Invalid quote configuration");
  const units = (BigInt(paise)*10n**BigInt(decimals)+BigInt(rate)-1n)/BigInt(rate);
  if (units<1n || units>9000000000000000000n) throw Error("Amount outside payment limits");
  return String(units);
}

export function matches(i, payment, timestamp) {
  return payment.from === i.sender && String(payment.amount) === i.exact_units &&
    payment.to === i.treasury && timestamp >= Number(i.started) && timestamp <= Number(i.deadline);
}