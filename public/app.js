/* =========================================================
   KANTIN SERU — AUTENTIKASI DAN PROFIL PENGGUNA
   Cocok dengan index.html dan server.js yang diperiksa.
   ========================================================= */

"use strict";

let student = null;

const $ = (id) => document.getElementById(id);

const authElements = {
  loginSection: $("loginSection"),
  shopSection: $("shopSection"),
  loginForm: $("loginForm"),
  registerForm: $("registerForm"),
  loginTab: $("authLoginTab"),
  registerTab: $("authRegisterTab"),
  authTitle: $("authTitle"),
  authDescription: $("authDescription"),
  loginMessage: $("loginMessage"),
  authSwitch: $("authSwitch"),
  registerSwitch: $("registerSwitch"),
  showRegisterButton: $("showRegisterButton"),
  showLoginButton: $("showLoginButton")
};

function showMessage(message, type = "error") {
  const element = authElements.loginMessage;
  if (!element) return;

  element.textContent = message;
  element.dataset.type = type;
  element.style.color = type === "success" ? "#16803c" : "#c0392b";
}

function clearMessage() {
  showMessage("");
}

function setAuthMode(mode) {
  const isRegister = mode === "register";

  if (authElements.loginForm) authElements.loginForm.hidden = isRegister;
  if (authElements.registerForm) authElements.registerForm.hidden = !isRegister;

  if (authElements.loginTab) {
    authElements.loginTab.classList.toggle("active", !isRegister);
    authElements.loginTab.setAttribute("aria-selected", String(!isRegister));
  }

  if (authElements.registerTab) {
    authElements.registerTab.classList.toggle("active", isRegister);
    authElements.registerTab.setAttribute("aria-selected", String(isRegister));
  }

  if (authElements.authTitle) {
    authElements.authTitle.textContent = isRegister
      ? "Daftar Akun"
      : "Login Mahasiswa";
  }

  if (authElements.authDescription) {
    authElements.authDescription.textContent = isRegister
      ? "Buat akun untuk mulai menggunakan Kantin Seru."
      : "Masuk menggunakan NIM atau username dan password akunmu.";
  }

  if (authElements.authSwitch) authElements.authSwitch.hidden = isRegister;
  if (authElements.registerSwitch) authElements.registerSwitch.hidden = !isRegister;

  clearMessage();
}

async function requestJSON(url, options = {}) {
  const response = await fetch(url, {
    credentials: "same-origin",
    ...options,
    headers: {
      ...(options.body ? { "Content-Type": "application/json" } : {}),
      ...(options.headers || {})
    }
  });

  const raw = await response.text();
  let data = {};

  try {
    data = raw ? JSON.parse(raw) : {};
  } catch {
    throw new Error(
      `Server mengirim respons yang bukan JSON (HTTP ${response.status}). Periksa endpoint API di server.`
    );
  }

  if (!response.ok) {
    throw new Error(data.error || data.message || `Permintaan gagal (HTTP ${response.status}).`);
  }

  return data;
}

function showAuthenticatedApp(user) {
  student = user || null;

  if (authElements.loginSection) authElements.loginSection.hidden = true;
  if (authElements.shopSection) authElements.shopSection.hidden = false;

  const name = $("studentName");
  const info = $("studentInfo");

  if (name) name.textContent = student?.name || "Pengguna";
  if (info) {
    info.textContent = student?.user_type || student?.prodi || "Pengguna Kantin";
  }

  showStudentProfile();
  refreshLucideIcons();
}

function showLoginScreen() {
  student = null;
  if (authElements.shopSection) authElements.shopSection.hidden = true;
  if (authElements.loginSection) authElements.loginSection.hidden = false;
  setAuthMode("login");
}

function refreshLucideIcons() {
  if (window.lucide && typeof window.lucide.createIcons === "function") {
    window.lucide.createIcons();
  }
}

/* -------------------------
   LOGIN
------------------------- */

