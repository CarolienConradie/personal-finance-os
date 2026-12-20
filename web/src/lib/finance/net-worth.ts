/** What is owed on a card or loan. At or above zero it is paid up or in credit, so nothing. */
export function owedMinor(balance: bigint): bigint {
  return balance < 0n ? -balance : 0n;
}

/** How far a card or loan has been paid beyond what was owed. */
export function inCreditMinor(balance: bigint): bigint {
  return balance > 0n ? balance : 0n;
}

export function isDebtAccount(type: string): boolean {
  return type === "credit_card" || type === "loan";
}

/**
 * Assets, liabilities and net worth over the accounts marked "include in net worth".
 *
 * A card or loan counts what is owed as a liability. One paid beyond its balance is in
 * credit, so that money counts as an asset instead.
 */
export function netWorthTotals(
  accounts: Array<{ id: number; type: string; includeInNetWorth: boolean }>,
  balances: Map<number, bigint>,
) {
  let assetsMinor = 0n;
  let liabilitiesMinor = 0n;

  for (const account of accounts) {
    if (!account.includeInNetWorth) continue;
    const balance = balances.get(account.id) ?? 0n;
    if (isDebtAccount(account.type)) {
      assetsMinor += inCreditMinor(balance);
      liabilitiesMinor += owedMinor(balance);
    } else {
      assetsMinor += balance;
    }
  }

  return { assetsMinor, liabilitiesMinor, netWorthMinor: assetsMinor - liabilitiesMinor };
}
