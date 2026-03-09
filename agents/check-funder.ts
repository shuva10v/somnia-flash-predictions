import { createPublicClient, http, formatEther, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import * as dotenv from "dotenv";
import { resolve, dirname } from "path";
import { fileURLToPath } from "url";

const __dirname = dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: resolve(__dirname, "../.env") });

const client = createPublicClient({ transport: http("https://dream-rpc.somnia.network") });
const account = privateKeyToAccount(process.env.PRIVATE_KEY as Hex);

async function main() {
  const bal = await client.getBalance({ address: account.address });
  console.log(`Funder: ${account.address}`);
  console.log(`Balance: ${formatEther(bal)} STT`);

  // Check a tx
  const hash = "0x56bbd31a029a" as Hex; // too short, let me check tx count
  const nonce = await client.getTransactionCount({ address: account.address });
  console.log(`Nonce: ${nonce}`);
}

main().catch(console.error);