async function handleLogin(event) {
  event.preventDefault();
  clearMessage();

  const account = $("loginNim")?.value.trim();
  const password = $("loginPassword")?.value || "";

  if (!account || !password) {
    showMessage("Masukkan NIM/username dan password.");
    return;
  }

  const submitButton = authElements.loginForm?.querySelector('[type="submit"]');
  if (submitButton) {
    submitButton.disabled = true;
    submitButton.textContent = "Memproses...";
  }

  try {
    let result;

    // Coba endpoint NIM terlebih dahulu. Jika akun tidak ditemukan,
    // coba endpoint username yang tersedia di server.js.
    try {
      result = await requestJSON("/api/login", {
        method: "POST",
        body: JSON.stringify({ nim: account, password })
      });
    } catch (error) {
      if (!/NIM atau password salah/i.test(error.message)) throw error;

      result = await requestJSON("/api/login-username", {
        method: "POST",
        body: JSON.stringify({ username: account, password })
      });
    }

    if (!result.student) {
      // Endpoint login pada server menyimpan sesi dan mengembalikan
      // data pengguna. Jika respons tidak memuat data, ambil dari /api/me.
      const me = await requestJSON("/api/me");
      result.student = me.student;
    }

    showAuthenticatedApp(result.student);
  } catch (error) {
    showMessage(error.message || "Login gagal. Silakan coba kembali.");
  } finally {
    if (submitButton) {
      submitButton.disabled = false;
      submitButton.textContent = "Masuk";
    }
  }
}

/* -------------------------
   REGISTRASI
------------------------- */

function updateRegisterFields() {
  const type = $("registerUserType")?.value || "";
  const isStudent = type === "mahasiswa";

  const nimField = $("studentNimField");
  const usernameField = $("otherUsernameField");
  const nimInput = $("registerNim");
  const usernameInput = $("registerUsername");

  if (nimField) nimField.hidden = !isStudent;
  if (usernameField) usernameField.hidden = isStudent;

  if (nimInput) {
    nimInput.required = isStudent;
    nimInput.disabled = !isStudent;
  }

  if (usernameInput) {
    usernameInput.required = !isStudent;
    usernameInput.disabled = isStudent;
  }
}

async function handleRegister(event) {
  event.preventDefault();
  clearMessage();

  const nama = $("nama")?.value.trim() || "";
  const userType = $("registerUserType")?.value || "";
  const nim = $("registerNim")?.value.trim() || "";
  const username = $("registerUsername")?.value.trim() || "";
  const account = userType === "mahasiswa" ? nim : username;
  const password = $("registerPassword")?.value || "";
  const confirmPassword = $("confirmPassword")?.value || "";

  if (!nama || !userType || !account || !password || !confirmPassword) {
    showMessage("Lengkapi semua kolom pendaftaran.");
    return;
  }

  if (password.length < 8 || password.length > 72) {
    showMessage("Password harus terdiri dari 8–72 karakter.");
    return;
  }

  if (password !== confirmPassword) {
    showMessage("Konfirmasi password tidak cocok.");
    return;
  }

  if (!/^[a-zA-Z0-9_.]{3,30}$/.test(account)) {
    showMessage("NIM/username harus 3–30 karakter dan hanya berisi huruf, angka, titik, atau garis bawah.");
    return;
  }

  const submitButton = authElements.registerForm?.querySelector('[type="submit"]');
  if (submitButton) {
    submitButton.disabled = true;
    submitButton.textContent = "Mendaftarkan...";
  }

  try {
    // server.js menyediakan /api/register-username untuk formulir
    // dengan nama, username, jenis pengguna, dan password.
    const result = await requestJSON("/api/register-username", {
      method: "POST",
      body: JSON.stringify({
        nama,
        username: account,
        userType,
        password,
        confirmPassword
      })
    });

    if (!result.student) {
      const me = await requestJSON("/api/me");
      result.student = me.student;
    }

    showAuthenticatedApp(result.student);
  } catch (error) {
    showMessage(error.message || "Pendaftaran gagal. Silakan coba kembali.");
  } finally {
    if (submitButton) {
      submitButton.disabled = false;
      submitButton.textContent = "Daftar sekarang";
    }
  }
}

/* -------------------------
   AVATAR DAN PROFIL
------------------------- */

