
const express = require("express");
const Database = require("better-sqlite3");
const path = require("path");
const fs = require("fs");
const multer = require("multer");
const crypto = require("crypto");
const bcrypt = require("bcryptjs");
const session = require("express-session");
const SQLiteStore = require("connect-sqlite3")(session);
const app = express();
const PORT = process.env.PORT || 3000;

// Vercel Functions memiliki filesystem aplikasi yang read-only.
 // Untuk demo, database dan file unggahan runtime disalin ke /tmp.
 // Catatan: /tmp bersifat sementara dan tidak cocok untuk data produksi permanen.
const runtimeDir = process.env.VERCEL
  ? path.join("/tmp", "kantinhijau-runtime")
  : __dirname;
fs.mkdirSync(runtimeDir, { recursive: true });

const seedDatabasePath = path.join(__dirname, "kantin.db");
const runtimeDatabasePath = path.join(runtimeDir, "kantin.db");
if (process.env.VERCEL && !fs.existsSync(runtimeDatabasePath)) {
  fs.copyFileSync(seedDatabasePath, runtimeDatabasePath);
}
const db = new Database(process.env.VERCEL ? runtimeDatabasePath : seedDatabasePath);
db.pragma("journal_mode = WAL");
db.pragma("foreign_keys = ON");

app.use(express.json({ limit: "1mb" }));

const SESSION_SECRET = process.env.SESSION_SECRET;

if (!SESSION_SECRET || SESSION_SECRET.length < 32) {
  throw new Error(
    "SESSION_SECRET wajib diatur dan minimal 32 karakter."
  );
}

app.use(session({
  name: "kantinhijau.sid",
  secret: SESSION_SECRET,
  resave: false,
  saveUninitialized: false,
  store: new SQLiteStore({
    db: "sessions.sqlite",
    dir: runtimeDir,
    concurrentDB: true
  }),
  cookie: {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    maxAge: 7 * 24 * 60 * 60 * 1000
  }
}));

const uploadDir = path.join(runtimeDir, "uploads");
fs.mkdirSync(uploadDir, { recursive: true });

app.use(express.static(path.join(__dirname, "public")));
app.use("/uploads", express.static(path.join(__dirname, "public", "uploads")));
app.use("/uploads", express.static(uploadDir));

const photoStorage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, uploadDir),
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    cb(null, `${crypto.randomUUID()}${ext}`);
  }
});

const photoUpload = multer({
  storage: photoStorage,
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    const allowed = ["image/jpeg", "image/png", "image/webp"];
    if (!allowed.includes(file.mimetype)) {
      return cb(new Error("Gunakan foto JPG, PNG, atau WebP."));
    }
    cb(null, true);
  }
});

// Kunci admin wajib disetel melalui environment variable.
const ADMIN_KEY = process.env.ADMIN_KEY;

function requireAdmin(req, res, next) {
  if (!ADMIN_KEY || req.get("x-admin-key") !== ADMIN_KEY) {
    return res.status(401).json({
      error: "Akses admin ditolak."
    });
  }
  next();
}

function requireStudent(req, res, next) {
  const studentId = req.session?.studentId;

  if (!studentId) {
    return res.status(401).json({
      error: "Silakan login terlebih dahulu."
    });
  }

  const student = db.prepare(
    "SELECT id FROM students WHERE id = ?"
  ).get(studentId);

  if (!student) {
    return req.session.destroy(() => {
      res.status(401).json({
        error: "Akun tidak ditemukan. Silakan login kembali."
      });
    });
  }

  next();
}
// DATABASE
db.exec(`
  CREATE TABLE IF NOT EXISTS students (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    nim TEXT NOT NULL UNIQUE,
    prodi TEXT NOT NULL,
    kelas TEXT NOT NULL,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS menu (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    price INTEGER NOT NULL CHECK(price >= 0),
    available INTEGER NOT NULL DEFAULT 1
  );

  CREATE TABLE IF NOT EXISTS orders (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    student_id INTEGER NOT NULL,
    total INTEGER NOT NULL,
    equipment TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'menunggu',
    points_awarded INTEGER NOT NULL DEFAULT 0,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY(student_id) REFERENCES students(id)
  );

  CREATE TABLE IF NOT EXISTS order_items (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    order_id INTEGER NOT NULL,
    menu_id INTEGER NOT NULL,
    quantity INTEGER NOT NULL CHECK(quantity > 0),
    price INTEGER NOT NULL,
    FOREIGN KEY(order_id) REFERENCES orders(id),
    FOREIGN KEY(menu_id) REFERENCES menu(id)
  );

  CREATE TABLE IF NOT EXISTS returns (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    order_id INTEGER NOT NULL UNIQUE,
    photo TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'menunggu',
    reviewed_at TEXT,
    FOREIGN KEY(order_id) REFERENCES orders(id)
  );

  CREATE TABLE IF NOT EXISTS point_ledger (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    student_id INTEGER NOT NULL,
    order_id INTEGER NOT NULL,
    points INTEGER NOT NULL,
    reason TEXT NOT NULL,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(order_id, reason),
    FOREIGN KEY(student_id) REFERENCES students(id),
    FOREIGN KEY(order_id) REFERENCES orders(id)
  );
`);

/* MIGRASI AKUN KANTIN HARMONI
   Mempertahankan ID mahasiswa dan relasi pesanan lama. */

const studentColumns = db.prepare(
  "PRAGMA table_info(students)"
).all();

const hasColumn = (name) =>
  studentColumns.some((column) => column.name === name);

if (!hasColumn("password_hash")) {
  db.exec("ALTER TABLE students ADD COLUMN password_hash TEXT");
}

if (!hasColumn("username")) {
  db.exec("ALTER TABLE students ADD COLUMN username TEXT");
}

if (!hasColumn("user_type")) {
  db.exec("ALTER TABLE students ADD COLUMN user_type TEXT");
}

// Periksa apakah NIM, prodi, dan kelas masih wajib diisi.
// Jika iya, bangun ulang tabel agar akun umum boleh tidak memilikinya.
const refreshedColumns = db.prepare(
  "PRAGMA table_info(students)"
).all();

const requiredProfileFields = ["nim", "prodi", "kelas"];
const needsRebuild = requiredProfileFields.some((name) => {
  const column = refreshedColumns.find((item) => item.name === name);
  return column && column.notnull === 1;
});

if (needsRebuild) {
  const migrateStudents = db.transaction(() => {
    db.exec(`
      CREATE TABLE students_new (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        username TEXT UNIQUE,
        user_type TEXT,
        nim TEXT UNIQUE,
        prodi TEXT,
        kelas TEXT,
        password_hash TEXT,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP
      );

      INSERT INTO students_new (
        id, name, nim, prodi, kelas, password_hash,
        username, user_type, created_at
      )
      SELECT
        id, name, nim, prodi, kelas, password_hash,
        username, user_type, created_at
      FROM students;

      DROP TABLE students;
      ALTER TABLE students_new RENAME TO students;
    `);
  });

  // Foreign key dinonaktifkan sementara untuk migrasi tabel.
  db.pragma("foreign_keys = OFF");

  try {
    migrateStudents();
  } finally {
    db.pragma("foreign_keys = ON");
  }

  // Pastikan relasi pesanan dan poin lama tetap valid.
  const foreignKeyProblems = db.pragma("foreign_key_check");

  if (foreignKeyProblems.length > 0) {
    console.error("Peringatan: ditemukan masalah relasi database.",
      foreignKeyProblems);
    throw new Error("Pemeriksaan relasi database gagal setelah migrasi.");
  }

  console.log("Migrasi akun berhasil.");
} else {
  console.log("Struktur akun sudah mendukung kolom tambahan.");
}
// Data mahasiswa dan pesanan lama tetap dipertahankan.

const menuColumns = db.prepare("PRAGMA table_info(menu)").all();

if (!menuColumns.some((column) => column.name === "image_url")) {
  db.exec("ALTER TABLE menu ADD COLUMN image_url TEXT");
}

/* MIGRASI TENANT KANTIN
   Menambah kolom tanpa menghapus data lama. */

db.exec(`
  CREATE TABLE IF NOT EXISTS tenants (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL UNIQUE,
    active INTEGER NOT NULL DEFAULT 1
  );
`);

// Jangan membuat tenant contoh otomatis. Database sudah berisi tenant asli.

function ensureColumn(tableName, columnName, definition) {
  const columns = db.prepare(
    `PRAGMA table_info(${tableName})`
  ).all();

  if (!columns.some(column => column.name === columnName)) {
    db.exec(
      `ALTER TABLE ${tableName} ADD COLUMN ${columnName} ${definition}`
    );
  }
}

