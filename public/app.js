
const $ = (id) => document.getElementById(id);

let student = null;
let menus = [];
let cart = {};
let cartSelections = {};

// Fitur pilihan tenant dan notifikasi pesanan.
let selectedTenantId = null;
let tenantList = [];
let previousOrderStatuses = new Map();
let buyerAudioContext = null;

document.addEventListener("click", async () => {
  try {
    const AudioContextClass =
      window.AudioContext || window.webkitAudioContext;

    if (!AudioContextClass) return;

    if (!buyerAudioContext) {
      buyerAudioContext = new AudioContextClass();
    }

    if (buyerAudioContext.state === "suspended") {
      await buyerAudioContext.resume();
    }

    console.log("Audio pembeli aktif:", buyerAudioContext.state);
  } catch (error) {
    console.warn("Gagal mengaktifkan audio:", error);
  }
});

let orderPollingStarted = false;

const rupiah = (value) =>
  new Intl.NumberFormat("id-ID", {
    style: "currency",
    currency: "IDR",
    maximumFractionDigits: 0
  }).format(value);

async function api(url, options = {}) {
  const response = await fetch(url, {
    credentials: "same-origin",
    ...options,
    headers: {
      ...(options.body instanceof FormData
        ? {}
        : options.body
          ? { "Content-Type": "application/json" }
          : {}),
      ...options.headers
    }
  });

  const data = await response.json();

  if (!response.ok) {
    throw new Error(data.error || "Permintaan gagal.");
  }

  return data;
}

function showMessage(id, message) {
  $(id).textContent = message;
}


function updateAuthTabs(mode) {
  const loginTab = $("authLoginTab");
  const registerTab = $("authRegisterTab");

  if (loginTab) {
    loginTab.classList.toggle("active", mode === "login");
  }

  if (registerTab) {
    registerTab.classList.toggle("active", mode === "register");
  }
}

function showLoginMode() {
  $("authTitle").textContent = "Login Mahasiswa";
  $("authDescription").textContent =
    "Masuk menggunakan NIM dan password akunmu.";

  $("loginForm").hidden = false;
  $("registerForm").hidden = true;
  $("authSwitch").hidden = false;
  $("registerSwitch").hidden = true;

  updateAuthTabs("login");
  showMessage("loginMessage", "");
}

function showRegisterMode() {
  $("authTitle").textContent = "Daftar Akun Mahasiswa";
  $("authDescription").textContent =
    "Buat akun agar data dan riwayat pesananmu tersimpan.";

  $("loginForm").hidden = true;
  $("registerForm").hidden = false;
  $("authSwitch").hidden = true;
  $("registerSwitch").hidden = false;

  updateAuthTabs("register");
  showMessage("loginMessage", "");
}
function setLoginPageVisible(visible) {
  const loginNavbar = document.querySelector(".login-navbar");
  const loginContainer = document.querySelector(".login-container");

  if (loginNavbar) {
    loginNavbar.hidden = !visible;
  }

  if (loginContainer) {
    loginContainer.hidden = !visible;
  }

  $("shopSection").hidden = visible;
}


function showShop(profile) {
  student = profile;
  cart = {};
  selectedTenantId = null;
  previousOrderStatuses = new Map();

  setLoginPageVisible(false);
  $("shopSection").hidden = false;

  $("studentName").textContent = profile.name;
  renderProfileAvatar(profile);
  $("studentInfo").textContent = profile.nim
    ? `NIM ${profile.nim} · ${profile.prodi || ""} · ${profile.kelas || ""}`
    : `${profile.username || "Pengguna"} · ${profile.user_type || "umum"}`;

  renderCart();
  loadTenants();
  loadHistory();
  startBuyerOrderPolling();
}

// Berpindah antara login dan pendaftaran.
$("showRegisterButton").addEventListener("click", showRegisterMode);
$("showLoginButton").addEventListener("click", showLoginMode);

$("authLoginTab").addEventListener("click", showLoginMode);
$("authRegisterTab").addEventListener("click", showRegisterMode);

// Logout mahasiswa agar perangkat dapat digunakan untuk berganti akun.
const studentLogoutButton = $("studentLogoutButton");
if (studentLogoutButton) {
  studentLogoutButton.addEventListener("click", async () => {
    if (!confirm("Keluar dari akun ini?")) return;
    studentLogoutButton.disabled = true;
    try {
      await api("/api/logout", { method: "POST" });
      window.location.replace("/");
    } catch (error) {
      alert(error.message || "Gagal keluar dari akun.");
      studentLogoutButton.disabled = false;
    }
  });
}

// Tampilkan atau sembunyikan password.
document.querySelectorAll(".password-toggle").forEach((button) => {
  button.addEventListener("click", () => {
    const input = $(button.dataset.passwordTarget);
    if (!input) return;

    const showPassword = input.type === "password";
    input.type = showPassword ? "text" : "password";

    button.setAttribute(
      "aria-label",
      showPassword ? "Sembunyikan password" : "Tampilkan password"
    );
  });
});

// LOGIN MAHASISWA LAMA ATAU PENGGUNA DENGAN USERNAME
$("loginForm").addEventListener("submit", async (event) => {
  event.preventDefault();

  const button = $("loginForm").querySelector('button[type="submit"]');
  button.disabled = true;
  showMessage("loginMessage", "Memproses login...");

  const identifier = $("loginNim").value.trim();

  try {
    let data;

    // Jika ada username yang cocok, gunakan login username.
    // Jika tidak, coba login NIM mahasiswa lama.
    try {
      data = await api("/api/login-username", {
        method: "POST",
        body: JSON.stringify({
          username: identifier,
          password: $("loginPassword").value
        })
      });
    } catch (usernameError) {
      if (usernameError.message === "Username atau password salah.") {
        data = await api("/api/login", {
          method: "POST",
          body: JSON.stringify({
            nim: identifier,
            password: $("loginPassword").value
          })
        });
      } else {
        throw usernameError;
      }
    }

    $("loginForm").reset();
    showShop(data.student);
  } catch (error) {
    showMessage("loginMessage", error.message);
  } finally {
    button.disabled = false;
  }
});


 // Pendaftaran dibedakan berdasarkan jenis pengguna.
function updateRegistrationFields() {
  const isStudent = $("registerUserType").value === "mahasiswa";
  $("studentNimField").hidden = !isStudent;
  $("otherUsernameField").hidden = isStudent;
  $("confirmPasswordField").hidden = isStudent;

  $("registerNim").required = isStudent;
  $("registerUsername").required = !isStudent;
  $("confirmPassword").required = !isStudent;
}

$("registerUserType").addEventListener("change", updateRegistrationFields);
updateRegistrationFields();

$("registerForm").addEventListener("submit", async (event) => {
  event.preventDefault();

  const button = $("registerForm").querySelector('button[type="submit"]');
  button.disabled = true;
  showMessage("loginMessage", "Mendaftarkan akun...");

  try {
    const isStudent = $("registerUserType").value === "mahasiswa";
    const payload = isStudent
      ? {
          nama: $("nama").value.trim(),
          nim: $("registerNim").value.trim(),
          password: $("registerPassword").value
        }
      : {
          nama: $("nama").value.trim(),
          username: $("registerUsername").value.trim(),
          userType: $("registerUserType").value,
          password: $("registerPassword").value,
          confirmPassword: $("confirmPassword").value
        };

    const data = await api(
      isStudent ? "/api/register" : "/api/register-username",
      {
        method: "POST",
        body: JSON.stringify(payload)
      }
    );

    $("registerForm").reset();
    updateRegistrationFields();
    showShop(data.student);
  } catch (error) {
    showMessage("loginMessage", error.message);
  } finally {
    button.disabled = false;
  }
});

// MEMUAT MENU KANTIN

function getFoodVisual(name) {
  const text = (name || "").toLowerCase();

  if (/ayam|bebek|unggas/.test(text)) return ["🍗", "Hidangan ayam"];
  if (/nasi|goreng|uduk|liwet|bakar/.test(text)) return ["🍛", "Makanan berat"];
  if (/mie|mi\b|bakso|soto|sop|seblak/.test(text)) return ["🍜", "Makanan favorit"];
  if (/burger|roti|sandwich|toast/.test(text)) return ["🍔", "Camilan"];
  if (/kopi|teh|jus|susu|minum|es\b|lemon/.test(text)) return ["🥤", "Minuman"];
  if (/salad|sayur|gado|pecel/.test(text)) return ["🥗", "Pilihan segar"];
  if (/kue|cake|donat|roti|martabak|puding/.test(text)) return ["🍰", "Camilan manis"];

  return ["🍽️", "Menu kantin"];
}