const AVATAR_ICON_NAMES = [
  "user-round", "user", "smile", "graduation-cap", "leaf", "sprout",
  "cat", "dog", "rocket", "star", "bird", "fish", "paw-print"
];

function renderAvatarInto(container, profile = {}) {
  if (!container) return;

  container.replaceChildren();

  if (profile.avatar_filename) {
    const filename = String(profile.avatar_filename).trim();

    if (filename) {
      const image = document.createElement("img");
      image.src = `/uploads/${encodeURIComponent(filename)}`;
      image.alt = "Foto profil";
      image.className = "avatar-photo";
      image.loading = "eager";

      image.addEventListener("error", () => {
        renderAvatarFallback(container, profile.avatar_icon || "user-round");
      }, { once: true });

      container.appendChild(image);
      return;
    }
  }

  renderAvatarFallback(container, profile.avatar_icon);
}

function renderAvatarFallback(container, avatarValue) {
  if (!container) return;

  container.replaceChildren();

  const value = avatarValue || "user-round";

  if (!AVATAR_ICON_NAMES.includes(value)) {
    const emoji = document.createElement("span");
    emoji.className = "avatar-emoji";
    emoji.textContent = value;
    emoji.setAttribute("aria-label", "Ikon avatar");
    container.appendChild(emoji);
    return;
  }

  const icon = document.createElement("i");
  icon.setAttribute("data-lucide", value);
  container.appendChild(icon);
  refreshLucideIcons();
}

function renderProfileAvatar(profile = student) {
  const currentProfile = profile || {};
  renderAvatarInto($("profileAvatar"), currentProfile);
  renderAvatarInto($("headerStudentAvatar"), currentProfile);
}

function showStudentProfile() {
  if (!student) return;

  renderProfileAvatar(student);

  const setText = (id, value) => {
    const element = $(id);
    if (element) element.textContent = value || "-";
  };

  setText("profileName", student.name);
  setText("profileDetailName", student.name);
  setText("profileNim", student.nim ? `NIM ${student.nim}` : "NIM belum diisi");
  setText("profileDetailNim", student.nim);
  setText("profileStudy", student.prodi);
  setText("profileClass", student.kelas);
  setText("profileEmail", student.email || "Belum diisi");
  setText("profileDetailEmail", student.email || "Belum diisi");
}

/* -------------------------
   LOGOUT DAN PEMULIHAN SESI
------------------------- */

async function handleLogout() {
  try {
    await requestJSON("/api/logout", { method: "POST" });
  } catch (error) {
    console.error("Logout:", error);
  }

  showLoginScreen();
}

async function restoreSession() {
  try {
    const result = await requestJSON("/api/me");
    if (result.student) {
      showAuthenticatedApp(result.student);
      return;
    }
  } catch {
    // Belum ada sesi aktif; tampilkan halaman login.
  }

  showLoginScreen();
}

/* -------------------------
   EVENT LISTENERS
------------------------- */

document.addEventListener("DOMContentLoaded", () => {
  authElements.loginTab?.addEventListener("click", () => setAuthMode("login"));
  authElements.registerTab?.addEventListener("click", () => setAuthMode("register"));
  authElements.showRegisterButton?.addEventListener("click", () => setAuthMode("register"));
  authElements.showLoginButton?.addEventListener("click", () => setAuthMode("login"));

  authElements.loginForm?.addEventListener("submit", handleLogin);
  authElements.registerForm?.addEventListener("submit", handleRegister);

  $("registerUserType")?.addEventListener("change", updateRegisterFields);
  updateRegisterFields();

  document.querySelectorAll("[data-password-target]").forEach((button) => {
    button.addEventListener("click", () => {
      const input = $(button.dataset.passwordTarget);
      if (!input) return;

      const show = input.type === "password";
      input.type = show ? "text" : "password";
      button.setAttribute("aria-label", show ? "Sembunyikan password" : "Tampilkan password");
    });
  });

  $("forgotPasswordButton")?.addEventListener("click", () => {
    showMessage("Fitur lupa password belum tersedia. Silakan hubungi pengelola untuk bantuan.");
  });

  $("studentLogoutButton")?.addEventListener("click", handleLogout);

  refreshLucideIcons();
  restoreSession();
});