ensureColumn("students", "password_hash", "TEXT");
ensureColumn("menu", "tenant_id", "INTEGER NOT NULL DEFAULT 1");
ensureColumn("menu", "stock", "INTEGER NOT NULL DEFAULT 0");
ensureColumn("orders", "tenant_id", "INTEGER NOT NULL DEFAULT 1");
ensureColumn("orders", "notes", "TEXT NOT NULL DEFAULT ''");
ensureColumn("orders", "payment_method", "TEXT NOT NULL DEFAULT 'cash'");
ensureColumn("orders", "payment_proof", "TEXT");
// Kolom tambahan untuk fitur profil pengguna.
// ensureColumn mencegah kolom dibuat ulang jika sudah tersedia.
ensureColumn("students", "email", "TEXT");
ensureColumn("students", "avatar_icon", "TEXT");
ensureColumn("students", "avatar_filename", "TEXT");
db.exec(`
  CREATE TABLE IF NOT EXISTS seller_accounts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    tenant_id INTEGER NOT NULL UNIQUE,
    username TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (tenant_id) REFERENCES tenants(id)
  );
`);

// Menu contoh dimasukkan hanya jika tabel menu masih kosong.
const menuCount = db.prepare(
  "SELECT COUNT(*) AS total FROM menu"
).get().total;

if (menuCount === 0) {
  const insertMenu = db.prepare(
    "INSERT INTO menu (name, price) VALUES (?, ?)"
  );

  const seedMenus = [
    ["Nasi Goreng", 15000],
    ["Nasi Ayam", 18000],
    ["Mie Goreng", 12000],
    ["Soto Ayam", 14000],
    ["Nasi Uduk", 10000],
    ["Air Mineral", 4000],
    ["Es Teh", 4000],
    ["Jus Jeruk", 8000]
  ];

  const seed = db.transaction(() => {
    for (const item of seedMenus) {
      insertMenu.run(...item);
    }
  });

  seed();
}

// STATUS SERVER
app.get("/api/health", (req, res) => {
  res.json({
    status: "ok",
    aplikasi: "KantinHijau"
  });
});

// LOGIN / PEMBUATAN PROFIL UJI COBA


function publicStudent(student) {
  return {
    id: student.id,
    name: student.name,
    username: student.username || null,
    user_type: student.user_type || "mahasiswa",
    nim: student.nim || "",
    prodi: student.prodi || "",
    kelas: student.kelas || "",
    email: student.email || "",
    avatar_icon: student.avatar_icon || "user-round",
    avatar_filename: student.avatar_filename || null,
    has_avatar_photo: Boolean(student.avatar_filename)
  };
}

// PENDAFTARAN AKUN MAHASISWA

function startStudentSession(req, res, student) {
  // Simpan sesi penjual jika sebelumnya sudah login.
  const sellerId = req.session?.sellerId;
  const sellerTenantId = req.session?.sellerTenantId;

  req.session.regenerate((error) => {
    if (error) {
      console.error("Gagal membuat sesi mahasiswa:", error);
      return res.status(500).json({
        error: "Gagal membuat sesi login mahasiswa."
      });
    }

    // Buat sesi mahasiswa.
    req.session.studentId = student.id;

    // Pulihkan sesi penjual agar kedua dashboard
    // bisa digunakan tanpa saling menghapus sesi.
    if (sellerId != null) {
      req.session.sellerId = sellerId;
    }

    if (sellerTenantId != null) {
      req.session.sellerTenantId = sellerTenantId;
    }

    req.session.save((saveError) => {
      if (saveError) {
        console.error("Gagal menyimpan sesi mahasiswa:", saveError);
        return res.status(500).json({
          error: "Gagal menyimpan sesi login mahasiswa."
        });
      }

      return res.json({
        message: "Login berhasil.",
        student: publicStudent(student)
      });
    });
  });
}

app.post("/api/register", async (req, res) => {
  const { nama, nim, prodi, kelas, password, confirmPassword } =
    req.body || {};

  if (![nama, nim, prodi, kelas, password, confirmPassword]
    .every(value => typeof value === "string" && value.trim())) {
    return res.status(400).json({
      error: "Semua kolom wajib diisi."
    });
  }

  const data = {
    nama: nama.trim(),
    nim: nim.trim(),
    prodi: prodi.trim(),
    kelas: kelas.trim()
  };

  if (
    data.nama.length > 100 ||
    data.nim.length > 30 ||
    data.prodi.length > 100 ||
    data.kelas.length > 50
  ) {
    return res.status(400).json({
      error: "Ada data yang melebihi batas karakter."
    });
  }

  if (password.length < 8 || password.length > 72) {
    return res.status(400).json({
      error: "Password harus terdiri dari 8–72 karakter."
    });
  }

  if (password !== confirmPassword) {
    return res.status(400).json({
      error: "Konfirmasi password tidak cocok."
    });
  }

  try {
    let student = db.prepare(
      "SELECT id, name, nim, prodi, kelas, password_hash FROM students WHERE nim = ?"
    ).get(data.nim);

    const passwordHash = await bcrypt.hash(password, 12);

    if (student) {
      // Akun lama tanpa password dapat diaktifkan jika profil cocok.
      // Ini bukan verifikasi identitas resmi mahasiswa.
      if (student.password_hash) {
        return res.status(409).json({
          error: "NIM sudah memiliki akun. Silakan login."
        });
      }

      if (
        student.name !== data.nama ||
        student.prodi !== data.prodi ||
        student.kelas !== data.kelas
      ) {
        return res.status(409).json({
          error: "NIM sudah terdaftar dengan data berbeda. Hubungi admin."
        });
      }

      db.prepare(
        "UPDATE students SET password_hash = ? WHERE id = ?"
      ).run(passwordHash, student.id);
    } else {
      const result = db.prepare(`
        INSERT INTO students (name, nim, prodi, kelas, password_hash)
        VALUES (?, ?, ?, ?, ?)
      `).run(
        data.nama,
        data.nim,
        data.prodi,
        data.kelas,
        passwordHash
      );

      student = {
        id: Number(result.lastInsertRowid),
        name: data.nama,
        nim: data.nim,
        prodi: data.prodi,
        kelas: data.kelas
      };
    }

    student = db.prepare(
      "SELECT id, name, nim, prodi, kelas FROM students WHERE nim = ?"
    ).get(data.nim);

    startStudentSession(req, res, student);
  } catch (error) {
    console.error(error);
    res.status(500).json({
      error: "Pendaftaran gagal disimpan."
    });
  }
});

/* PENDAFTARAN PENGGUNA DENGAN USERNAME */

db.exec(`
  CREATE UNIQUE INDEX IF NOT EXISTS idx_students_username
  ON students(username)
  WHERE username IS NOT NULL;
`);

app.post("/api/register-username", async (req, res) => {
  const { nama, username, userType, password, confirmPassword } =
    req.body || {};

  if (
    typeof nama !== "string" ||
    typeof username !== "string" ||
    typeof userType !== "string" ||
    typeof password !== "string" ||
    typeof confirmPassword !== "string"
  ) {
    return res.status(400).json({
      error: "Data pendaftaran tidak lengkap."
    });
  }

  const name = nama.trim();
  const account = username.trim().toLowerCase();
  const allowedTypes = ["mahasiswa", "dosen", "tendik", "umum"];

  if (!name || !account || !password || !confirmPassword) {
    return res.status(400).json({
      error: "Semua kolom wajib diisi."
    });
  }

  if (name.length > 100) {
    return res.status(400).json({
      error: "Nama maksimal 100 karakter."
    });
  }

  if (!/^[a-zA-Z0-9_.]{3,30}$/.test(account)) {
    return res.status(400).json({
      error: "Username harus 3–30 karakter dan hanya boleh berisi huruf, angka, titik, atau garis bawah."
    });
  }

  if (!allowedTypes.includes(userType)) {
    return res.status(400).json({
      error: "Jenis pengguna tidak valid."
    });
  }

  if (password.length < 8 || password.length > 72) {
    return res.status(400).json({
      error: "Password harus terdiri dari 8–72 karakter."
    });
  }

  if (password !== confirmPassword) {
    return res.status(400).json({
      error: "Konfirmasi password tidak cocok."
    });
  }

  try {
    const existing = db.prepare(
      "SELECT id FROM students WHERE username = ?"
    ).get(account);

    if (existing) {
      return res.status(409).json({
        error: "Username sudah digunakan. Silakan pilih username lain."
      });
    }

    const passwordHash = await bcrypt.hash(password, 12);

    const result = db.prepare(`
      INSERT INTO students (
        name, username, user_type, nim, prodi, kelas, password_hash
      )
      VALUES (?, ?, ?, NULL, NULL, NULL, ?)
    `).run(name, account, userType, passwordHash);

    const user = db.prepare(`
      SELECT id, name, username, user_type, nim, prodi, kelas
      FROM students
      WHERE id = ?
    `).get(Number(result.lastInsertRowid));

    startStudentSession(req, res, user);
  } catch (error) {
    if (String(error.code || "").includes("SQLITE_CONSTRAINT")) {
      return res.status(409).json({
        error: "Username sudah digunakan atau data tidak valid."
      });
    }

    console.error("Pendaftaran username gagal:", error);
    res.status(500).json({
      error: "Pendaftaran gagal diproses."
    });
  }
});

