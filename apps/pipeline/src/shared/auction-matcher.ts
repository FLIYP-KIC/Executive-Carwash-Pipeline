/** Auctions with a direct catastro hint match exactly; otherwise unmatched (0). */
export function confidenceForCatastro(catastroExists: boolean): number {
  return catastroExists ? 1.0 : 0;
}
