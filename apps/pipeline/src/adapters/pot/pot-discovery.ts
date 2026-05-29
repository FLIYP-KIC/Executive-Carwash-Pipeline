export type MapFetcher = (siteUrl: string) => Promise<string[]>;

const POT_HINT = /(ordenamiento|ordenaci[oó]n territorial|\bpot\b|calificaci[oó]n|zonificaci[oó]n)/i;

export class PotDiscovery {
  constructor(private readonly mapSite: MapFetcher) {}

  async discover(siteUrl: string): Promise<string[]> {
    const urls = await this.mapSite(siteUrl);
    return urls.filter((u) => POT_HINT.test(u));
  }
}