/* LOGIN PENGGUNA DENGAN USERNAME DAN PASSWORD */

app.post("/api/login-username", async (req, res) => {
  const { username, password } = req.body || {};

  if (
    typeof username !== "string" ||
    !username.trim() ||
    typeof password !== "string" ||
    !password
  ) {
    return res.status(400).json({
      error: "Username dan password wajib diisi."
    });
  }

  try {
    const user = db.prepare(`
      SELECT id, name, username, user_type, nim, prodi, kelas,
             password_hash
      FROM students
      WHERE username = ?
    `).get(username.trim().toLowerCase());

    if (
      !user ||
      !user.password_hash ||
      !(await bcrypt.compare(password, user.password_hash))
    ) {
      return res.status(401).json({
        error: "Username atau password salah."
      });
    }

    startStudentSession(req, res, user);
  } catch (error) {
    console.error("Login username gagal:", error);

    res.status(500).json({
      error: "Login gagal diproses."
    });
  }
});

// LOGIN DENGAN NIM DAN PASSWORD
app.post("/api/login", async (req, res) => {
  const { nim, password } = req.body || {};

  if (
    typeof nim !== "string" ||
    !nim.trim() ||
    typeof password !== "string" ||
    !password
  ) {
    return res.status(400).json({
      error: "NIM dan password wajib diisi."
    });
  }

  try {
    const student = db.prepare(`
      SELECT id, name, nim, prodi, kelas, password_hash
      FROM students
      WHERE nim = ?
    `).get(nim.trim());

    if (
      !student ||
      !student.password_hash ||
      !(await bcrypt.compare(password, student.password_hash))
    ) {
      return res.status(401).json({
        error: "NIM atau password salah."
      });
    }

    startStudentSession(req, res, student);
  } catch (error) {
    console.error(error);
    res.status(500).json({
      error: "Login gagal diproses."
    });
  }
});

/* =========================
   LOGIN DAN AKUN PENJUAL
========================= */

// Login penjual
app.post("/api/seller/login", async (req, res) => {
  const { username, password } = req.body || {};

  if (
    typeof username !== "string" ||
    !username.trim() ||
    typeof password !== "string" ||
    !password
  ) {
    return res.status(400).json({
      error: "Username dan password wajib diisi."
    });
  }

  try {
    const seller = db.prepare(`
      SELECT
        s.id,
        s.tenant_id,
        s.username,
        s.password_hash,
        t.name AS tenant_name,
        t.active
      FROM seller_accounts s
      JOIN tenants t ON t.id = s.tenant_id
      WHERE s.username = ?
    `).get(username.trim().toLowerCase());

    if (
      !seller ||
      !(await bcrypt.compare(password, seller.password_hash)) ||
      seller.active !== 1
    ) {
      return res.status(401).json({
        error: "Username atau password salah, atau kantin tidak aktif."
      });
    }

    // Simpan sesi mahasiswa sebelum sesi dibuat ulang.
    const studentId = req.session?.studentId;

    req.session.regenerate((error) => {
      if (error) {
        console.error(error);
        return res.status(500).json({
          error: "Gagal membuat sesi login penjual."
        });
      }

      // Pertahankan sesi mahasiswa jika sebelumnya sudah login.
      if (studentId) {
        req.session.studentId = studentId;
      }

      req.session.sellerId = seller.id;
      req.session.sellerTenantId = seller.tenant_id;

      req.session.save((saveError) => {
        if (saveError) {
          console.error(saveError);
          return res.status(500).json({
            error: "Gagal menyimpan sesi penjual."
          });
        }

        res.json({
          message: "Login penjual berhasil.",
          seller: {
            id: seller.id,
            username: seller.username,
            tenantId: seller.tenant_id,
            tenantName: seller.tenant_name
          }
        });
      });
    });
  } catch (error) {
    console.error("Login penjual gagal:", error);
    res.status(500).json({
      error: "Login penjual gagal diproses."
    });
  }
});

function requireSeller(req, res, next) {
  const sellerId = req.session?.sellerId;
  const tenantId = req.session?.sellerTenantId;

  if (!sellerId || !tenantId) {
    return res.status(401).json({
      error: "Silakan login sebagai penjual terlebih dahulu."
    });
  }

  const seller = db.prepare(`
    SELECT id, tenant_id, username
    FROM seller_accounts
    WHERE id = ? AND tenant_id = ?
  `).get(sellerId, tenantId);

  if (!seller) {
    return res.status(401).json({
      error: "Sesi penjual tidak valid. Silakan login kembali."
    });
  }

  req.seller = seller;
  next();
}
// Memeriksa sesi penjual
app.get("/api/seller/me", requireSeller, (req, res) => {
  const tenant = db.prepare(`
    SELECT id, name
    FROM tenants
    WHERE id = ?
  `).get(req.seller.tenant_id);

  res.json({
    seller: {
      id: req.seller.id,
      username: req.seller.username,
      tenantId: req.seller.tenant_id,
      tenantName: tenant.name
    }
  });
});

// Logout penjual
app.post("/api/seller/logout", requireSeller, (req, res) => {
  req.session.destroy((error) => {
    if (error) {
      return res.status(500).json({
        error: "Gagal logout."
      });
    }

    res.clearCookie("kantinhijau.sid", {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production"
    });

    res.json({ message: "Berhasil logout." });
  });
});

// Membuat akun penjual melalui akses admin
app.post("/api/admin/sellers", requireAdmin, async (req, res) => {
  const { tenantId, username, password } = req.body || {};
  const id = Number(tenantId);

  if (
    !Number.isSafeInteger(id) ||
    id < 1 ||
    typeof username !== "string" ||
    !/^[a-zA-Z0-9._-]{3,30}$/.test(username.trim()) ||
    typeof password !== "string" ||
    password.length < 8 ||
    password.length > 72
  ) {
    return res.status(400).json({
      error:
        "Tenant tidak valid. Username harus 3–30 karakter (huruf, angka, titik, _ atau -), password 8–72 karakter."
    });
  }

  const tenant = db.prepare(`
    SELECT id, name
    FROM tenants
    WHERE id = ? AND active = 1
  `).get(id);

  if (!tenant) {
    return res.status(404).json({
      error: "Tenant tidak ditemukan atau tidak aktif."
    });
  }

  try {
    const passwordHash = await bcrypt.hash(password, 12);

    const result = db.prepare(`
      INSERT INTO seller_accounts (
        tenant_id, username, password_hash
      )
      VALUES (?, ?, ?)
    `).run(
      id,
      username.trim().toLowerCase(),
      passwordHash
    );

    res.status(201).json({
      message: "Akun penjual berhasil dibuat.",
      seller: {
        id: Number(result.lastInsertRowid),
        tenantId: tenant.id,
        tenantName: tenant.name,
        username: username.trim().toLowerCase()
      }
    });
  } catch (error) {
    if (String(error.code).startsWith("SQLITE_CONSTRAINT")) {
      return res.status(409).json({
        error: "Tenant atau username sudah memiliki akun."
      });
    }

    console.error("Pembuatan akun penjual gagal:", error);
    res.status(500).json({
      error: "Akun penjual gagal dibuat."
    });
  }
});

// Memulihkan data profil pengguna dari sesi login.
app.get("/api/me", (req, res) => {
  if (!req.session.studentId) {
    return res.status(401).json({
      error: "Silakan login terlebih dahulu."
    });
  }

  const student = db.prepare(`
    SELECT
      id,
      name,
      username,
      user_type,
      nim,
      prodi,
      kelas,
      email,
      avatar_icon,
      avatar_filename
    FROM students
    WHERE id = ?
  `).get(req.session.studentId);

  if (!student) {
    return req.session.destroy(() => {
      res.status(401).json({
        error: "Akun tidak ditemukan. Silakan login kembali."
      });
    });
  }

  res.json({
    student: publicStudent(student)
  });
});