function getFoodImage(name) {
  const text = String(name || "").toLowerCase();

  // Foto bawaan untuk menu seblak yang tidak memiliki image_url di database.
  if (text.includes("seblak")) {
    if (text.includes("ceker")) {
      return "/uploads/98d34153-2d8d-4de7-b6e6-ef09acfeef6b.jpg";
    }
    return "/uploads/e00e7e3d-cc8b-4e03-8457-222e47e7f74f.jpg";
  }

  if (text.includes("mie goreng") || text.includes("mi goreng")) {
    return "/images/mie-goreng.png";
  }

  if (text.includes("mie ayam") || text.includes("mi ayam")) {
    return "/images/mie-ayam.png";
  }

  if (text.includes("nasi goreng")) {
    return "/images/nasi-goreng.png";
  }

  if (text.includes("nasi ayam")) {
    return "/images/nasi-ayam.png";
  }

  if (text.includes("nasi uduk")) {
    return "/images/nasi-uduk.png";
  }

  if (text.includes("soto ayam")) {
    return "/images/soto-ayam.png";
  }

  if (text.includes("air mineral")) {
    return "/images/air-mineral.png";
  }

  if (text.includes("jus jeruk")) {
    return "/images/jus-jeruk.png";
  }

  if (text.includes("es teh") || text.includes("teh")) {
    return "/images/es-teh.png";
  }

  return "/images/hero-dashboard.png";
}

async function loadTenants() {
  const menuPanel = $("menuPanel");
  if (!menuPanel) return;

  let tenantPanel = $("tenantPanel");

  if (!tenantPanel) {
    tenantPanel = document.createElement("section");
    tenantPanel.id = "tenantPanel";
    tenantPanel.className = "panel";

    const title = document.createElement("h2");
    title.textContent = "Tenant Populer";

    const description = document.createElement("p");
    description.className = "muted";
    description.textContent =
      "Pilih tenant favoritmu untuk melihat menu yang tersedia.";

    const cards = document.createElement("div");
    cards.id = "tenantCards";

    const label = document.createElement("label");
    label.htmlFor = "tenantSelect";
    label.className = "tenant-select-label-hidden";
    label.textContent = "Pilih tenant";

    const select = document.createElement("select");
    select.id = "tenantSelect";
    select.className = "tenant-select-hidden";

    const message = document.createElement("p");
    message.id = "tenantMessage";
    message.setAttribute("role", "status");
    message.setAttribute("aria-live", "polite");

    tenantPanel.append(title, description, cards, label, select, message);
    menuPanel.parentNode.insertBefore(tenantPanel, menuPanel);

    select.addEventListener("change", async () => {
      selectedTenantId = Number(select.value) || null;
      updateQrisPreview();
      cart = {};
      cartSelections = {};
      menus = [];
      renderCart();

      // Tandai kartu tenant yang sedang dipilih
      document.querySelectorAll("#tenantCards .tenant-card").forEach(card => {
        card.classList.toggle(
          "active",
          card.dataset.tenantId === String(selectedTenantId)
        );
      });

      if (!selectedTenantId) {
        $("menuList").textContent = "Pilih tenant untuk melihat menu.";
        showMessage("tenantMessage", "");
        return;
      }

      showMessage("tenantMessage", "Memuat menu tenant...");
      await loadMenus();
      showMessage("tenantMessage", "");
    });
  }

  const select = $("tenantSelect");
  const cards = $("tenantCards");

  select.disabled = true;
  showMessage("tenantMessage", "Memuat daftar tenant...");

  try {
    tenantList = await api("/api/tenants");
    updateQrisPreview();
    const currentValue = select.value;

    select.replaceChildren();

    const placeholder = document.createElement("option");
    placeholder.value = "";
    placeholder.textContent = "Pilih tenant...";
    select.append(placeholder);

    cards.replaceChildren();

    tenantList.forEach((tenant, index) => {
      // Dropdown tetap disinkronkan dengan kartu tenant
      const option = document.createElement("option");
      option.value = tenant.id;
      option.textContent = tenant.name;
      select.append(option);

      const button = document.createElement("button");
      button.type = "button";
      button.className = "tenant-card";
      button.dataset.tenantId = String(tenant.id);
      button.setAttribute("aria-pressed", "false");

      // Satu elemen img saja; jangan menumpuk elemen img di dalam img.
      const icon = document.createElement("img");
      icon.className = "tenant-card-logo";
      icon.alt = `Logo ${tenant.name}`;
      icon.loading = "lazy";
      icon.src = tenant.logo_url || `/images/tenant/tenant-${Number(tenant.id)}.png`;
      icon.onerror = () => {
        icon.onerror = null;
        icon.style.display = "none";
        button.classList.add("tenant-card-no-logo");
        const fallback = document.createElement("span");
        fallback.className = "tenant-card-emoji";
        fallback.textContent = ["🍱", "🍜", "🥤", "🍛"][index % 4];
        button.prepend(fallback);
      };

      const details = document.createElement("span");

      const name = document.createElement("span");
      name.className = "tenant-card-name";
      name.textContent = tenant.name;

      const caption = document.createElement("span");
      caption.className = "tenant-card-caption";
      caption.textContent = "Lihat menu tenant";

      details.append(name, caption);
      button.append(icon, details);

      button.addEventListener("click", () => {
        select.value = String(tenant.id);
        select.dispatchEvent(new Event("change", { bubbles: true }));
      });

      cards.append(button);
    });

    if (
      currentValue &&
      tenantList.some(tenant => String(tenant.id) === currentValue)
    ) {
      select.value = currentValue;
      selectedTenantId = Number(currentValue);

      document.querySelectorAll("#tenantCards .tenant-card").forEach(card => {
        const active = card.dataset.tenantId === currentValue;
        card.classList.toggle("active", active);
        card.setAttribute("aria-pressed", String(active));
      });

      await loadMenus();
    } else {
      select.value = "";
      selectedTenantId = null;
      $("menuList").textContent = tenantList.length
        ? "Pilih tenant untuk melihat menu."
        : "Belum ada tenant yang tersedia.";
    }

    showMessage("tenantMessage", "");
  } catch (error) {
    showMessage("tenantMessage", error.message);
    $("menuList").textContent =
      "Daftar tenant gagal dimuat. Silakan coba lagi.";
  } finally {
    select.disabled = false;
  }
}


