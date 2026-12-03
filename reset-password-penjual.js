
const Database = require("better-sqlite3");
const bcrypt = require("bcryptjs");
const readline = require("readline");

const rl = readline.createInterface({
  input: process.stdin,
  output: process.stdout
});

async function main() {
  let db;

  try {
    const username = (await new Promise(resolve => {
      rl.question("Username penjual: ", resolve);
    })).trim().toLowerCase();

    const password = await new Promise(resolve => {
      rl.question("Password baru (min. 8 karakter): ", resolve);
    });

    if (!/^[a-zA-Z0-9._-]{3,30}$/.test(username)) {
      throw new Error("Format username tidak valid.");
    }

    if (password.length < 8 || password.length > 72) {
      throw new Error("Password harus 8-72 karakter.");
    }

    db = new Database("./kantin.db");

    const seller = db.prepare(
      "SELECT id FROM seller_accounts WHERE username = ?"
    ).get(username);

    if (!seller) {
      throw new Error("Akun penjual tidak ditemukan.");
    }

    const hash = await bcrypt.hash(password, 12);

    db.prepare(
      "UPDATE seller_accounts SET password_hash = ? WHERE id = ?"
    ).run(hash, seller.id);

    console.log("Password berhasil direset!");
    console.log("Username:", username);
    console.log("Silakan login dengan password baru.");
  } catch (error) {
    console.log("Gagal:", error.message);
  } finally {
    if (db) db.close();
    rl.close();
  }
}

main();
