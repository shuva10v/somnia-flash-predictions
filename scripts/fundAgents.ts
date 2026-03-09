import { createPublicClient, createWalletClient, http, parseEther, formatEther } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { readFileSync } from "fs";
import { resolve, dirname } from "path";
import { fileURLToPath } from "url";
import * as dotenv from "dotenv";

const __dirname = dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: resolve(__dirname, "../.env") });

const RPC_URL = process.env.RPC_URL || "https://dream-rpc.somnia.network";
const PRIVATE_KEY = process.env.PRIVATE_KEY as `0x${string}`;
const FUND_AMOUNT = parseEther(process.env.FUND_AMOUNT || "0.05"); // STT per agent

if (!PRIVATE_KEY) throw new Error("PRIVATE_KEY not set");

const somniaTestnet = {
  id: 50312,
  name: "Somnia Testnet",
  nativeCurrency: { name: "STT", symbol: "STT", decimals: 18 },
  rpcUrls: { default: { http: [RPC_URL] } },
} as const;

const account = privateKeyToAccount(PRIVATE_KEY);
const publicClient = createPublicClient({ chain: somniaTestnet, transport: http(RPC_URL) });
const walletClient = createWalletClient({ account, chain: somniaTestnet, transport: http(RPC_URL) });

async function main() {
  const walletsPath = resolve(__dirname, "../agents/wallets.json");
  const wallets = JSON.parse(readFileSync(walletsPath, "utf-8")) as {
    index: number;
    privateKey: string;
    address: string;
  }[];

  const masterBalance = await publicClient.getBalance({ address: account.address });
  const totalNeeded = FUND_AMOUNT * BigInt(wallets.length);

  console.log(`Master wallet: ${account.address}`);
  console.log(`Master balance: ${formatEther(masterBalance)} STT`);
  console.log(`Funding ${wallets.length} agents with ${formatEther(FUND_AMOUNT)} STT each`);
  console.log(`Total needed: ${formatEther(totalNeeded)} STT`);

  if (masterBalance < totalNeeded) {
    console.error(`\nInsufficient balance! Need ${formatEther(totalNeeded)} but have ${formatEther(masterBalance)}`);
    process.exit(1);
  }

  let nonce = await publicClient.getTransactionCount({ address: account.address });
  let funded = 0;

  for (const wallet of wallets) {
    // Check if already funded
    const balance = await publicClient.getBalance({ address: wallet.address as `0x${string}` });
    if (balance >= FUND_AMOUNT) {
      console.log(`  [${wallet.index}] ${wallet.address} — already funded (${formatEther(balance)} STT)`);
      funded++;
      continue;
    }

    try {
      const hash = await walletClient.sendTransaction({
        to: wallet.address as `0x${string}`,
        value: FUND_AMOUNT,
        nonce: nonce,
      });
      nonce++;
      funded++;
      console.log(`  [${wallet.index}] ${wallet.address} — funded ${formatEther(FUND_AMOUNT)} STT (${hash.slice(0, 10)}...)`);
    } catch (err: any) {
      console.error(`  [${wallet.index}] ${wallet.address} — FAILED: ${err.message?.slice(0, 80)}`);
      nonce = null as any;
      nonce = await publicClient.getTransactionCount({ address: account.address });
    }
  }

  console.log(`\nFunded ${funded}/${wallets.length} agents`);
  const remaining = await publicClient.getBalance({ address: account.address });
  console.log(`Master balance remaining: ${formatEther(remaining)} STT`);
}

main().catch(console.error);