// MODAL VARIAN DAN TAMBAHAN MENU
function ensureOptionModal() {
  if (document.getElementById("menuOptionModal")) return;
  const style = document.createElement("style");
  style.textContent = `#menuOptionModal{position:fixed;inset:0;background:#0008;z-index:9999;display:none;align-items:center;justify-content:center;padding:16px}#menuOptionModal .option-dialog{background:#fff;color:#203328;width:min(520px,100%);max-height:88vh;overflow:auto;border-radius:18px;padding:20px;box-shadow:0 20px 60px #0003}#menuOptionModal h3{margin:0 0 6px}#menuOptionModal .option-group{border-top:1px solid #e5ece6;padding:14px 0}#menuOptionModal label{display:flex;gap:10px;align-items:center;padding:7px 0}#menuOptionModal .option-actions{display:flex;gap:10px;justify-content:flex-end;margin-top:16px}#menuOptionModal button{padding:10px 14px;border-radius:10px;border:0;cursor:pointer}#menuOptionModal .option-primary{background:#16794b;color:#fff}#menuOptionModal .option-secondary{background:#edf2ee;color:#263b2e}#menuOptionModal .option-price{margin-left:auto;color:#66756a;font-size:13px}#menuOptionModal .option-qty{display:flex;align-items:center;gap:8px;margin-left:8px}#menuOptionModal .option-qty button{padding:4px 9px;background:#edf2ee;color:#203328}#menuOptionModal .option-qty span{min-width:16px;text-align:center;font-weight:700}`;
  document.head.append(style);
  const modal = document.createElement("div"); modal.id = "menuOptionModal";
  modal.innerHTML = `<div class="option-dialog" role="dialog" aria-modal="true"><h3 id="optionMenuName">Pilih menu</h3><p id="optionMenuBasePrice"></p><div id="optionGroups"></div><p id="optionTotal" style="font-weight:700;text-align:right"></p><div class="option-actions"><button type="button" class="option-secondary" id="optionCancel">Batal</button><button type="button" class="option-primary" id="optionConfirm">Tambahkan</button></div></div>`;
  document.body.append(modal);
  modal.addEventListener("click", e => { if (e.target === modal) modal.style.display = "none"; });
  document.getElementById("optionCancel").addEventListener("click", () => modal.style.display = "none");
}
function openMenuOptions(menu) {
  ensureOptionModal();
  const modal = document.getElementById("menuOptionModal");
  const groupsBox = document.getElementById("optionGroups");
  const groups = menu.option_groups || [];
  document.getElementById("optionMenuName").textContent = menu.name;
  document.getElementById("optionMenuBasePrice").textContent = `Harga dasar: ${rupiah(menu.price)}`;
  groupsBox.replaceChildren();
  groups.forEach(group => {
    const section = document.createElement("section"); section.className = "option-group";
    const heading = document.createElement("strong"); heading.textContent = group.group_name + (group.required ? " · Wajib" : " · Opsional"); section.append(heading);
    const help = document.createElement("small"); help.textContent = group.selection_type === "multiple" ? `Pilih ${group.min_select}–${group.max_select} opsi` : "Pilih satu opsi"; section.append(help);
    group.options.forEach(option => {
      const label = document.createElement("label");
      const input = document.createElement("input"); input.type = group.selection_type === "multiple" ? "checkbox" : "radio"; input.name = `option-group-${group.id}`; input.value = option.id; input.dataset.groupId = group.id; input.dataset.price = option.additional_price; input.dataset.optionName = option.option_name;
      const name = document.createElement("span"); name.textContent = option.option_name;
      const price = document.createElement("span"); price.className = "option-price"; price.textContent = Number(option.additional_price) ? `+${rupiah(option.additional_price)} / pcs` : "Gratis";
      label.append(input,name,price);
      if (group.selection_type === "multiple") {
        const qty = document.createElement("span"); qty.className = "option-qty";
        const minus = document.createElement("button"); minus.type = "button"; minus.textContent = "−"; minus.setAttribute("aria-label", `Kurangi ${option.option_name}`);
        const count = document.createElement("span"); count.textContent = "1";
        const plus = document.createElement("button"); plus.type = "button"; plus.textContent = "+"; plus.setAttribute("aria-label", `Tambah ${option.option_name}`);
        input.dataset.quantity = "1";
        input.addEventListener("change", () => { qty.style.opacity = input.checked ? "1" : ".45"; updateTotal(); });
        minus.addEventListener("click", e => { e.preventDefault(); e.stopPropagation(); input.checked = true; input.dataset.quantity = String(Math.max(1, Number(input.dataset.quantity || 1)-1)); count.textContent = input.dataset.quantity; qty.style.opacity="1"; updateTotal(); });
        plus.addEventListener("click", e => { e.preventDefault(); e.stopPropagation(); input.checked = true; input.dataset.quantity = String(Math.min(20, Number(input.dataset.quantity || 1)+1)); count.textContent = input.dataset.quantity; qty.style.opacity="1"; updateTotal(); });
        qty.append(minus,count,plus); label.append(qty); qty.style.opacity=".45";
      }
      section.append(label);
    });
    groupsBox.append(section);
  });
  function updateTotal(){ let extra=0; groupsBox.querySelectorAll("input:checked").forEach(input=>extra+=(Number(input.dataset.price)||0)*(Number(input.dataset.quantity)||1)); document.getElementById("optionTotal").textContent=`Harga per porsi: ${rupiah(Number(menu.price)+extra)}`; }
  groupsBox.addEventListener("change", updateTotal); updateTotal();
  document.getElementById("optionConfirm").onclick = () => {
    const selections=[]; let invalid="";
    for (const group of groups) { const chosen=[...groupsBox.querySelectorAll(`input[data-group-id="${group.id}"]:checked`)]; if(chosen.length < Number(group.min_select) || chosen.length > Number(group.max_select)){ invalid=`Pilih ${group.group_name} sesuai ketentuan.`; break; } selections.push({groupId:Number(group.id), optionIds:chosen.map(input=>({id:Number(input.value), quantity:Number(input.dataset.quantity)||1}))}); }
    if(invalid){ showMessage("orderMessage",invalid); return; }
    const current=cart[menu.id]||0; if(current>=50){showMessage("orderMessage","Maksimal 50 porsi per menu.");return;}
    const signature=JSON.stringify(selections);
    if(current>0 && JSON.stringify(cartSelections[menu.id]||[])!==signature){ showMessage("orderMessage","Menu ini sudah ada di keranjang dengan pilihan berbeda. Hapus dahulu jika ingin mengganti pilihan."); return; }
    cart[menu.id]=current+1; cartSelections[menu.id]=selections; modal.style.display="none"; renderCart(); loadMenus(); showMessage("orderMessage","");
  };
  modal.style.display="flex";
}

async function loadMenus() {
  const list = $("menuList");

  if (!selectedTenantId) {
    menus = [];
    list.textContent = "Pilih tenant untuk melihat menu.";
    renderCart();
    return;
  }

  list.textContent = "Memuat menu...";

  try {
    menus = await api(
      `/api/menu?tenantId=${encodeURIComponent(selectedTenantId)}`
    );

    list.replaceChildren();

    if (!menus.length) {
      list.textContent = "Belum ada menu tersedia.";
      renderCart();
      return;
    }

    menus.forEach((menu) => {
      const [emoji, category] = getFoodVisual(menu.name);
      const card = document.createElement("article");
      card.className = "menu-card";

      // Area visual makanan
      const visual = document.createElement("div");
      visual.className = "menu-visual";

      // Mendukung URL gambar jika API menyediakan kolom gambar.
      


const imageUrl =
  menu.image_url ||
  getFoodImage(menu.name) ||
  menu.image ||
  menu.photo;


      if (imageUrl) {
        const image = document.createElement("img");
        image.src = imageUrl;
        image.alt = menu.name;
        image.loading = "lazy";

        image.addEventListener("error", () => {
          visual.replaceChildren();
          visual.classList.add("menu-visual-fallback");
          visual.textContent = emoji;
        });

        visual.append(image);
      } else {
        visual.classList.add("menu-visual-fallback");
        visual.textContent = emoji;
      }

      const categoryBadge = document.createElement("span");
      categoryBadge.className = "menu-category";
      categoryBadge.textContent = category;

      visual.append(categoryBadge);

      const content = document.createElement("div");
      content.className = "menu-content";

      const name = document.createElement("h3");
      name.className = "menu-name";
      name.textContent = menu.name;

      const price = document.createElement("p");
      price.className = "price";
      price.textContent = rupiah(menu.price);

      const controls = document.createElement("div");
      controls.className = "quantity-controls";

      const quantity = document.createElement("span");
      quantity.className = "menu-quantity";
      quantity.textContent = cart[menu.id] || 0;
      quantity.setAttribute("aria-live", "polite");

      const minus = document.createElement("button");
      minus.type = "button";
      minus.className = "quantity-button quantity-minus";
      minus.textContent = "−";
      minus.setAttribute("aria-label", `Kurangi ${menu.name}`);
      minus.disabled = !(cart[menu.id] > 0);

      const plus = document.createElement("button");
      plus.type = "button";
      plus.className = "quantity-button quantity-plus";
      plus.textContent = "+";
      plus.setAttribute("aria-label", `Tambah ${menu.name}`);

      minus.addEventListener("click", () => {
        if (cart[menu.id] > 0) {
          cart[menu.id]--;

          if (cart[menu.id] === 0) {
            delete cart[menu.id];
            delete cartSelections[menu.id];
          }
        }

        quantity.textContent = cart[menu.id] || 0;
        minus.disabled = !(cart[menu.id] > 0);
        renderCart();
      });

      plus.addEventListener("click", () => {
        if ((menu.option_groups || []).length) { openMenuOptions(menu); return; }
        const current = cart[menu.id] || 0;
        if (current >= 50) { showMessage("orderMessage", "Maksimal 50 porsi per menu."); return; }
        cart[menu.id] = current + 1;
        cartSelections[menu.id] = [];
        quantity.textContent = cart[menu.id]; minus.disabled = false;
        renderCart(); showMessage("orderMessage", "");
      });

      controls.append(minus, quantity, plus);
content.append(name, price);
card.append(visual, content, controls);
list.append(card);
    });

        renderCart();
    filterMenus();
  } catch (error) {
  console.error("Gagal memuat menu:", error);
  list.textContent = "Menu gagal dimuat. Periksa koneksi server.";
}
}