/* MEMPERBARUI DATA PROFIL PENGGUNA */
app.patch("/api/profile", requireStudent, (req, res) => {
  try {
    const {
  name,
  username,
  email,
  nim,
  prodi,
  kelas,
  avatar_icon,
  clear_avatar_photo
} = req.body || {};

    // Validasi tipe data yang diterima
    const fields = {
  name,
  username,
  email,
  nim,
  prodi,
  kelas,
  avatar_icon
};

    for (const [key, value] of Object.entries(fields)) {
      if (value !== undefined && typeof value !== "string") {
        return res.status(400).json({
          error: `Format data ${key} tidak valid.`
        });
      }
    }

    if (clear_avatar_photo !== undefined && typeof clear_avatar_photo !== "boolean") {
      return res.status(400).json({ error: "Perintah pergantian avatar tidak valid." });
    }

    // Ambil data lama agar kolom yang tidak dikirim tetap dipertahankan
    const current = db.prepare(`
  SELECT
    id,
    name,
    username,
    email,
    nim,
    prodi,
    kelas,
    avatar_icon,
    avatar_filename
  FROM students
  WHERE id = ?
`).get(req.session.studentId);

    // Pertahankan nilai lama jika suatu kolom tidak dikirim
    
const updated = {
  name: name === undefined
    ? current.name
    : name.trim(),

  username: username === undefined
    ? current.username
    : username.trim().toLowerCase(),

  email: email === undefined
    ? (current.email || "")
    : email.trim(),

  nim: nim === undefined
    ? (current.nim || "")
    : nim.trim(),

  prodi: prodi === undefined
    ? (current.prodi || "")
    : prodi.trim(),

    kelas: kelas === undefined
    ? (current.kelas || "")
    : kelas.trim(),

  avatar_icon: avatar_icon === undefined
    ? (current.avatar_icon || "user-round")
    : avatar_icon.trim()
};
const allowedAvatarIcons = [
  "user-round", "user", "smile", "graduation-cap", "leaf", "sprout",
  "cat", "dog", "rocket", "star", "bird", "fish", "paw-print",
  "🐱", "🐶", "🐼", "🦊", "🐰", "🦁", "🐯", "🐻", "🐸", "🐨", "🐵", "🐧", "🦉", "🦋", "🐢", "🐬",
  "🌱", "🌿", "🍀", "🌵", "🌻", "🌸", "🌼", "🌳", "🌴", "🍄", "🌷", "🌾",
  "😊", "😎", "🤓", "🥳", "😺", "🤖", "👻", "🧑‍🚀", "🧙", "🥷", "🦸", "🧑‍🎓",
  "⭐", "🔥", "💎", "🎯", "🚀", "🎓", "🎨", "🎧", "⚽", "🏆", "🎮", "💡"
];

const selectedAvatarIcon =
  typeof avatar_icon === "string" && avatar_icon.trim()
    ? avatar_icon.trim()
    : (current.avatar_icon || "user-round");

if (!allowedAvatarIcons.includes(selectedAvatarIcon)) {
  console.log("Avatar yang diterima:", avatar_icon);
  console.log("Avatar yang diproses:", selectedAvatarIcon);

  return res.status(400).json({
    error: "Pilihan ikon avatar tidak valid."
  });
}

updated.avatar_icon = selectedAvatarIcon;



    // Validasi panjang data
    const limits = {
      name: 100,
      username: 50,
      email: 254,
      nim: 30,
      prodi: 100,
      kelas: 50
    };

   

for (const [key, maxLength] of Object.entries(limits)) {
  const value = updated[key];

  // Username boleh NULL jika akun lama belum memiliki username.
  if (key === "username" && value == null) {
    continue;
  }

  if (typeof value !== "string") {
    return res.status(400).json({
      error: `Data ${key} tidak valid.`
    });
  }

  if (value.length > maxLength) {
    return res.status(400).json({
      error: `Kolom ${key} maksimal ${maxLength} karakter.`
    });
  }
}



    // Nama dan username wajib tersedia
    if (
  typeof updated.name !== "string" ||
  !updated.name.trim()
) {
  return res.status(400).json({
    error: "Nama wajib diisi."
  });
}

    // Validasi format username hanya jika username sedang diubah.
if (
  username !== undefined &&
  !/^[a-zA-Z0-9._-]+$/.test(updated.username)
) {
  return res.status(400).json({
    error: "Username hanya boleh berisi huruf, angka, titik, garis bawah, dan tanda hubung."
  });
}

    // Email boleh kosong, tetapi harus valid jika diisi
    if (
      updated.email &&
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(updated.email)
    ) {
      return res.status(400).json({
        error: "Format email tidak valid."
      });
    }
    // Cek duplikasi hanya jika pengguna mengubah username.


if (username !== undefined && updated.username !== "") {
  const usernameOwner = db.prepare(`
    SELECT id
    FROM students
    WHERE username = ? AND id != ?
  `).get(updated.username, req.session.studentId);

  if (usernameOwner) {
    return res.status(409).json({
      error: "Username sudah digunakan akun lain."
    });
  }
}

    // Periksa apakah NIM digunakan akun lain
    if (updated.nim) {
      const nimOwner = db.prepare(`
        SELECT id
        FROM students
        WHERE nim = ? AND id != ?
      `).get(updated.nim, req.session.studentId);

      if (nimOwner) {
        return res.status(409).json({
          error: "NIM sudah digunakan akun lain."
        });
      }
    }

    db.prepare(`
  UPDATE students
  SET
    name = ?,
    username = ?,
    email = ?,
    nim = ?,
    prodi = ?,
    kelas = ?,
    avatar_icon = ?,
    avatar_filename = CASE WHEN ? = 1 THEN NULL ELSE avatar_filename END
  WHERE id = ?
`).run(
  updated.name,
  updated.username,
  updated.email || null,
  updated.nim || null,
  updated.prodi || null,
  updated.kelas || null,
  updated.avatar_icon,
  clear_avatar_photo === true ? 1 : 0,
  req.session.studentId
);

    // Jika pengguna memilih ikon, foto lama dilepas agar ikon yang dipilih tampil.
    if (clear_avatar_photo === true && current.avatar_filename) {
      const oldPhotoPath = path.join(uploadDir, path.basename(current.avatar_filename));
      if (oldPhotoPath.startsWith(uploadDir + path.sep) && fs.existsSync(oldPhotoPath)) {
        try { fs.unlinkSync(oldPhotoPath); } catch (fileError) {
          console.warn("Foto profil lama tidak dapat dihapus:", fileError.message);
        }
      }
    }

    // Ambil ulang data setelah disimpan
    const savedStudent = db.prepare(`
      SELECT
        id,
        name,
        username,
        user_type,
        nim,
        prodi,
        kelas,
        email,
        avatar_icon,
        avatar_filename
      FROM students
      WHERE id = ?
    `).get(req.session.studentId);

    return res.json({
      message: "Profil berhasil diperbarui.",
      student: publicStudent(savedStudent)
    });
  } catch (error) {
    console.error("Gagal memperbarui profil:", error);

    // Menangani konflik UNIQUE dari database
    if (
      error.code === "SQLITE_CONSTRAINT_UNIQUE" ||
      error.code === "SQLITE_CONSTRAINT_PRIMARYKEY"
    ) {
      return res.status(409).json({
        error: "Data yang dimasukkan sudah digunakan akun lain."
      });
    }

    return res.status(500).json({
      error: "Terjadi kesalahan saat menyimpan profil."
    });
  }
});
// LOGOUT DARI SERVER
app.post("/api/logout", (req, res) => {
  delete req.session.studentId;

  req.session.save((error) => {
    if (error) {
      return res.status(500).json({
        error: "Gagal keluar dari akun."
      });
    }

    res.json({
      message: "Berhasil logout dari akun mahasiswa."
    });
  });
});

/* MENGUNGGAH FOTO PROFIL PENGGUNA */
app.post(
  "/api/profile/photo",
  requireStudent,
  (req, res, next) => {
    photoUpload.single("photo")(req, res, (error) => {
      if (!error) return next();

      if (error.code === "LIMIT_FILE_SIZE") {
        return res.status(400).json({
          error: "Ukuran foto maksimal 5 MB."
        });
      }

      return res.status(400).json({
        error: error.message || "Foto gagal diunggah."
      });
    });
  },
  (req, res) => {
    try {
      if (!req.file) {
        return res.status(400).json({
          error: "Pilih foto terlebih dahulu."
        });
      }

      const current = db.prepare(`
        SELECT avatar_filename
        FROM students
        WHERE id = ?
      `).get(req.session.studentId);

      if (!current) {
        fs.unlinkSync(req.file.path);

        return res.status(404).json({
          error: "Data pengguna tidak ditemukan."
        });
      }

      db.prepare(`
        UPDATE students
        SET avatar_filename = ?
        WHERE id = ?
      `).run(req.file.filename, req.session.studentId);

      // Hapus foto lama jika foto baru berhasil disimpan.
      if (current.avatar_filename) {
        const oldPhotoPath = path.join(
          uploadDir,
          path.basename(current.avatar_filename)
        );

        if (
          oldPhotoPath.startsWith(uploadDir + path.sep) &&
          fs.existsSync(oldPhotoPath)
        ) {
          fs.unlinkSync(oldPhotoPath);
        }
      }

      const savedStudent = db.prepare(`
        SELECT *
        FROM students
        WHERE id = ?
      `).get(req.session.studentId);

      return res.json({
        message: "Foto profil berhasil diperbarui.",
        student: publicStudent(savedStudent)
      });
    } catch (error) {
      console.error("Gagal mengunggah foto profil:", error);

      return res.status(500).json({
        error: "Terjadi kesalahan saat menyimpan foto profil."
      });
    }
  }
);


 // Mengambil daftar tenant kantin
