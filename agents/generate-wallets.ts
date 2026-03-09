import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { writeFileSync } from "fs";
import { resolve, dirname } from "path";
import { fileURLToPath } from "url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const WALLET_COUNT = 50;

const wallets = [];
for (let i = 0; i < WALLET_COUNT; i++) {
  const privateKey = generatePrivateKey();
  const account = privateKeyToAccount(privateKey);
  wallets.push({
    index: i,
    privateKey,
    address: account.address,
  });
}

const outPath = resolve(__dirname, "wallets.json");
writeFileSync(outPath, JSON.stringify(wallets, null, 2));
console.log(`Generated ${WALLET_COUNT} wallets → wallets.json`);