/* PENCARIAN DAN FILTER KATEGORI MENU */

let activeMenuCategory = "semua";

function getMenuCategory(name) {
  const text = (name || "").toLowerCase();

  if (
    /\b(es|air|teh|kopi|jus|susu|minuman|wedang|sirup|boba|smoothies|lemonade)\b/.test(text)
  ) {
    return "minuman";
  }

  if (
    /\b(keripik|kerupuk|snack|camilan|cemilan|gorengan|pisang goreng|risol|pastel|donat|roti|biskuit|kentang goreng)\b/.test(text)
  ) {
    return "camilan";
  }

  return "makanan";
}

function filterMenus() {
  const searchInput = document.getElementById("menuSearch");
  const searchText = (searchInput?.value || "").trim().toLowerCase();
  const cards = document.querySelectorAll("#menuList .menu-card");
  let visibleCount = 0;

  cards.forEach((card, index) => {
    const menu = menus[index];

    if (!menu) return;

    const name = (menu.name || "").toLowerCase();
    const matchesSearch = name.includes(searchText);
    const matchesCategory =
      activeMenuCategory === "semua" ||
      getMenuCategory(menu.name) === activeMenuCategory;

    const visible = matchesSearch && matchesCategory;
    card.hidden = !visible;

    if (visible) visibleCount++;
  });

  const emptyMessage = document.getElementById("menuEmpty");

  if (emptyMessage) {
    emptyMessage.hidden = visibleCount !== 0 || cards.length === 0;
  }
}

function setupMenuFilters() {
  const searchInput = document.getElementById("menuSearch");

  if (searchInput && !searchInput.dataset.filterReady) {
    searchInput.addEventListener("input", filterMenus);
    searchInput.dataset.filterReady = "true";
  }

  document.querySelectorAll(".category-filter").forEach((button) => {
    if (button.dataset.filterReady) return;

    button.addEventListener("click", () => {
      activeMenuCategory = button.dataset.category || "semua";

      document.querySelectorAll(".category-filter").forEach((item) => {
        const active = item === button;
        item.classList.toggle("active", active);
        item.setAttribute("aria-pressed", String(active));
      });

      filterMenus();
    });

    button.dataset.filterReady = "true";
  });

  filterMenus();
}

setupMenuFilters();


// TAMPILAN KERANJANG

function renderCart() {
  const list = $("cartList");
  list.replaceChildren();

  const selected = menus.filter(
    (menu) => (cart[menu.id] || 0) > 0
  );

  const totalItems = selected.reduce(
    (sum, menu) => sum + (cart[menu.id] || 0),
    0
  );

  const countElement = $("cartCount");

  if (countElement) {
    countElement.textContent = `${totalItems} item`;
  }

  let subtotal = 0;

  if (selected.length === 0) {
    const empty = document.createElement("div");
    empty.className = "cart-empty";

    const icon = document.createElement("div");
    icon.className = "cart-empty-icon";
    icon.textContent = "🛒";

    const message = document.createElement("p");
    message.textContent = "Keranjangmu masih kosong.";

    const hint = document.createElement("small");
    hint.textContent =
      "Pilih menu favoritmu untuk mulai memesan.";

    empty.append(icon, message, hint);
    list.append(empty);

    $("cartTotal").textContent = rupiah(0);

    const subtotalElement = $("cartSubtotal");
    if (subtotalElement) {
      subtotalElement.textContent = rupiah(0);
    }

    return;
  }

  selected.forEach((menu) => {
    const quantity = cart[menu.id];
    const price = Number(menu.price) || 0;
    const chosenOptions = cartSelections[menu.id] || [];
    const optionLookup = new Map((menu.option_groups || []).flatMap(group => group.options.map(option => [Number(option.id), option])));
    const extras = chosenOptions.flatMap(selection => selection.optionIds.map(value => { const id = typeof value === "object" ? Number(value.id) : Number(value); const quantity = typeof value === "object" ? Number(value.quantity || 1) : 1; const option = optionLookup.get(id); return option ? { ...option, selectedQuantity: quantity } : null; }).filter(Boolean));
    const unitPrice = price + extras.reduce((sum, option) => sum + Number(option.additional_price || 0) * option.selectedQuantity, 0);
    const itemSubtotal = unitPrice * quantity;

    subtotal += itemSubtotal;

    // Baris item keranjang
    const row = document.createElement("article");
    row.className = "cart-row";

    // Foto makanan
    const image = document.createElement("img");
    image.className = "cart-item-image";
    image.src = menu.image_url || getFoodImage(menu.name);
    image.alt = menu.name;
    image.loading = "lazy";

    image.addEventListener("error", () => {
      image.style.visibility = "hidden";
    });

    // Informasi makanan
    const details = document.createElement("div");
    details.className = "cart-row-details";

    const name = document.createElement("strong");
    name.className = "cart-item-name";
    name.textContent = menu.name;

    const tenant = document.createElement("small");
    tenant.className = "cart-item-tenant";
    tenant.textContent =
      menu.tenant_name ||
      menu.tenantName ||
      "Menu kantin";

    const priceText = document.createElement("strong");
    priceText.className = "cart-item-subtotal";
    priceText.textContent = rupiah(itemSubtotal);

    // Kontrol jumlah
    const controls = document.createElement("div");
    controls.className = "cart-quantity-controls";

    const minus = document.createElement("button");
    minus.type = "button";
    minus.className = "cart-quantity-button";
    minus.textContent = "−";
    minus.setAttribute("aria-label", `Kurangi ${menu.name}`);

    const quantityText = document.createElement("span");
    quantityText.textContent = quantity;

    const plus = document.createElement("button");
    plus.type = "button";
    plus.className = "cart-quantity-button";
    plus.textContent = "+";
    plus.setAttribute("aria-label", `Tambah ${menu.name}`);

    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "cart-remove-button";
    remove.textContent = "×";
    remove.setAttribute("aria-label", `Hapus ${menu.name}`);

    minus.disabled = quantity <= 1;

    minus.addEventListener("click", () => {
      if (cart[menu.id] > 1) {
        cart[menu.id]--;
        renderCart();
        loadMenus();
      }
    });

    plus.addEventListener("click", () => {
      if (quantity < 50) {
        cart[menu.id]++;
        renderCart();
        loadMenus();
      }
    });

    remove.addEventListener("click", () => {
      delete cart[menu.id];
      delete cartSelections[menu.id];
      renderCart();
      loadMenus();
    });

    controls.append(minus, quantityText, plus);

    const optionText = document.createElement("small");
    optionText.className = "cart-item-options";
    optionText.textContent = extras.length ? extras.map(option => option.option_name).join(", ") : "";
    details.append(name, tenant);
    if (optionText.textContent) details.append(optionText);
    details.append(priceText, controls);
    row.append(image, details, remove);
    list.append(row);
  });

  const subtotalElement = $("cartSubtotal");

  if (subtotalElement) {
    subtotalElement.textContent = rupiah(subtotal);
  }

  // Total pesanan sama dengan subtotal, tanpa biaya layanan.
  const totalElement = $("cartTotal");

  if (totalElement) {
    totalElement.textContent = rupiah(subtotal);
  }
}