app.get("/api/tenants", (req, res) => {
  try {
    const tenants = db.prepare(`
      SELECT id, name, logo_url
      FROM tenants
      WHERE active = 1
        AND id BETWEEN 1 AND 8
        AND name NOT LIKE 'Tenant %'
      ORDER BY id ASC
    `).all();

    res.json(tenants);
  } catch (error) {
    console.error("Gagal mengambil daftar tenant:", error);
    res.status(500).json({
      error: "Gagal mengambil daftar tenant."
    });
  }
});

// daftar menu


/* DAFTAR MENU BERDASARKAN TENANT */
app.get("/api/menu", (req, res) => {
  const tenantId = Number(req.query.tenantId);

  if (!Number.isSafeInteger(tenantId) || tenantId < 1) {
    return res.status(400).json({
      error: "Pilih tenant terlebih dahulu."
    });
  }

  const tenant = db.prepare(`
    SELECT id
    FROM tenants
    WHERE id = ? AND active = 1
  `).get(tenantId);

  if (!tenant) {
    return res.status(404).json({
      error: "Tenant tidak ditemukan atau tidak aktif."
    });
  }

  const menus = db.prepare(`
  SELECT id, name, price, image_url, stock
  FROM menu
  WHERE available = 1
    AND tenant_id = ?
    AND stock > 0
  ORDER BY id
`).all(tenantId);

  res.json(menus);
});

// MEMBUAT PESANAN

/* MEMBUAT PESANAN BERDASARKAN TENANT */
app.post("/api/orders", requireStudent, (req, res) => {
  const { items, equipment, tenantId } = req.body || {};
  const paymentMethod = String(req.body?.paymentMethod || "cash").toLowerCase();
  const notes = String(req.body?.notes || "").trim().slice(0, 1000);
  const studentId = req.session.studentId;
  const selectedTenantId = Number(tenantId);

  if (
    !Number.isSafeInteger(selectedTenantId) ||
    selectedTenantId < 1
  ) {
    return res.status(400).json({
      error: "Tenant wajib dipilih."
    });
  }

  if (!Array.isArray(items) || items.length === 0) {
    return res.status(400).json({
      error: "Keranjang masih kosong."
    });
  }

  if (!["sendiri", "kantin"].includes(equipment)) {
    return res.status(400).json({
      error: "Jenis wadah tidak valid."
    });
  }

  if (!["cash", "qris"].includes(paymentMethod)) {
    return res.status(400).json({ error: "Pilih metode pembayaran cash atau QRIS." });
  }

  const tenant = db.prepare(`
    SELECT id
    FROM tenants
    WHERE id = ? AND active = 1
  `).get(selectedTenantId);

  if (!tenant) {
    return res.status(400).json({
      error: "Tenant tidak ditemukan atau tidak aktif."
    });
  }

  
const findMenu = db.prepare(`
  SELECT id, name, price, stock
  FROM menu
  WHERE id = ?
    AND tenant_id = ?
    AND available = 1
`);


  const quantities = new Map();

  for (const item of items) {
    if (
      !item ||
      !Number.isSafeInteger(item.menuId) ||
      !Number.isSafeInteger(item.quantity) ||
      item.menuId < 1 ||
      item.quantity < 1 ||
      item.quantity > 50
    ) {
      return res.status(400).json({
        error: "Data menu atau jumlah pesanan tidak valid."
      });
    }

    const newQuantity =
      (quantities.get(item.menuId) || 0) + item.quantity;

    if (newQuantity > 50) {
      return res.status(400).json({
        error: "Maksimal 50 porsi untuk setiap menu."
      });
    }

    quantities.set(item.menuId, newQuantity);
  }

  const cart = [];

  for (const [menuId, quantity] of quantities) {
    const menu = findMenu.get(menuId, selectedTenantId);

    if (!menu) {
      return res.status(400).json({
        error:
          "Menu tidak tersedia atau bukan milik tenant yang dipilih."
      });
    }

if (menu.stock < quantity) {
  return res.status(409).json({
    error: `Stok ${menu.name} tidak mencukupi. Sisa stok: ${menu.stock}.`
  });
}
    cart.push({
      menuId: menu.id,
      price: menu.price,
      quantity
    });
  }

  const total = cart.reduce(
    (sum, item) => sum + item.price * item.quantity,
    0
  );

  if (!Number.isSafeInteger(total) || total > 100000000) {
    return res.status(400).json({
      error: "Total pembayaran tidak valid."
    });
  }

  try {
    

const createOrder = db.transaction(() => {
  const result = db.prepare(`
    INSERT INTO orders (
      student_id,
      tenant_id,
      total,
      equipment,
      notes,
      payment_method,
      status,
      points_awarded
    )
    VALUES (?, ?, ?, ?, ?, ?, 'menunggu', 0)
  `).run(
    studentId,
    selectedTenantId,
    total,
    equipment,
    notes,
    paymentMethod
  );

  const orderId = Number(result.lastInsertRowid);

  const insertItem = db.prepare(`
    INSERT INTO order_items (
      order_id,
      menu_id,
      quantity,
      price
    )
    VALUES (?, ?, ?, ?)
  `);

  const reduceStock = db.prepare(`
    UPDATE menu
    SET stock = stock - ?
    WHERE id = ?
      AND tenant_id = ?
      AND available = 1
      AND stock >= ?
  `);

  for (const item of cart) {
    const stockResult = reduceStock.run(
      item.quantity,
      item.menuId,
      selectedTenantId,
      item.quantity
    );

    if (stockResult.changes !== 1) {
      throw new Error(
        "Stok tidak mencukupi. Silakan muat ulang menu."
      );
    }

    insertItem.run(
      orderId,
      item.menuId,
      item.quantity,
      item.price
    );
  }

  return orderId;
});

const orderId = createOrder();

    res.status(201).json({
      message: "Pesanan berhasil dicatat.",
      orderId,
      tenantId: selectedTenantId,
      total,
      equipment,
      status: "menunggu",
      pointsAwarded: 0
    });
  } catch (error) {
    console.error("Gagal membuat pesanan:", error);

    res.status(500).json({
      error: "Pesanan gagal disimpan."
    });
  }
});


// Endpoint leaderboard harus lebih dahulu
app.get("/api/leaderboard", requireStudent, (req, res) => {
  try {
    const leaderboard = db.prepare(`
      SELECT
        s.id,
        s.name,
        s.prodi,
        s.avatar_icon,
        s.avatar_filename,
        COALESCE(SUM(p.points), 0) AS total_points
      FROM students s
      LEFT JOIN point_ledger p
        ON p.student_id = s.id
      GROUP BY s.id, s.name, s.prodi, s.avatar_icon, s.avatar_filename
      ORDER BY total_points DESC, s.name COLLATE NOCASE ASC
    `).all();

    res.json(leaderboard);
  } catch (error) {
    console.error("Gagal memuat leaderboard:", error);
    res.status(500).json({
      error: "Leaderboard gagal dimuat."
    });
  }
});


 // Unggah bukti pembayaran QRIS milik pesanan mahasiswa yang sedang login.
app.post("/api/orders/:id/payment-proof", requireStudent, (req, res) => {
  photoUpload.single("paymentProof")(req, res, (uploadError) => {
    if (uploadError) return res.status(400).json({ error: uploadError.message || "Bukti pembayaran gagal diunggah." });
    if (!req.file) return res.status(400).json({ error: "Pilih gambar bukti pembayaran terlebih dahulu." });
    const orderId = Number(req.params.id);
    const order = db.prepare(`SELECT id, payment_method, payment_proof FROM orders WHERE id = ? AND student_id = ?`).get(orderId, req.session.studentId);
    if (!order) { fs.unlink(req.file.path, () => {}); return res.status(404).json({ error: "Pesanan tidak ditemukan." }); }
    if (order.payment_method !== "qris") { fs.unlink(req.file.path, () => {}); return res.status(400).json({ error: "Bukti pembayaran hanya diperlukan untuk QRIS." }); }
    const proofUrl = `/uploads/${req.file.filename}`;
    db.prepare("UPDATE orders SET payment_proof = ? WHERE id = ?").run(proofUrl, orderId);
    if (order.payment_proof) {
      const oldPath = path.join(uploadDir, path.basename(order.payment_proof));
      if (oldPath.startsWith(uploadDir + path.sep) && fs.existsSync(oldPath)) fs.unlink(oldPath, () => {});
    }
    res.json({ message: "Bukti pembayaran berhasil diunggah.", paymentProof: proofUrl });
  });
});

