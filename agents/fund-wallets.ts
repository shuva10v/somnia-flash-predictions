import { createPublicClient, createWalletClient, http, parseEther, formatEther, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { readFileSync } from "fs";
import { resolve, dirname } from "path";
import { fileURLToPath } from "url";
import * as dotenv from "dotenv";

const __dirname = dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: resolve(__dirname, "../.env") });

const RPC_URL = process.env.RPC_URL!;
const FUNDER_KEY = process.env.PRIVATE_KEY as Hex;
const FUND_AMOUNT = parseEther("1");
const AGENT_COUNT = 50; // Fund all wallets regardless of .env setting

const chain = {
  id: 50312,
  name: "Somnia Testnet",
  nativeCurrency: { name: "STT", symbol: "STT", decimals: 18 },
  rpcUrls: { default: { http: [RPC_URL] } },
} as const;

const funderAccount = privateKeyToAccount(FUNDER_KEY);
const publicClient = createPublicClient({ chain, transport: http(RPC_URL) });
const walletClient = createWalletClient({ account: funderAccount, chain, transport: http(RPC_URL) });

async function main() {
  const wallets = JSON.parse(readFileSync(resolve(__dirname, "wallets.json"), "utf-8")) as { address: string }[];
  const count = Math.min(AGENT_COUNT, wallets.length);

  const funderBalance = await publicClient.getBalance({ address: funderAccount.address });
  console.log(`Funder: ${funderAccount.address}`);
  console.log(`Balance: ${formatEther(funderBalance)} STT`);
  console.log(`Funding ${count} wallets with ${formatEther(FUND_AMOUNT)} STT each\n`);

  let funded = 0;

  for (let i = 0; i < count; i++) {
    const w = wallets[i];
    try {
      const bal = await publicClient.getBalance({ address: w.address as Hex });
      if (bal >= FUND_AMOUNT) {
        console.log(`  [${i}] ${w.address.slice(0, 10)}... already has ${formatEther(bal)} STT, skipping`);
        funded++;
        continue;
      }

      const hash = await walletClient.sendTransaction({
        to: w.address as Hex,
        value: FUND_AMOUNT,
        // Let viem estimate gas (Somnia needs ~421k for transfers)
      });

      const receipt = await publicClient.waitForTransactionReceipt({ hash, timeout: 15000 });
      if (receipt.status === "success") {
        console.log(`  [${i}] ${w.address.slice(0, 10)}... funded ✓`);
        funded++;
      } else {
        console.log(`  [${i}] ${w.address.slice(0, 10)}... REVERTED`);
      }
    } catch (err: any) {
      console.error(`  [${i}] ${w.address.slice(0, 10)}... FAILED: ${err.shortMessage || err.message?.slice(0, 80)}`);
    }
  }

  console.log(`\n${funded}/${count} wallets funded`);
}

main().catch(console.error);