// Pratinjau QRIS mengikuti tenant dan metode pembayaran yang dipilih.
function updateQrisPreview() {
  const preview = $("qrisPreview");
  const image = $("qrisImage");
  const placeholder = $("qrisPlaceholder");
  const tenantName = $("qrisTenantName");
  const proofSection = $("qrisProofSection");
  const proofInput = $("qrisPaymentProof");
  const selectedPayment = document.querySelector('input[name="paymentMethod"]:checked');
  if (!preview || !image || !placeholder) return;

  const showQris = selectedPayment?.value === "qris";
  preview.hidden = !showQris;
  if (proofSection) proofSection.hidden = !showQris;
  if (proofInput) proofInput.required = showQris;
  if (!showQris) return;

  const tenant = (Array.isArray(tenantList) ? tenantList : []).find(
    (item) => Number(item.id) === Number(selectedTenantId)
  );
  if (tenantName) tenantName.textContent = tenant?.name || "Tenant yang dipilih";

  image.hidden = true;
  placeholder.hidden = false;
  image.onload = () => { image.hidden = false; placeholder.hidden = true; };
  image.onerror = () => { image.hidden = true; placeholder.hidden = false; };
  image.src = `/images/qris/qris-${Number(selectedTenantId)}.png`;
}

document.querySelectorAll('input[name="paymentMethod"]').forEach((input) => {
  input.addEventListener("change", updateQrisPreview);
});

// MEMBUAT PESANAN

function setOrderStatus(message, type = "info") {
  const element = $("orderMessage");
  if (!element) return;
  element.textContent = message;
  element.className = `order-status order-status-${type}`;
  element.setAttribute("role", "status");
  element.setAttribute("aria-live", "polite");
}

$("orderButton").addEventListener("click", async () => {
  if (!student) { setOrderStatus("Silakan login terlebih dahulu.", "error"); return; }
  if (!selectedTenantId) { setOrderStatus("Pilih tenant kantin sebelum membuat pesanan.", "error"); return; }

  const items = Object.entries(cart)
    .filter(([, quantity]) => quantity > 0)
    .map(([menuId, quantity]) => ({
      menuId: Number(menuId), quantity, selections: cartSelections[menuId] || []
    }));
  if (!items.length) { setOrderStatus("Pilih makanan terlebih dahulu.", "error"); return; }

  const selectedEquipment = document.querySelector('input[name="equipment"]:checked');
  if (!selectedEquipment) { setOrderStatus("Pilih peralatan makan terlebih dahulu.", "error"); return; }
  const selectedPayment = document.querySelector('input[name="paymentMethod"]:checked');
  if (!selectedPayment) { setOrderStatus("Pilih metode pembayaran terlebih dahulu.", "error"); return; }

  const paymentProofFile = $("qrisPaymentProof")?.files?.[0] || null;
  if (selectedPayment.value === "qris" && !paymentProofFile) {
    setOrderStatus("Untuk pembayaran QRIS, unggah bukti pembayaran terlebih dahulu.", "error");
    $("qrisPaymentProof")?.focus(); return;
  }
  if (paymentProofFile && paymentProofFile.size > 5 * 1024 * 1024) {
    setOrderStatus("Ukuran bukti pembayaran maksimal 5 MB.", "error"); return;
  }
  if (paymentProofFile && !["image/jpeg", "image/png", "image/webp"].includes(paymentProofFile.type)) {
    setOrderStatus("Bukti pembayaran harus berupa JPG, PNG, atau WebP.", "error"); return;
  }

  const button = $("orderButton");
  button.disabled = true;
  setOrderStatus("Pesanan sedang diproses. Mohon tunggu...", "loading");
  try {
    const result = await api("/api/orders", {
      method: "POST",
      body: JSON.stringify({
        tenantId: selectedTenantId, items, equipment: selectedEquipment.value,
        paymentMethod: selectedPayment.value, notes: $("cartNote")?.value.trim() || ""
      })
    });

    if (selectedPayment.value === "qris") {
      const proofForm = new FormData();
      proofForm.append("paymentProof", paymentProofFile);
      await api(`/api/orders/${result.orderId}/payment-proof`, { method: "POST", body: proofForm });
    }

    cart = {};
    cartSelections = {};
    if ($("qrisPaymentProof")) $("qrisPaymentProof").value = "";
    const noteField = $("cartNote");
    if (noteField) noteField.value = "";
    renderCart();
    setOrderStatus(
      `Pesanan #${result.orderId} berhasil dicatat. Total ${rupiah(result.total)}. Pembayaran: ${selectedPayment.value === "qris" ? "QRIS (bukti pembayaran berhasil diunggah)" : "Cash (bayar langsung ke tenant)"}. Status: menunggu. Poin belum diberikan.`,
      "success"
    );
    await loadMenus();
    await loadHistory();
  } catch (error) {
    setOrderStatus(error.message || "Pesanan gagal diproses.", "error");
  } finally {
    button.disabled = false;
  }
});

// RIWAYAT PESANAN AKUN YANG SEDANG LOGIN



async function loadHistory() {
  const list = $("historyList");
  list.replaceChildren();

  const loading = document.createElement("p");
  loading.className = "history-loading";
  loading.textContent = "Memuat riwayat pesanan...";
  list.append(loading);

  try {
    const orders = await api("/api/orders");
    list.replaceChildren();

    
    // Membuat filter status tanpa menggandakan elemen.
    let filters = document.getElementById("historyFilters");

    if (!filters) {
      filters = document.createElement("div");
      filters.id = "historyFilters";
      filters.className = "history-filters";

      const heading = document.querySelector(
        "#historyPanel .history-heading"
      );

      if (heading) {
        heading.after(filters);
      } else {
        list.before(filters);
      }
    }

    // Hapus filter lama yang mungkin sudah ada di HTML.
    const oldFilters = document.querySelectorAll(
      "#historyPanel .history-filters"
    );

    oldFilters.forEach((element) => {
      if (element !== filters) {
        element.remove();
      }
    });

    filters.replaceChildren();

    const statuses = [
      { label: "Semua", value: "semua" },
      { label: "Diproses", value: "diproses" },
      { label: "Siap Diambil", value: "siap diambil" },
      { label: "Selesai", value: "selesai" },
      { label: "Dibatalkan", value: "dibatalkan" }
    ];

    let selectedStatus = "semua";

    function renderOrders() {
      list.replaceChildren();

      const filteredOrders = orders.filter((order) => {
        if (selectedStatus === "semua") return true;

        const status = String(order.status || "")
          .toLowerCase()
          .replace(/[_-]/g, " ");

        return status === selectedStatus;
      });

      if (!filteredOrders.length) {
        const empty = document.createElement("div");
        empty.className = "history-empty";

        const title = document.createElement("strong");
        title.textContent = orders.length
          ? "Tidak ada pesanan pada status ini"
          : "Belum ada pesanan";

        const description = document.createElement("p");
        description.textContent = orders.length
          ? "Coba pilih filter status lainnya."
          : "Pesanan yang kamu buat akan muncul di sini.";

        empty.append(title, description);
        list.append(empty);
        return;
      }

      filteredOrders.forEach((order) => {
        const card = document.createElement("article");
        card.className = "history-card";

        // Header nomor dan tanggal pesanan.
        const header = document.createElement("div");
        header.className = "history-card-header";

        const info = document.createElement("div");
        info.className = "history-order-info";

        const orderTitle = document.createElement("strong");
        orderTitle.className = "history-order-title";
        orderTitle.textContent = `#ORD${String(order.id).padStart(5, "0")}`;

        const date = document.createElement("span");
        date.className = "history-order-date";

        if (order.created_at) {
          const rawDate = String(order.created_at);
          const parsedDate = new Date(
            rawDate.includes("T") ? rawDate : rawDate.replace(" ", "T")
          );

          date.textContent = Number.isNaN(parsedDate.getTime())
            ? rawDate
            : parsedDate.toLocaleString("id-ID", {
                day: "2-digit",
                month: "short",
                year: "numeric",
                hour: "2-digit",
                minute: "2-digit"
              });
        } else {
          date.textContent = "";
        }

        info.append(orderTitle, date);

        const status = document.createElement("span");
        const statusValue = String(order.status || "menunggu");
        const normalizedStatus = statusValue
          .toLowerCase()
          .replace(/[_-]/g, " ");

        status.className =
          "history-status history-status-" +
          normalizedStatus.replace(/[^a-z0-9]+/g, "-");
        status.textContent = statusValue;

        header.append(info, status);
        card.append(header);

        // Daftar makanan dalam pesanan.
        const items = document.createElement("div");
        items.className = "history-items";

        (order.items || []).forEach((item) => {
          const row = document.createElement("div");
          row.className = "history-item";

          const image = document.createElement("img");
          image.className = "history-item-image";
          image.src = item.image_url || getFoodImage(item.name);
          image.alt = item.name || "Menu makanan";
          image.loading = "lazy";

          image.addEventListener("error", () => {
  image.onerror = null;
  image.style.display = "none";
});

          const itemInfo = document.createElement("div");
          itemInfo.className = "history-item-info";

          const name = document.createElement("strong");
          name.textContent = item.name || "Menu";

          const quantity = document.createElement("span");
          quantity.textContent = `x${Number(item.quantity) || 0}`;

          itemInfo.append(name, quantity);
          if ((item.options || []).length) {
            const optionNames = document.createElement("small");
            optionNames.textContent = item.options.map(option => `${option.group_name}: ${option.option_name}`).join(" · ");
            itemInfo.append(optionNames);
          }

          const price = document.createElement("strong");
          price.className = "history-item-price";
          price.textContent = rupiah(
            (Number(item.price) || 0) * (Number(item.quantity) || 0)
          );

          row.append(image, itemInfo, price);
          items.append(row);
        });

        card.append(items);

        // Total dan tombol detail.
        const footer = document.createElement("div");
        footer.className = "history-card-footer";

        const totalLabel = document.createElement("strong");
        totalLabel.textContent = "Total";

        const total = document.createElement("strong");
        total.textContent = rupiah(order.total);

        const detailButton = document.createElement("button");
        detailButton.type = "button";
        detailButton.className = "history-detail-button";
        detailButton.textContent = "Lihat Detail";

        footer.append(totalLabel, total, detailButton);
        card.append(footer);

        // Detail tambahan disembunyikan sampai tombol ditekan.
        const detail = document.createElement("div");
        detail.className = "history-extra-detail";
        detail.hidden = true;

        const equipment = document.createElement("p");
        equipment.textContent =
          "Peralatan makan: " +
          (order.equipment === "sendiri"
            ? "Wadah pribadi"
            : "Peralatan kantin");

        const points = document.createElement("p");
        points.textContent =
          `Poin diterima: ${Number(order.points_awarded) || 0} poin`;

        detail.append(equipment, points);

        if (order.equipment === "kantin") {
          const returnMessage = document.createElement("p");
          returnMessage.textContent =
            order.return_status === "disetujui"
              ? "Pengembalian: bukti disetujui."
              : order.return_status === "menunggu"
                ? "Pengembalian: menunggu verifikasi penjual."
                : order.return_status === "ditolak"
                  ? "Pengembalian: bukti ditolak."
                  : "Pengembalian: unggah bukti melalui fitur pengembalian peralatan.";

          detail.append(returnMessage);
        }

        detailButton.addEventListener("click", () => {
          detail.hidden = !detail.hidden;
          detailButton.textContent = detail.hidden
            ? "Lihat Detail"
            : "Tutup Detail";
        });

        card.append(detail);
        list.append(card);
      });
    }

    statuses.forEach((item, index) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "history-filter";
      button.textContent = item.label;

      if (index === 0) button.classList.add("active");

      button.addEventListener("click", () => {
        selectedStatus = item.value;

        filters.querySelectorAll(".history-filter").forEach((filter) => {
          filter.classList.remove("active");
        });

        button.classList.add("active");
        renderOrders();
      });

      filters.append(button);
    });

    renderOrders();
  } catch (error) {
    list.replaceChildren();

    const message = document.createElement("p");
    message.className = "history-error";
    message.textContent =
      error.message || "Riwayat pesanan gagal dimuat.";

    list.append(message);
  }
}