// RIWAYAT PESANAN MAHASISWA YANG SEDANG LOGIN
app.get("/api/orders", requireStudent, (req, res) => {
  const studentId = req.session.studentId;

  try {
    const orders = db.prepare(`
      SELECT
        o.id,
        o.total,
        o.equipment,
        o.notes,
        o.status,
        o.points_awarded,
        o.created_at,
        r.status AS return_status
      FROM orders o
      LEFT JOIN returns r ON r.order_id = o.id
      WHERE o.student_id = ?
      ORDER BY o.id DESC
    `).all(studentId);

    // Ambil daftar makanan untuk setiap pesanan.
    const getItems = db.prepare(`
      SELECT
        m.name,
        m.image_url,
        oi.quantity,
        oi.price
      FROM order_items oi
      JOIN menu m ON m.id = oi.menu_id
      WHERE oi.order_id = ?
      ORDER BY oi.id
    `);

    const result = orders.map((order) => ({
      ...order,
      items: getItems.all(order.id)
    }));

    res.json(result);
  } catch (error) {
    console.error("Gagal memuat riwayat pesanan:", error);

    res.status(500).json({
      error: "Riwayat pesanan gagal dimuat."
    });
  }
});

// Poin reward
const REWARD_POINTS = 5;

// Foto pengembalian peralatan kantin.
app.post(
  "/api/orders/:id/return",
  requireStudent,
  photoUpload.single("photo"),
  (req, res) => {
    const orderId = Number(req.params.id);

    if (!Number.isSafeInteger(orderId) || orderId < 1) {
      if (req.file) fs.unlinkSync(req.file.path);
      return res.status(400).json({ error: "ID pesanan tidak valid." });
    }

    if (!req.file) {
      return res.status(400).json({ error: "Foto pengembalian wajib diunggah." });
    }

    try {
      const order = db.prepare(
        "SELECT id, equipment, student_id FROM orders WHERE id = ?"
      ).get(orderId);

      if (!order || order.equipment !== "kantin") {
        fs.unlinkSync(req.file.path);
        return res.status(400).json({
          error: "Pesanan tidak ditemukan atau tidak menggunakan peralatan kantin."
        });
      }
      if (order.student_id !== req.session.studentId) {
  fs.unlinkSync(req.file.path);

  return res.status(403).json({
    error: "Kamu tidak memiliki akses ke pesanan ini."
  });
}

      db.prepare(`
        INSERT INTO returns (order_id, photo, status)
        VALUES (?, ?, 'menunggu')
      `).run(orderId, req.file.filename);

      res.status(201).json({
        message: "Foto berhasil dikirim dan menunggu verifikasi penjual."
      });
    } catch (error) {
      if (req.file && fs.existsSync(req.file.path)) {
        fs.unlinkSync(req.file.path);
      }

      if (String(error.code).startsWith("SQLITE_CONSTRAINT")) {
        return res.status(409).json({
          error: "Bukti pengembalian untuk pesanan ini sudah pernah dikirim."
        });
      }

      console.error(error);
      res.status(500).json({ error: "Gagal menyimpan bukti pengembalian." });
    }
  }
);


/* =====================================
   API KHUSUS DASHBOARD PENJUAL
===================================== */

// Menampilkan pesanan milik tenant yang sedang login.
app.get("/api/seller/orders", requireSeller, (req, res) => {
  try {
    const tenantId = req.seller.tenant_id;

    const orders = db.prepare(`
      SELECT
        o.id,
        o.total,
        o.equipment,
        o.notes,
        o.status,
        o.points_awarded,
        o.created_at,
        s.name AS student_name,
        s.nim,
        r.id AS return_id,
        r.photo,
        r.status AS return_status
      FROM orders o
      JOIN students s ON s.id = o.student_id
      LEFT JOIN returns r ON r.order_id = o.id
      WHERE o.tenant_id = ?
      ORDER BY o.id DESC
    `).all(tenantId);

    const getItems = db.prepare(`
      SELECT
        m.name,
        m.image_url,
        oi.quantity,
        oi.price
      FROM order_items oi
      JOIN menu m ON m.id = oi.menu_id
      WHERE oi.order_id = ?
      ORDER BY oi.id
    `);

    res.json(orders.map(order => ({
      ...order,
      items: getItems.all(order.id)
    })));
  } catch (error) {
    console.error("Gagal mengambil pesanan penjual:", error);
    res.status(500).json({
      error: "Daftar pesanan gagal dimuat."
    });
  }
});

// Penjual mulai menyiapkan pesanan.
app.post(
  "/api/seller/orders/:id/preparing",
  requireSeller,
  (req, res) => {
    const orderId = Number(req.params.id);

    if (!Number.isSafeInteger(orderId) || orderId < 1) {
      return res.status(400).json({
        error: "ID pesanan tidak valid."
      });
    }

    const result = db.prepare(`
      UPDATE orders
      SET status = 'menyiapkan'
      WHERE id = ?
        AND tenant_id = ?
        AND equipment = 'kantin'
        AND status = 'menunggu'
    `).run(orderId, req.seller.tenant_id);

    if (!result.changes) {
      return res.status(400).json({
        error: "Pesanan tidak ditemukan atau statusnya sudah berubah."
      });
    }

    res.json({
      message: "Pesanan sedang disiapkan.",
      status: "menyiapkan"
    });
  }
);

// Penjual menandai pesanan siap diambil.
app.post(
  "/api/seller/orders/:id/ready",
  requireSeller,
  (req, res) => {
    const orderId = Number(req.params.id);

    if (!Number.isSafeInteger(orderId) || orderId < 1) {
      return res.status(400).json({
        error: "ID pesanan tidak valid."
      });
    }

    const result = db.prepare(`
      UPDATE orders
      SET status = 'siap'
      WHERE id = ?
        AND tenant_id = ?
        AND equipment = 'kantin'
        AND status = 'menyiapkan'
    `).run(orderId, req.seller.tenant_id);

    if (!result.changes) {
      return res.status(400).json({
        error: "Pesanan belum disiapkan atau statusnya sudah berubah."
      });
    }

    res.json({
      message: "Pesanan siap diambil.",
      status: "siap"
    });
  }
);

// Konfirmasi penyerahan pesanan dengan wadah pribadi.
app.post(
  "/api/seller/orders/:id/deliver",
  requireSeller,
  (req, res) => {
    const orderId = Number(req.params.id);

    if (!Number.isSafeInteger(orderId) || orderId < 1) {
      return res.status(400).json({
        error: "ID pesanan tidak valid."
      });
    }

    try {
      const deliver = db.transaction(() => {
        const order = db.prepare(`
          SELECT id, student_id
          FROM orders
          WHERE id = ?
            AND tenant_id = ?
            AND equipment = 'sendiri'
            AND status = 'menunggu'
        `).get(orderId, req.seller.tenant_id);

        if (!order) {
          throw new Error(
            "Pesanan tidak ditemukan atau sudah diproses."
          );
        }

        db.prepare(`
          INSERT INTO point_ledger
            (student_id, order_id, points, reason)
          VALUES (?, ?, ?, 'wadah_pribadi')
        `).run(order.student_id, order.id, REWARD_POINTS);

        db.prepare(`
          UPDATE orders
          SET status = 'selesai',
              points_awarded = ?
          WHERE id = ?
            AND tenant_id = ?
            AND status = 'menunggu'
        `).run(REWARD_POINTS, orderId, req.seller.tenant_id);
      });

      deliver();

      res.json({
        message: `Pesanan selesai. ${REWARD_POINTS} poin diberikan.`,
        status: "selesai",
        points_awarded: REWARD_POINTS
      });
    } catch (error) {
      res.status(400).json({ error: error.message });
    }
  }
);

// Menampilkan foto pengembalian alat makan milik tenant.
app.get(
  "/api/seller/returns/:id/photo",
  requireSeller,
  (req, res) => {
    const returnId = Number(req.params.id);

    if (!Number.isSafeInteger(returnId) || returnId < 1) {
      return res.status(400).json({
        error: "ID bukti tidak valid."
      });
    }

    const proof = db.prepare(`
      SELECT r.photo
      FROM returns r
      JOIN orders o ON o.id = r.order_id
      WHERE r.id = ?
        AND o.tenant_id = ?
    `).get(returnId, req.seller.tenant_id);

    if (!proof) {
      return res.status(404).json({
        error: "Bukti pengembalian tidak ditemukan."
      });
    }

    const filePath = path.join(
      uploadDir,
      path.basename(proof.photo)
    );

    if (!fs.existsSync(filePath)) {
      return res.status(404).json({
        error: "File foto tidak ditemukan."
      });
    }

    res.sendFile(filePath);
  }
);

