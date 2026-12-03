const Database = require("better-sqlite3");
const bcrypt = require("bcryptjs");
const readline = require("readline");

const db = new Database("./kantin.db");
const rl = readline.createInterface({ input: process.stdin, output: process.stdout });

const accounts = [
  { id: 1, username: "mamasyp" },
  { id: 2, username: "diamond" },
  { id: 3, username: "omahku" },
  { id: 4, username: "koperasi" },
  { id: 5, username: "chibi" },
  { id: 6, username: "xeleraku" },
  { id: 7, username: "bufitri" },
  { id: 8, username: "warga" }
];

function ask(question) {
  return new Promise(resolve => rl.question(question, resolve));
}

async function main() {
  try {
    console.log("\n=== Pembuatan Akun Penjual KantinHarmoni ===");
    console.log("Akun yang sudah ada tidak akan diubah.\n");

    for (const account of accounts) {
      const tenant = db.prepare(
        "SELECT id, name, active FROM tenants WHERE id = ?"
      ).get(account.id);

      if (!tenant || tenant.active !== 1) {
        console.log(`Tenant ID ${account.id} tidak ditemukan/aktif. Dilewati.`);
        continue;
      }

      const existing = db.prepare(
        "SELECT id, username FROM seller_accounts WHERE tenant_id = ?"
      ).get(account.id);

      if (existing) {
        console.log(`${tenant.name}: sudah memiliki akun (${existing.username}), tidak diubah.`);
        continue;
      }

      const usernameTaken = db.prepare(
        "SELECT id FROM seller_accounts WHERE username = ?"
      ).get(account.username);

      if (usernameTaken) {
        console.log(`Username ${account.username} sudah digunakan. Tenant ${tenant.name} dilewati.`);
        continue;
      }

      let password = "";
      while (password.length < 8 || password.length > 72) {
        password = await ask(
          `Buat password untuk ${tenant.name} (${account.username}), 8-72 karakter: `
        );
        if (password.length < 8 || password.length > 72) {
          console.log("Password harus 8-72 karakter.");
        }
      }

      const hash = await bcrypt.hash(password, 12);
      db.prepare(`
        INSERT INTO seller_accounts (tenant_id, username, password_hash)
        VALUES (?, ?, ?)
      `).run(account.id, account.username, hash);

      console.log(`Akun ${tenant.name} berhasil dibuat. Username: ${account.username}\n`);
    }

    console.log("Selesai. Simpan password setiap tenant secara aman.");
  } catch (error) {
    console.error("Gagal membuat akun:", error.message);
    process.exitCode = 1;
  } finally {
    db.close();
    rl.close();
  }
}

main();