/* NOTIFIKASI PESANAN UNTUK MAHASISWA */

const buyerNotificationSound = new Audio("/sounds/sound-user.mp3");
buyerNotificationSound.preload = "auto";

let buyerSoundUnlocked = false;

async function unlockBuyerSound() {
  if (buyerSoundUnlocked) return;

  try {
    buyerNotificationSound.muted = true;
    await buyerNotificationSound.play();
    buyerNotificationSound.pause();
    buyerNotificationSound.currentTime = 0;
    buyerNotificationSound.muted = false;
    buyerSoundUnlocked = true;
  } catch (error) {
    buyerNotificationSound.muted = false;
    console.warn("Browser belum mengizinkan suara:", error);
  }
}

// Tidak membuat tombol aktivasi suara.
document.addEventListener("pointerdown", unlockBuyerSound, {
  once: true
});

document.addEventListener("keydown", unlockBuyerSound, {
  once: true
});

async function playBuyerNotification() {
  try {
    buyerNotificationSound.pause();
    buyerNotificationSound.currentTime = 0;
    await buyerNotificationSound.play();
  } catch (error) {
    console.warn("Suara notifikasi gagal diputar:", error);
  }
}

async function checkBuyerOrderStatuses() {
  if (!student || document.hidden) return;

  try {
    const orders = await api("/api/orders");
    const currentStatuses = new Map();

    orders.forEach((order) => {
      const id = String(order.id);
      const status = String(order.status || "").toLowerCase();

      currentStatuses.set(id, status);

      const previousStatus = previousOrderStatuses.get(id);

      // Bunyi saat status berubah menjadi sedang disiapkan,
      // siap diambil, atau selesai untuk wadah pribadi.
      const shouldNotify =
        status === "menyiapkan" ||
        status === "siap" ||
        (order.equipment === "sendiri" && status === "selesai");

      if (
        previousOrderStatuses.has(id) &&
        previousStatus !== status &&
        shouldNotify
      ) {
        playBuyerNotification();

        showMessage(
          "orderMessage",
          status === "menyiapkan"
            ? `Pesanan #${order.id} mulai diproses penjual.`
            : status === "siap"
              ? `Pesanan #${order.id} sudah siap diambil!`
              : `Pesanan #${order.id} selesai diproses!`
        );
      }
    });

    previousOrderStatuses = currentStatuses;
  } catch (error) {
    console.warn("Pemeriksaan status pesanan gagal:", error);
  }
}

function startBuyerOrderPolling() {
  if (orderPollingStarted) return;

  orderPollingStarted = true;

  // Ambil status awal tanpa memicu notifikasi pesanan lama.
  checkBuyerOrderStatuses();

  setInterval(checkBuyerOrderStatuses, 800);
}


 // MEMULIHKAN LOGIN SAAT HALAMAN DIBUKA KEMBALI


async function restoreSession() {

  try {
    const data = await api("/api/me");
    showShop(data.student);
  } catch (error) {

    student = null;
$("shopSection").hidden = true;
setLoginPageVisible(true);
showLoginMode();
  }
}


api("/api/health")
  .then(() => {
    console.log("KantinHijau terhubung.");
    return restoreSession();
  })
  .catch(() => {
    console.error("Server belum terhubung.");
    showMessage("loginMessage", "Server belum terhubung.");
  });


/* NAVIGASI MENU SIDEBAR */

const navigationViews = {
  "#equipmentPanel": "equipmentPanel",
  "#historyPanel": "historyPanel",
  "#pointsPanel": "pointsPanel",
  "#profilePanel": "profilePanel",
  "#leaderboardPanel": "leaderboardPanel"
};

