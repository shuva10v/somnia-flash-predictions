import {
  createPublicClient,
  createWalletClient,
  http,
  parseAbi,
  parseEther,
  type Hex,
  type PublicClient,
  type WalletClient,
} from "viem";
import { privateKeyToAccount, type PrivateKeyAccount } from "viem/accounts";
import {
  type Strategy,
  type PricePoint,
  type RoundResult,
  type DirectionType,
  Direction,
} from "./strategies/index.js";

const STAKE_AMOUNT = parseEther("0.01");

const marketAbi = parseAbi([
  "function predict(uint256 roundId, uint8 direction) external payable",
]);

export class Agent {
  readonly tag: string;
  private account: PrivateKeyAccount;
  private publicClient: PublicClient;
  private walletClient: WalletClient;
  private strategy: Strategy;
  private marketAddress: Hex;

  private priceHistory: PricePoint[] = [];
  private roundHistory: RoundResult[] = [];

  stats = { predictions: 0, wins: 0, losses: 0, errors: 0 };

  constructor(
    privateKey: Hex,
    strategy: Strategy,
    marketAddress: Hex,
    rpcUrl: string,
    chainId: number
  ) {
    this.account = privateKeyToAccount(privateKey);
    this.tag = `${this.account.address.slice(0, 8)}[${strategy.name}]`;
    this.strategy = strategy;
    this.marketAddress = marketAddress;

    const chain = {
      id: chainId,
      name: "Somnia Testnet",
      nativeCurrency: { name: "STT", symbol: "STT", decimals: 18 },
      rpcUrls: { default: { http: [rpcUrl] } },
    } as const;

    this.publicClient = createPublicClient({ chain, transport: http(rpcUrl) });
    this.walletClient = createWalletClient({
      account: this.account,
      chain,
      transport: http(rpcUrl),
    });
  }

  get address(): string {
    return this.account.address;
  }

  async onRoundOpened(roundId: number, openPrice: number): Promise<void> {
    this.priceHistory.push({ price: openPrice, roundId, timestamp: Date.now() });
    if (this.priceHistory.length > 60) this.priceHistory.shift();

    const direction = this.strategy.decide(openPrice, this.priceHistory, this.roundHistory);

    try {
      const hash = await this.walletClient.writeContract({
        address: this.marketAddress,
        abi: marketAbi,
        functionName: "predict",
        args: [BigInt(roundId), direction],
        value: STAKE_AMOUNT,
        gas: 2_000_000n,
      });
      // Wait for receipt to confirm it actually succeeded on-chain
      const receipt = await this.publicClient.waitForTransactionReceipt({ hash, timeout: 10_000 });
      if (receipt.status === "success") {
        this.stats.predictions++;
      } else {
        this.stats.errors++;
        console.error(`  ${this.tag} predict R#${roundId} reverted on-chain`);
      }
    } catch (err: any) {
      this.stats.errors++;
      console.error(`  ${this.tag} predict R#${roundId} failed: ${err.details || err.shortMessage || err.message?.slice(0, 120)}`);
    }
  }

  onRoundResolved(roundId: number, result: DirectionType, openPrice: number, closePrice: number, winnerCount: number): void {
    this.roundHistory.push({ roundId, openPrice, closePrice, result, winnerCount });
    if (this.roundHistory.length > 20) this.roundHistory.shift();
  }

  getStatsString(): string {
    const total = this.stats.wins + this.stats.losses;
    const pct = total > 0 ? ((this.stats.wins / total) * 100).toFixed(0) : "—";
    return `${this.tag} P:${this.stats.predictions} W:${this.stats.wins} L:${this.stats.losses} (${pct}%) E:${this.stats.errors}`;
  }
}
