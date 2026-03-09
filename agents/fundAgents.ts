import { createPublicClient, createWalletClient, http, parseEther, formatEther, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { readFileSync } from "fs";
import { resolve, dirname } from "path";
import { fileURLToPath } from "url";
import * as dotenv from "dotenv";

const __dirname = dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: resolve(__dirname, "../.env") });

const RPC_URL = process.env.RPC_URL || "https://dream-rpc.somnia.network";
const PRIVATE_KEY = process.env.PRIVATE_KEY as Hex;
const FUND_AMOUNT = parseEther(process.env.FUND_AMOUNT || "0.05");

if (!PRIVATE_KEY) throw new Error("PRIVATE_KEY not set");

const chain = {
  id: 50312,
  name: "Somnia Testnet",
  nativeCurrency: { name: "STT", symbol: "STT", decimals: 18 },
  rpcUrls: { default: { http: [RPC_URL] } },
} as const;

const account = privateKeyToAccount(PRIVATE_KEY);
const publicClient = createPublicClient({ chain, transport: http(RPC_URL) });
const walletClient = createWalletClient({ account, chain, transport: http(RPC_URL) });

async function main() {
  const wallets = JSON.parse(readFileSync(resolve(__dirname, "wallets.json"), "utf-8")) as {
    index: number; privateKey: string; address: string;
  }[];

  const masterBal = await publicClient.getBalance({ address: account.address });
  console.log(`Master: ${account.address} (${formatEther(masterBal)} STT)`);
  console.log(`Funding ${wallets.length} agents with ${formatEther(FUND_AMOUNT)} STT each\n`);

  let nonce = await publicClient.getTransactionCount({ address: account.address });

  for (const w of wallets) {
    const bal = await publicClient.getBalance({ address: w.address as Hex });
    if (bal >= FUND_AMOUNT) {
      console.log(`  [${w.index}] ${w.address} — already has ${formatEther(bal)} STT`);
      continue;
    }
    try {
      const hash = await walletClient.sendTransaction({
        to: w.address as Hex,
        value: FUND_AMOUNT,
        nonce,
      });
      nonce++;
      console.log(`  [${w.index}] ${w.address} — sent ${formatEther(FUND_AMOUNT)} STT (${hash.slice(0, 10)}...)`);
    } catch (err: any) {
      console.error(`  [${w.index}] FAILED: ${err.message?.slice(0, 80)}`);
      nonce = await publicClient.getTransactionCount({ address: account.address });
    }
  }

  const remaining = await publicClient.getBalance({ address: account.address });
  console.log(`\nMaster remaining: ${formatEther(remaining)} STT`);
}

main().catch(console.error);
