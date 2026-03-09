import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { writeFileSync } from "fs";
import { resolve, dirname } from "path";
import { fileURLToPath } from "url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const AGENT_COUNT = Number(process.env.AGENT_COUNT) || 50;

interface WalletEntry {
  index: number;
  privateKey: string;
  address: string;
}

const wallets: WalletEntry[] = [];

for (let i = 0; i < AGENT_COUNT; i++) {
  const privateKey = generatePrivateKey();
  const account = privateKeyToAccount(privateKey);
  wallets.push({
    index: i,
    privateKey,
    address: account.address,
  });
}

const outputPath = resolve(__dirname, "../agents/wallets.json");
writeFileSync(outputPath, JSON.stringify(wallets, null, 2));

console.log(`Generated ${AGENT_COUNT} wallets → agents/wallets.json`);
wallets.forEach((w) => console.log(`  [${w.index}] ${w.address}`));