// Menyetujui atau menolak bukti pengembalian alat makan.
app.post(
  "/api/seller/returns/:id/review",
  requireSeller,
  (req, res) => {
    const returnId = Number(req.params.id);
    const { decision } = req.body || {};

    if (!Number.isSafeInteger(returnId) || returnId < 1) {
      return res.status(400).json({
        error: "ID bukti tidak valid."
      });
    }

    if (!["approve", "reject"].includes(decision)) {
      return res.status(400).json({
        error: "Pilihan harus approve atau reject."
      });
    }

    try {
      const review = db.transaction(() => {
        const proof = db.prepare(`
          SELECT
            r.id,
            r.order_id,
            r.status AS return_status,
            o.student_id,
            o.equipment,
            o.status AS order_status
          FROM returns r
          JOIN orders o ON o.id = r.order_id
          WHERE r.id = ?
            AND o.tenant_id = ?
        `).get(returnId, req.seller.tenant_id);

        if (!proof) {
          throw new Error("Bukti pengembalian tidak ditemukan.");
        }

        if (proof.return_status !== "menunggu") {
          throw new Error("Bukti sudah pernah diproses.");
        }

        if (
          proof.equipment !== "kantin" ||
          !["menunggu", "siap"].includes(proof.order_status)
        ) {
          throw new Error("Pesanan tidak memenuhi syarat.");
        }

        if (decision === "reject") {
          db.prepare(`
            UPDATE returns
            SET status = 'ditolak',
                reviewed_at = CURRENT_TIMESTAMP
            WHERE id = ?
              AND status = 'menunggu'
          `).run(returnId);

          return {
            message: "Bukti pengembalian ditolak.",
            status: "ditolak"
          };
        }

        db.prepare(`
          INSERT INTO point_ledger
            (student_id, order_id, points, reason)
          VALUES (?, ?, ?, 'pengembalian_kantin')
        `).run(
          proof.student_id,
          proof.order_id,
          REWARD_POINTS
        );

        db.prepare(`
          UPDATE returns
          SET status = 'disetujui',
              reviewed_at = CURRENT_TIMESTAMP
          WHERE id = ?
            AND status = 'menunggu'
        `).run(returnId);

        db.prepare(`
          UPDATE orders
          SET status = 'selesai',
              points_awarded = points_awarded + ?
          WHERE id = ?
            AND tenant_id = ?
        `).run(
          REWARD_POINTS,
          proof.order_id,
          req.seller.tenant_id
        );

        return {
          message: `Bukti disetujui. ${REWARD_POINTS} poin diberikan.`,
          status: "disetujui"
        };
      });

      res.json(review());
    } catch (error) {
      res.status(400).json({ error: error.message });
    }
  }
);

/* =====================================
   MANAJEMEN MENU KHUSUS PENJUAL
===================================== */

// Mengambil menu milik tenant yang login.
app.get("/api/seller/menu", requireSeller, (req, res) => {
  const menus = db.prepare(`
    SELECT id, name, price, image_url, stock, available
    FROM menu
    WHERE tenant_id = ?
    ORDER BY id DESC
  `).all(req.seller.tenant_id);

  res.json(menus);
});

// Menambahkan menu baru.
app.post("/api/seller/menu", requireSeller, (req, res) => {
  const { name, price, stock } = req.body || {};
  const cleanName = typeof name === "string" ? name.trim() : "";
  const menuPrice = Number(price);
  const menuStock = Number(stock);

  if (
    !cleanName ||
    cleanName.length > 100 ||
    !Number.isSafeInteger(menuPrice) ||
    menuPrice < 0 ||
    !Number.isSafeInteger(menuStock) ||
    menuStock < 0
  ) {
    return res.status(400).json({
      error: "Nama, harga, atau stok tidak valid."
    });
  }

  try {
    const result = db.prepare(`
      INSERT INTO menu
        (name, price, stock, available, tenant_id)
      VALUES (?, ?, ?, 1, ?)
    `).run(
      cleanName,
      menuPrice,
      menuStock,
      req.seller.tenant_id
    );

    res.status(201).json({
      message: "Menu berhasil ditambahkan.",
      id: Number(result.lastInsertRowid)
    });
  } catch (error) {
    console.error("Gagal menambahkan menu:", error);
    res.status(500).json({
      error: "Menu gagal ditambahkan."
    });
  }
});

// Mengubah nama, harga, stok, atau status menu.
app.patch("/api/seller/menu/:id", requireSeller, (req, res) => {
  const menuId = Number(req.params.id);

  if (!Number.isSafeInteger(menuId) || menuId < 1) {
    return res.status(400).json({
      error: "ID menu tidak valid."
    });
  }

  const menu = db.prepare(`
    SELECT id, name, price, stock, available
    FROM menu
    WHERE id = ? AND tenant_id = ?
  `).get(menuId, req.seller.tenant_id);

  if (!menu) {
    return res.status(404).json({
      error: "Menu tidak ditemukan."
    });
  }

  const body = req.body || {};
  const name = body.name === undefined
    ? menu.name
    : typeof body.name === "string"
      ? body.name.trim()
      : "";

  const price = body.price === undefined
    ? menu.price
    : Number(body.price);

  const stock = body.stock === undefined
    ? menu.stock
    : Number(body.stock);

  let available = menu.available;

  if (body.available !== undefined) {
    if (![0, 1, false, true].includes(body.available)) {
      return res.status(400).json({
        error: "Status menu tidak valid."
      });
    }

    available = body.available === true || body.available === 1 ? 1 : 0;
  }

  if (
    !name ||
    name.length > 100 ||
    !Number.isSafeInteger(price) ||
    price < 0 ||
    !Number.isSafeInteger(stock) ||
    stock < 0
  ) {
    return res.status(400).json({
      error: "Nama, harga, atau stok tidak valid."
    });
  }

  db.prepare(`
    UPDATE menu
    SET name = ?, price = ?, stock = ?, available = ?
    WHERE id = ? AND tenant_id = ?
  `).run(
    name,
    price,
    stock,
    available,
    menuId,
    req.seller.tenant_id
  );

  res.json({ message: "Menu berhasil diperbarui." });
});

// Menonaktifkan menu tanpa menghapus riwayat pesanan.
app.delete("/api/seller/menu/:id", requireSeller, (req, res) => {
  const menuId = Number(req.params.id);

  if (!Number.isSafeInteger(menuId) || menuId < 1) {
    return res.status(400).json({
      error: "ID menu tidak valid."
    });
  }

  const result = db.prepare(`
    UPDATE menu
    SET available = 0
    WHERE id = ? AND tenant_id = ? AND available = 1
  `).run(menuId, req.seller.tenant_id);

  if (!result.changes) {
    return res.status(404).json({
      error: "Menu tidak ditemukan atau sudah dinonaktifkan."
    });
  }

  res.json({
    message: "Menu berhasil dinonaktifkan."
  });
});

// Daftar pesanan untuk dashboard penjual.
app.get("/api/admin/orders", requireAdmin, (req, res) => {
  
const orders = db.prepare(`
  SELECT
    o.id,
    o.total,
    o.equipment,
    o.status,
    o.points_awarded,
    o.created_at,
    o.tenant_id,
    t.name AS tenant_name,
    s.name AS student_name,
    s.nim,
    r.id AS return_id,
    r.photo,
    r.status AS return_status
  FROM orders o
  JOIN students s ON s.id = o.student_id
  LEFT JOIN tenants t ON t.id = o.tenant_id
  LEFT JOIN returns r ON r.order_id = o.id
  ORDER BY o.id DESC
`).all();
res.json(orders);
});

// Penjual mengonfirmasi pesanan dengan wadah pribadi telah diserahkan.

