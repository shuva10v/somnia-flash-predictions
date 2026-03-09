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

const chain = {
  id: 50312,
  name: "Somnia Testnet",
  nativeCurrency: { name: "STT", symbol: "STT", decimals: 18 },
  rpcUrls: { default: { http: [RPC_URL] } },
} as const;

const funderAccount = privateKeyToAccount(FUNDER_KEY);
const publicClient = createPublicClient({ chain, transport: http(RPC_URL) });
const walletClient = createWalletClient({ account: funderAccount, chain, transport: http(RPC_URL) });

const wallets = JSON.parse(readFileSync(resolve(__dirname, "wallets.json"), "utf-8")) as { address: string }[];

async function main() {
  const bal = await publicClient.getBalance({ address: funderAccount.address });
  console.log(`Funder balance: ${formatEther(bal)} STT`);

  // Check gas price
  const gasPrice = await publicClient.getGasPrice();
  console.log(`Gas price: ${gasPrice} wei`);

  // Try a single transfer with NO gas limit (let it estimate)
  const target = wallets[0].address as Hex;
  console.log(`\nSending 1 STT to ${target}...`);

  try {
    const hash = await walletClient.sendTransaction({
      to: target,
      value: parseEther("1"),
      // No gas override - let viem estimate
    });
    console.log(`TX hash: ${hash}`);
    const receipt = await publicClient.waitForTransactionReceipt({ hash, timeout: 15000 });
    console.log(`Status: ${receipt.status}`);
    console.log(`Gas used: ${receipt.gasUsed}`);
    console.log(`Effective gas price: ${receipt.effectiveGasPrice}`);
  } catch (err: any) {
    console.error(`Failed: ${err.shortMessage || err.message?.slice(0, 200)}`);
    console.error(`Details: ${err.details}`);
  }
}

main().catch(console.error);