document.querySelectorAll(".sidebar-nav .nav-item").forEach((link) => {
  link.addEventListener("click", async (event) => {
    event.preventDefault();

    const targetId = navigationViews[link.getAttribute("href")];
    if (!targetId) return;

    const dashboardGrid = document.querySelector(".dashboard-grid");
    const mainColumn = dashboardGrid?.querySelector(".main-column");
    const historyPanel = document.getElementById("historyPanel");
    const cartSidebar = document.getElementById("cartSidebar");

    const accountPanels = [
      "pointsPanel",
      "profilePanel",
      "leaderboardPanel"
    ];

    // Atur menu sidebar yang aktif
    document.querySelectorAll(".sidebar-nav .nav-item")
      .forEach((item) => item.classList.remove("active"));

    link.classList.add("active");

    // Sembunyikan seluruh panel akun terlebih dahulu
    accountPanels.forEach((id) => {
      const panel = document.getElementById(id);
      if (panel) panel.hidden = true;
    });

    // Tampilan halaman akun
    if (accountPanels.includes(targetId)) {
      dashboardGrid.hidden = true;

      const targetPanel = document.getElementById(targetId);
      if (targetPanel) targetPanel.hidden = false;

      if (targetId === "pointsPanel") {
        await loadStudentPoints();
      }

      if (targetId === "profilePanel") {
        showStudentProfile();
      }

      if (targetId === "leaderboardPanel") {
        await loadLeaderboard();
      }

      return;
    }

    // Tampilan halaman utama dan riwayat pesanan
    dashboardGrid.hidden = false;

    
if (targetId === "equipmentPanel") {
  mainColumn.hidden = false;
  cartSidebar.hidden = false;
  historyPanel.hidden = true;
  historyPanel.style.gridColumn = "";

  document.getElementById("equipmentPanel").scrollIntoView({
    behavior: "smooth",
    block: "start"
  });
}

if (targetId === "historyPanel") {
  mainColumn.hidden = true;
  cartSidebar.hidden = true;
  historyPanel.hidden = false;
  historyPanel.style.gridColumn = "1 / -1";

  await loadHistory();

  historyPanel.scrollIntoView({
    behavior: "smooth",
    block: "start"
  });
}
  });
});


/* MENAMPILKAN DATA PROFIL PENGGUNA */

const AVATAR_ICON_NAMES = [
  "user-round", "user", "smile", "graduation-cap", "leaf", "sprout",
  "cat", "dog", "rocket", "star", "bird", "fish", "paw-print"
];


const AVATAR_ICON_NAMES = [
  "user-round", "user", "smile", "graduation-cap", "leaf", "sprout",
  "cat", "dog", "rocket", "star", "bird", "fish", "paw-print"
];

function renderAvatarInto(container, profile = {}) {
  if (!container) return;

  container.replaceChildren();

  const filename = String(profile.avatar_filename || "").trim();

  // Tampilkan foto profil jika nama file tersedia.
  if (filename) {
    const image = document.createElement("img");

    image.src = `/uploads/${encodeURIComponent(filename)}`;
    image.alt = "Foto profil";
    image.className = "avatar-photo";
    image.loading = "eager";

    image.onerror = () => {
      image.remove();

      // Jika foto gagal dimuat, tampilkan avatar pengganti.
      renderAvatarFallback(container, profile.avatar_icon);
    };

    container.appendChild(image);
    return;
  }

  renderAvatarFallback(container, profile.avatar_icon);
}

function renderAvatarFallback(container, avatarValue) {
  if (!container) return;

  container.replaceChildren();

  const value = avatarValue || "user-round";

  // Jika nilai berupa emoji, tampilkan sebagai emoji.
  if (!AVATAR_ICON_NAMES.includes(value)) {
    const emoji = document.createElement("span");
    emoji.className = "avatar-emoji";
    emoji.textContent = value;
    emoji.setAttribute("aria-label", "Ikon avatar");

    container.appendChild(emoji);
    return;
  }

  // Jika nilai berupa nama ikon Lucide.
  const icon = document.createElement("i");
  icon.setAttribute("data-lucide", value);

  container.appendChild(icon);

  if (window.lucide) {
    window.lucide.createIcons({ root: container });
  }
}

function renderProfileAvatar(profile = student) {
  const currentProfile = profile || {};

  renderAvatarInto(
    document.getElementById("profileAvatar"),
    currentProfile
  );

  renderAvatarInto(
    document.getElementById("headerStudentAvatar"),
    currentProfile
  );
}

