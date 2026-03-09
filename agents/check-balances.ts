import { createPublicClient, http, formatEther, type Hex } from "viem";
import { readFileSync } from "fs";
import { resolve, dirname } from "path";
import { fileURLToPath } from "url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const client = createPublicClient({ transport: http("https://dream-rpc.somnia.network") });
const wallets = JSON.parse(readFileSync(resolve(__dirname, "wallets.json"), "utf-8")) as { address: string }[];

async function main() {
  let funded = 0;
  let totalBal = 0n;
  for (const w of wallets) {
    const bal = await client.getBalance({ address: w.address as Hex });
    if (bal > 0n) funded++;
    totalBal += bal;
  }
  console.log(`${funded}/${wallets.length} wallets funded`);
  console.log(`Total balance: ${formatEther(totalBal)} STT`);

  // Show first 5
  for (const w of wallets.slice(0, 5)) {
    const bal = await client.getBalance({ address: w.address as Hex });
    console.log(`  ${w.address.slice(0, 10)}... ${formatEther(bal)} STT`);
  }
}

main().catch(console.error);