// Acc wadah pribadi dan berikan poin satu kali.
app.post(
  "/api/admin/orders/:id/deliver",
  requireAdmin,
  (req, res) => {
    const orderId = Number(req.params.id);

    if (!Number.isSafeInteger(orderId) || orderId < 1) {
      return res.status(400).json({
        error: "ID pesanan tidak valid."
      });
    }

    try {
      const approvePersonalOrder = db.transaction(() => {
        const order = db.prepare(`
          SELECT id, student_id, equipment, status
          FROM orders
          WHERE id = ?
        `).get(orderId);

        if (!order) {
          throw new Error("Pesanan tidak ditemukan.");
        }

        if (
          order.equipment !== "sendiri" ||
          order.status !== "menunggu"
        ) {
          throw new Error(
            "Pesanan bukan wadah pribadi yang masih menunggu."
          );
        }

        // Cegah pemberian poin berulang untuk pesanan yang sama.
        const existingPoint = db.prepare(`
          SELECT id
          FROM point_ledger
          WHERE order_id = ?
            AND reason = 'wadah_pribadi'
        `).get(orderId);

        if (existingPoint) {
          throw new Error("Poin untuk pesanan ini sudah diberikan.");
        }

        db.prepare(`
          INSERT INTO point_ledger
            (student_id, order_id, points, reason)
          VALUES (?, ?, ?, 'wadah_pribadi')
        `).run(
          order.student_id,
          order.id,
          REWARD_POINTS
        );

        db.prepare(`
          UPDATE orders
          SET status = 'selesai',
              points_awarded = ?
          WHERE id = ?
            AND status = 'menunggu'
        `).run(REWARD_POINTS, orderId);

        return true;
      });

      approvePersonalOrder();

      res.json({
        message: `Wadah pribadi disetujui. ${REWARD_POINTS} poin diberikan.`,
        status: "selesai",
        points_awarded: REWARD_POINTS
      });
    } catch (error) {
      res.status(400).json({
        error: error.message
      });
    }
  }
);
// Penjual mulai menyiapkan pesanan.
app.post(
  "/api/admin/orders/:id/preparing",
  requireAdmin,
  (req, res) => {
    const orderId = Number(req.params.id);

    if (!Number.isSafeInteger(orderId) || orderId < 1) {
      return res.status(400).json({
        error: "ID pesanan tidak valid."
      });
    }

    const result = db.prepare(`
      UPDATE orders
      SET status = 'menyiapkan'
      WHERE id = ?
        AND equipment = 'kantin'
        AND status = 'menunggu'
    `).run(orderId);

    if (result.changes === 0) {
      return res.status(400).json({
        error: "Pesanan tidak ditemukan atau sudah diproses."
      });
    }

    res.json({
      message: `Pesanan #${orderId} sedang disiapkan.`,
      status: "menyiapkan"
    });
  }
);
// Penjual menandai pesanan siap diambil.
app.post(
  "/api/admin/orders/:id/ready",
  requireAdmin,
  (req, res) => {
    const orderId = Number(req.params.id);

    if (!Number.isSafeInteger(orderId) || orderId < 1) {
      return res.status(400).json({
        error: "ID pesanan tidak valid."
      });
    }

    const result = db.prepare(`
      UPDATE orders
      SET status = 'siap'
      WHERE id = ?
        AND equipment = 'kantin'
        AND status = 'menyiapkan'
    `).run(orderId);

    if (result.changes === 0) {
      return res.status(400).json({
        error: "Pesanan belum disiapkan atau sudah diproses."
      });
    }

    res.json({
      message: `Pesanan #${orderId} siap diambil.`,
      status: "siap"
    });
  }
);
// Penjual menyetujui atau menolak foto pengembalian.
app.post(
  "/api/admin/returns/:id/review",
  requireAdmin,
  (req, res) => {
    const returnId = Number(req.params.id);
    const { decision } = req.body || {};

    if (!["approve", "reject"].includes(decision)) {
      return res.status(400).json({
        error: "Pilih approve atau reject."
      });
    }

    try {
      const review = db.transaction(() => {
        const proof = db.prepare(`
          SELECT
            r.id,
            r.order_id,
            r.status AS return_status,
            o.student_id,
            o.equipment,
            o.status AS order_status
          FROM returns r
          JOIN orders o ON o.id = r.order_id
          WHERE r.id = ?
        `).get(returnId);

        if (!proof) throw new Error("Bukti pengembalian tidak ditemukan.");

        if (proof.return_status !== "menunggu") {
          throw new Error("Bukti ini sudah pernah diproses.");
        }

        
if (
  proof.equipment !== "kantin" ||
  !["menunggu", "siap"].includes(proof.order_status)
) {
  throw new Error(
    "Poin hanya dapat diberikan untuk pengembalian peralatan kantin yang memenuhi syarat."
  );
}

        db.prepare(`
          INSERT INTO point_ledger
            (student_id, order_id, points, reason)
          VALUES (?, ?, ?, 'pengembalian_kantin')
        `).run(proof.student_id, proof.order_id, REWARD_POINTS);

        db.prepare(`
          UPDATE returns
          SET status = 'disetujui', reviewed_at = CURRENT_TIMESTAMP
          WHERE id = ?
        `).run(returnId);

        db.prepare(`
          UPDATE orders
          SET status = 'selesai', points_awarded = ?
          WHERE id = ?
        `).run(REWARD_POINTS, proof.order_id);

        return "Pengembalian disetujui. 5 poin telah diberikan.";
      });

      res.json({ message: review() });
    } catch (error) {
      res.status(400).json({ error: error.message });
    }
  }
);


// Rekap poin berdasarkan mahasiswa.
app.get("/api/admin/points", requireAdmin, (req, res) => {
  const rows = db.prepare(`
    SELECT
      s.nim,
      s.name,
      s.prodi,
      s.kelas,
      COALESCE(SUM(p.points), 0) AS total_points
    FROM students s
    LEFT JOIN point_ledger p ON p.student_id = s.id
    GROUP BY s.id
    ORDER BY total_points DESC, s.name
  `).all();

  res.json(rows);
});

app.get(
  "/api/admin/returns/:id/photo",
  requireAdmin,
  (req, res) => {
    const returnId = Number(req.params.id);

    if (!Number.isSafeInteger(returnId) || returnId < 1) {
      return res.status(400).json({ error: "ID bukti tidak valid." });
    }

    const proof = db.prepare(
      "SELECT photo FROM returns WHERE id = ?"
    ).get(returnId);

    if (!proof) {
      return res.status(404).json({ error: "Foto tidak ditemukan." });
    }

    const filePath = path.join(uploadDir, path.basename(proof.photo));

    if (!fs.existsSync(filePath)) {
      return res.status(404).json({ error: "Berkas foto tidak ditemukan." });
    }

    res.sendFile(filePath);
  }
);
// EKSPOR LAPORAN PESANAN KE CSV
app.get("/api/admin/export/orders.csv", requireAdmin, (req, res) => {
  const rows = db.prepare(`
    SELECT
      o.id AS id_pesanan,
      s.name AS nama_mahasiswa,
      s.nim AS nim,
      s.prodi AS program_studi,
      s.kelas AS kelas,
      o.total AS total_pembayaran,
      o.equipment AS jenis_wadah,
      o.status AS status_pesanan,
      o.points_awarded AS poin_diperoleh,
      o.created_at AS tanggal_pesanan
    FROM orders o
    JOIN students s ON s.id = o.student_id
    ORDER BY o.id DESC
  `).all();

  const headers = [
    "ID Pesanan",
    "Nama Mahasiswa",
    "NIM",
    "Program Studi",
    "Kelas",
    "Total Pembayaran",
    "Jenis Wadah",
    "Status Pesanan",
    "Poin Diperoleh",
    "Tanggal Pesanan"
  ];

  const fields = [
    "id_pesanan",
    "nama_mahasiswa",
    "nim",
    "program_studi",
    "kelas",
    "total_pembayaran",
    "jenis_wadah",
    "status_pesanan",
    "poin_diperoleh",
    "tanggal_pesanan"
  ];

  const escapeCSV = (value) => {
    let text = String(value ?? "");

    // Mencegah nilai teks tertentu dieksekusi sebagai formula Excel.
    if (/^[\s]*[=+\-@]/.test(text)) {
      text = "'" + text;
    }

    return `"${text.replace(/"/g, '""')}"`;
  };

  const csv = [
    headers.map(escapeCSV).join(","),
    ...rows.map(row =>
      fields.map(field => escapeCSV(row[field])).join(",")
    )
  ].join("\r\n");

  res.setHeader(
    "Content-Type",
    "text/csv; charset=utf-8"
  );
  res.setHeader(
    "Content-Disposition",
    'attachment; filename="laporan-pesanan-kantinhijau.csv"'
  );

  res.send("\uFEFF" + csv);
});


/* KOMPATIBILITAS DENGAN TOMBOL LAMA */
app.post(
  "/api/admin/orders/:id/accept",
  requireAdmin,
  (req, res) => {
    const orderId = Number(req.params.id);

    const result = db.prepare(`
      UPDATE orders
      SET status = 'siap',
          points_awarded = 0
      WHERE id = ?
        AND status = 'menunggu'
    `).run(orderId);

    if (result.changes === 0) {
      return res.status(400).json({
        error:
          "Pesanan tidak ditemukan atau sudah diproses."
      });
    }

    res.json({
      message: "Pesanan siap diambil. Tidak ada poin yang diberikan.",
      status: "siap",
      points_awarded: 0
    });
  }
);
// Semua endpoint API lainnya juga harus berada di atas sini.

app.use("/api", (req, res) => {
  res.status(404).json({
    error: "Endpoint API tidak ditemukan."
  });
});

// Express app diekspor untuk Vercel Function. Listener hanya untuk lokal.
if (!process.env.VERCEL) {
  app.listen(PORT, "0.0.0.0", () => {
    console.log(`KantinHijau berjalan di port ${PORT}`);
  });
}

module.exports = app;