function showStudentProfile() {
  if (!student) return;
  renderProfileAvatar(student);

  const setText = (id, value) => {
    const element = document.getElementById(id);

    if (element) {
      element.textContent = value || "-";
    }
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


/* TOTAL DAN RIWAYAT POIN */
async function loadStudentPoints() {
  const totalElement = document.getElementById("totalPoints");
  const historyElement = document.getElementById("pointsHistory");

  totalElement.textContent = "Memuat...";
  historyElement.textContent = "Memuat riwayat poin...";

  try {
    const orders = await api("/api/orders");

    const earnedOrders = orders.filter(
      (order) => Number(order.points_awarded) > 0
    );

    const total = orders.reduce(
      (sum, order) => sum + (Number(order.points_awarded) || 0),
      0
    );

    totalElement.textContent = `${total} poin`;
    historyElement.replaceChildren();

    if (earnedOrders.length === 0) {
      historyElement.textContent = "Belum ada poin yang diperoleh.";
      return;
    }

    earnedOrders.forEach((order) => {
      const item = document.createElement("div");
      item.className = "points-history-item";

      const description = document.createElement("span");
      description.textContent = `Pesanan #${order.id}`;

      const points = document.createElement("strong");
      points.textContent = `+${Number(order.points_awarded)} poin`;

      item.append(description, points);
      historyElement.append(item);
    });
  } catch (error) {
    totalElement.textContent = "-";
    historyElement.textContent =
      error.message || "Gagal memuat riwayat poin.";
  }
}



/* LEADERBOARD KANTIN HARMONI - DESAIN KARTU */
async function loadLeaderboard() {
  const container = document.getElementById("leaderboardList");
  if (!container) return;

  container.innerHTML =
    '<div class="leaderboard-loading">Memuat leaderboard...</div>';

  try {
    const students = await api("/api/leaderboard");

    if (!Array.isArray(students)) {
      container.textContent = "Data leaderboard tidak sesuai.";
      return;
    }

    if (students.length === 0) {
      container.textContent = "Belum ada akun mahasiswa.";
      return;
    }

    const currentName =
      document.querySelector(".profile-text strong")
        ?.textContent.trim().toLowerCase() || "";

    const sortedStudents = [...students].sort(
      (a, b) =>
        (Number(b.total_points) || 0) -
        (Number(a.total_points) || 0)
    );

    const fragment = document.createDocumentFragment();

    sortedStudents.forEach((student, index) => {
      const name = student.name || "Mahasiswa";
      const points = Number(student.total_points) || 0;
      const isCurrentUser =
        name.trim().toLowerCase() === currentName;

      const row = document.createElement("article");
      row.className = "leaderboard-row";

      if (isCurrentUser) {
        row.classList.add("current-user");
      }

      const rank = document.createElement("div");
      rank.className = "leaderboard-rank";

      if (index === 0) {
        rank.classList.add("medal-gold");
        rank.textContent = "🥇";
      } else if (index === 1) {
        rank.classList.add("medal-silver");
        rank.textContent = "🥈";
      } else if (index === 2) {
        rank.classList.add("medal-bronze");
        rank.textContent = "🥉";
      } else {
        rank.classList.add("rank-number");
        rank.textContent = String(index + 1);
      }

      const avatar = document.createElement("div");
      avatar.className = "leaderboard-avatar";
      avatar.setAttribute("role", "img");
      avatar.setAttribute("aria-label", "Avatar " + name);
      renderAvatarInto(avatar, student);

      const userInfo = document.createElement("div");
      userInfo.className = "leaderboard-user";

      const userName = document.createElement("strong");
      userName.textContent = name;

      const userPoints = document.createElement("span");
      userPoints.textContent =
        points.toLocaleString("id-ID") + " poin";

      userInfo.append(userName, userPoints);
      row.append(rank, avatar, userInfo);
      fragment.appendChild(row);
    });

    container.replaceChildren(fragment);

  } catch (error) {
    console.error("Gagal memuat leaderboard:", error);
    container.textContent = "Leaderboard gagal dimuat.";
  }
}

/* Filter leaderboard */
document.querySelectorAll(".leaderboard-filter").forEach(button => {
  if (button.dataset.filterInitialized) return;
  button.dataset.filterInitialized = "true";

  button.addEventListener("click", () => {
    document.querySelectorAll(".leaderboard-filter").forEach(item => {
      item.classList.remove("active");
    });

    button.classList.add("active");
  });
});

// Menampilkan ikon Lucide
if (window.lucide) {
  window.lucide.createIcons();
}


/* EDIT DAN SIMPAN PROFIL PENGGUNA */
(() => {
    const editButton = document.getElementById("profileEditButton");
    const editForm = document.getElementById("profileEditForm");
    const cancelButton = document.getElementById("profileCancelButton");

    if (!editButton || !editForm || editForm.dataset.initialized) {
        return;
    }

    editForm.dataset.initialized = "true";

    const nameInput = document.getElementById("editProfileName");
    const emailInput = document.getElementById("editProfileEmail");
    const prodiInput = document.getElementById("editProfileProdi");
    const kelasInput = document.getElementById("editProfileKelas");
    const avatarInput = document.getElementById("editProfileAvatar");
    const photoInput = document.getElementById("editProfilePhoto");

    const avatarGrid = document.getElementById("avatarOptions");
    const avatarCategories = document.getElementById("avatarCategories");

    const nameDisplay = document.getElementById("profileName");
    const detailName = document.getElementById("profileDetailName");
    const emailDisplay = document.getElementById("profileEmail");
    const detailEmail = document.getElementById("profileDetailEmail");
    const prodiDisplay = document.getElementById("profileStudy");
    const kelasDisplay = document.getElementById("profileClass");

    let message = document.getElementById("profileMessage");
    if (!message) {
        message = document.createElement("p");
        message.id = "profileMessage";
        message.className = "profile-message";
        editForm.prepend(message);
    }
    const saveButton = editForm.querySelector('[type="submit"]');

    if (!nameInput || !emailInput || !saveButton) {
        console.error("Form edit profil belum lengkap. Periksa ID input pada index.html.");
        return;
    }

    let avatarSelectionChanged = false;

    const avatarCollections = {
        Hewan: [
            "🐱", "🐶", "🐼", "🦊", "🐰", "🦁", "🐯", "🐻",
            "🐸", "🐨", "🐵", "🐧", "🦉", "🦋", "🐢", "🐬"
        ],

        Alam: [
            "🌱", "🌿", "🍀", "🌵", "🌻", "🌸",
            "🌼", "🌳", "🌴", "🍄", "🌷", "🌾"
        ],

        Karakter: [
            "😊", "😎", "🤓", "🥳", "😺", "🤖",
            "👻", "🧑‍🚀", "🧙", "🥷", "🦸", "🧑‍🎓"
        ],

        Simbol: [
            "⭐", "🔥", "💎", "🎯", "🚀", "🎓",
            "🎨", "🎧", "⚽", "🏆", "🎮", "💡"
        ]
    };

    function renderAvatarPicker(category = "Hewan") {
        if (!avatarGrid || !avatarCategories || !avatarInput) return;

        avatarCategories.replaceChildren();

        Object.keys(avatarCollections).forEach((name) => {
            const button = document.createElement("button");

            button.type = "button";
            button.className =
                "avatar-category" + (name === category ? " active" : "");

            button.textContent = name;

            button.addEventListener("click", () => {
                renderAvatarPicker(name);
            });

            avatarCategories.appendChild(button);
        });

        avatarGrid.replaceChildren();

        avatarCollections[category].forEach((emoji) => {
            const button = document.createElement("button");

            button.type = "button";
            button.className =
                "avatar-option" +
                (avatarInput.value === emoji ? " selected" : "");

            button.textContent = emoji;
            button.setAttribute("aria-label", "Pilih avatar " + emoji);
            button.setAttribute(
                "aria-pressed",
                String(avatarInput.value === emoji)
            );

            button.addEventListener("click", () => {
                avatarInput.value = emoji;
                avatarSelectionChanged = true;

                if (photoInput) {
                    photoInput.value = "";
                }

                avatarGrid.querySelectorAll(".avatar-option").forEach((item) => {
                    const selected = item === button;

                    item.classList.toggle("selected", selected);
                    item.setAttribute("aria-pressed", String(selected));
                });
            });

            avatarGrid.appendChild(button);
        });
    }

    // Membuka formulir edit profil.
    editButton.addEventListener("click", () => {
        if (!student) {
            message.textContent = "Silakan login terlebih dahulu.";
            return;
        }

        nameInput.value = student.name || "";
        emailInput.value = student.email || "";

        if (prodiInput) {
            prodiInput.value = student.prodi || "";
        }

        if (kelasInput) {
            kelasInput.value = student.kelas || "";
        }

        if (avatarInput) {
            avatarInput.value = student.avatar_icon || "🐱";
            avatarSelectionChanged = false;
            renderAvatarPicker("Hewan");
        }

        if (photoInput) {
            photoInput.value = "";
        }

        message.textContent = "";
        editForm.classList.add("open");
        nameInput.focus();
    });

    photoInput?.addEventListener("change", () => {
        if (photoInput.files?.length) {
            avatarSelectionChanged = false;
        }
    });

    // Membatalkan edit.
    cancelButton?.addEventListener("click", () => {
        editForm.classList.remove("open");
        message.textContent = "";
    });

    // Menyimpan perubahan profil.
    editForm.addEventListener("submit", async (event) => {
        event.preventDefault();

        if (!student) {
            message.textContent =
                "Sesi login tidak ditemukan. Silakan login kembali.";
            return;
        }

        const name = nameInput.value.trim();
        const email = emailInput.value.trim();
        const prodi = prodiInput?.value.trim() || "";
        const kelas = kelasInput?.value.trim() || "";

        if (!name) {
            message.textContent = "Nama lengkap wajib diisi.";
            nameInput.focus();
            return;
        }

        if (name.length > 100) {
            message.textContent = "Nama maksimal 100 karakter.";
            nameInput.focus();
            return;
        }

        if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
            message.textContent = "Format email tidak valid.";
            emailInput.focus();
            return;
        }

        if (prodi.length > 100) {
            message.textContent = "Program studi maksimal 100 karakter.";
            prodiInput?.focus();
            return;
        }

        if (kelas.length > 50) {
            message.textContent = "Kelas maksimal 50 karakter.";
            kelasInput?.focus();
            return;
        }

        saveButton.disabled = true;
        saveButton.textContent = "Menyimpan...";
        message.textContent = "";

        try {
            const result = await api("/api/profile", {
                method: "PATCH",
                body: JSON.stringify({
                    name,
                    email,
                    prodi,
                    kelas,
                    avatar_icon: avatarInput?.value || "🐱",
                    clear_avatar_photo: Boolean(
                        avatarSelectionChanged && !photoInput?.files?.length
                    )
                })
            });

            student = result.student;

            // Jika pengguna mengunggah foto baru.
            if (photoInput?.files?.length) {
                const formData = new FormData();

                formData.append("photo", photoInput.files[0]);

                const photoResult = await api("/api/profile/photo", {
                    method: "POST",
                    body: formData
                });

                student = photoResult.student;
            }

            if (typeof renderProfileAvatar === "function") {
                renderProfileAvatar(student);
            }

            // Memperbarui tampilan profil.
            if (nameDisplay) {
                nameDisplay.textContent = student.name || "";
            }

            if (detailName) {
                detailName.textContent = student.name || "";
            }

            if (emailDisplay) {
                emailDisplay.textContent = student.email || "Belum diisi";
            }

            if (detailEmail) {
                detailEmail.textContent = student.email || "Belum diisi";
            }

            if (prodiDisplay) {
                prodiDisplay.textContent = student.prodi || "Belum diisi";
            }

            if (kelasDisplay) {
                kelasDisplay.textContent = student.kelas || "Belum diisi";
            }

            const studentNameDisplay =
                document.getElementById("studentName");

            if (studentNameDisplay) {
                studentNameDisplay.textContent = student.name || "";
            }

            editForm.classList.remove("open");

            if (photoInput) {
                photoInput.value = "";
            }

            avatarSelectionChanged = false;

            message.textContent =
                result.message || "Profil berhasil diperbarui.";

            // Memperbarui leaderboard jika sedang ditampilkan.
            const leaderboardPanel =
                document.getElementById("leaderboardPanel");

            if (leaderboardPanel && !leaderboardPanel.hidden) {
                await loadLeaderboard();
            }

        } catch (error) {
            message.textContent =
                error.message || "Gagal menyimpan perubahan profil.";

        } finally {
            saveButton.disabled = false;
            saveButton.textContent = "Simpan";
        }
    });
})();

(() => {
  const panel = document.getElementById("leaderboardPanel");
  if (!panel || panel.dataset.initialized === "true") return;

  panel.dataset.initialized = "true";

  const filters = panel.querySelectorAll(".leaderboard-filter");

  filters.forEach(button => {
    button.addEventListener("click", () => {
      filters.forEach(item => item.classList.remove("active"));
      button.classList.add("active");
    });
  });
})();
