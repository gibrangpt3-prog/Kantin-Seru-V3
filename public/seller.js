
const tenantSelect = document.getElementById("tenantSelect");
const soundState = document.getElementById("soundState");
const refreshButton = document.getElementById("refresh");
const ordersContainer = document.getElementById("orders");
const newCount = document.getElementById("newCount");
const readyCount = document.getElementById("readyCount");
const returnCount = document.getElementById("returnCount");

const POLLING_INTERVAL = 5000;
const sound = new Audio("/sounds/sound-kantin.mp3");
sound.preload = "auto";

let previousOrderIds = null;
let previousOrderStatuses = new Map();
let soundUnlocked = false;
let pendingNotification = false;
// Interaksi pertama di dashboard membuka izin audio.
// Tidak membutuhkan tombol khusus.
document.addEventListener("pointerdown", async () => {
  soundUnlocked = true;

  if (pendingNotification) {
    pendingNotification = false;
    await playSellerNotification();
  }
}, { once: true });

async function playSellerNotification() {
  if (!soundUnlocked) {
    pendingNotification = true;
    return;
  }

  try {
    sound.pause();
    sound.currentTime = 0;
    await sound.play();
  } catch (error) {
    console.error("Audio notifikasi gagal:", error);
    pendingNotification = true;
  }
}

const enableSellerSoundButton = document.createElement("button");
enableSellerSoundButton.type = "button";
enableSellerSoundButton.textContent = "Aktifkan Suara Notifikasi";

enableSellerSoundButton.style.cssText =
  "padding:10px 14px;margin:8px 0;cursor:pointer;";

const soundControlTarget =
  soundState || refreshButton;

if (soundControlTarget) {
  soundControlTarget.insertAdjacentElement(
    "afterend",
    enableSellerSoundButton
  );
}

enableSellerSoundButton.addEventListener("click", async () => {
  try {
    sound.currentTime = 0;
    await sound.play();

    sellerSoundEnabled = true;
    enableSellerSoundButton.textContent = "Suara Notifikasi Aktif";

    if (soundState) {
      soundState.textContent = "Suara notifikasi aktif.";
    }
  } catch (error) {
    console.error("Gagal mengaktifkan suara penjual:", error);

    if (soundState) {
      soundState.textContent =
        "Suara gagal diputar. Periksa file MP3 dan volume browser.";
    }
  }
});

let adminKey = sessionStorage.getItem("kantinAdminKey") || "";
let isLoading = false;
let currentOrders = [];

async function api(url, options = {}) {
  const response = await fetch(url, {
    ...options,
    headers: {
      ...(options.body ? { "Content-Type": "application/json" } : {}),
      "x-admin-key": adminKey,
      ...(options.headers || {})
    }
  });

  const data = await response.json().catch(() => ({}));

  if (response.status === 401) {
    sessionStorage.removeItem("kantinAdminKey");
    adminKey = "";
    throw new Error("Kunci admin tidak valid. Muat ulang halaman dan masukkan kunci yang benar.");
  }

  if (!response.ok) {
    throw new Error(data.error || "Permintaan gagal.");
  }

  return data;
}

function escapeHTML(value) {
  return String(value ?? "").replace(/[&<>"']/g, (char) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  })[char]);
}

function rupiah(value) {
  return new Intl.NumberFormat("id-ID", {
    style: "currency",
    currency: "IDR",
    maximumFractionDigits: 0
  }).format(Number(value) || 0);
}

function showToast(message) {
  const toast = document.getElementById("toast");
  if (!toast) return;

  toast.textContent = message;
  toast.classList.remove("hidden");

  setTimeout(() => toast.classList.add("hidden"), 3500);
}
async function playNewOrderSound() {
  if (!sellerSoundEnabled) {
    showToast(
      "Ada pesanan baru! Klik Aktifkan Suara Notifikasi."
    );
    return;
  }

  try {
    sound.currentTime = 0;
    await sound.play();
  } catch (error) {
    console.warn("Suara notifikasi gagal diputar:", error);
  }
}
async function playNewOrderSound() {
  try {
    sound.pause();
    sound.currentTime = 0;
    await sound.play();
  } catch (error) {
    console.warn(
      "Suara notifikasi penjual tidak dapat diputar:",
      error
    );

    showToast(
      "Ada pesanan baru! Suara diblokir browser atau gagal diputar."
    );
  }
}

async function loadTenants() {
  const response = await fetch("/api/tenants");

  if (!response.ok) {
    throw new Error("Gagal mengambil daftar tenant.");
  }

  const tenants = await response.json();

  tenantSelect.innerHTML = tenants.map((tenant) => `
    <option value="${tenant.id}">
      ${escapeHTML(tenant.name)}
    </option>
  `).join("");

  if (!tenants.length) {
    tenantSelect.innerHTML = '<option value="">Tenant tidak tersedia</option>';
  }
}

function renderOrders() {
  const selectedTenant = String(tenantSelect.value);

  const orders = currentOrders.filter(
    (order) => String(order.tenant_id) === selectedTenant
  );

  newCount.textContent = orders.filter(
    (order) => order.status === "menunggu"
  ).length;

  readyCount.textContent = orders.filter(
    (order) => order.status === "siap"
  ).length;

  returnCount.textContent = orders.filter(
    (order) =>
      order.equipment === "kantin" &&
      order.return_status === "menunggu"
  ).length;

  if (!orders.length) {
    ordersContainer.innerHTML = "<p>Belum ada pesanan untuk tenant ini.</p>";
    return;
  }

  ordersContainer.innerHTML = orders.map((order) => {
    const status = String(order.status || "").toLowerCase();

    let action = "";

    
if (status === "menunggu") {
  if (order.equipment === "sendiri") {
    action = `
      <button type="button" class="btn"
        data-action="deliver"
        data-id="${order.id}"
        style="display:inline-block;width:auto;min-width:160px;padding:10px 16px;color:white;font-size:14px;line-height:1.4;cursor:pointer;">
        Acc Wadah Pribadi
      </button>
    `;
  } else {
    action = `
      <button type="button" class="btn"
        data-action="preparing"
        data-id="${order.id}"
        style="display:inline-block;width:auto;min-width:180px;padding:10px 16px;color:white;font-size:14px;line-height:1.4;cursor:pointer;">
        Menyiapkan Pesanan
      </button>
    `;
  }
}

if (status === "menyiapkan") {
  action = `
    <button type="button" class="btn"
      data-action="ready"
      data-id="${order.id}"
      style="display:inline-block;width:auto;min-width:140px;padding:10px 16px;color:white;font-size:14px;line-height:1.4;cursor:pointer;">
      Pesanan Siap
    </button>
  `;
}
    let returnAction = "";

    if (
      order.equipment === "kantin" &&
      order.return_status === "menunggu" &&
      order.return_id
    ) {
      returnAction = `
        <div class="row">
          <button class="btn" data-action="approve-return"
            data-id="${order.return_id}">Setujui pengembalian</button>
          <button class="btn light" data-action="reject-return"
            data-id="${order.return_id}">Tolak pengembalian</button>
        </div>
      `;
    }

    return `
      <article class="panel" style="margin-top:12px">
        <div class="row">
          <div>
            <h3>Pesanan #${order.id}</h3>
            <p>${escapeHTML(order.student_name)} · NIM:
              ${escapeHTML(order.nim)}</p>
          </div>
          <strong>${escapeHTML(status)}</strong>
        </div>

        <p>Total: ${rupiah(order.total)}</p>
        <p>Wadah: ${
          order.equipment === "kantin" ? "Wadah kantin" : "Wadah pribadi"
        }</p>
        <p>Waktu: ${escapeHTML(order.created_at)}</p>

        ${action}
        ${returnAction}
      </article>
    `;
  }).join("");
}

async function loadOrders() {
  if (isLoading) return;
  isLoading = true;

  try {
    const orders = await api("/api/admin/orders");
    const selectedTenant = String(tenantSelect.value);

    const currentIds = new Set(
      orders.map(order => String(order.id))
    );

    const currentStatuses = new Map(
      orders.map(order => [
        String(order.id),
        String(order.status || "").toLowerCase()
      ])
    );

    // Pengambilan pertama hanya menjadi data awal.
    if (previousOrderIds !== null) {
      let notificationMessage = "";

      for (const order of orders) {
        if (String(order.tenant_id) !== selectedTenant) {
          continue;
        }

        const id = String(order.id);
        const status = String(order.status || "").toLowerCase();

        // 1. Pesanan baru masuk.
        if (!previousOrderIds.has(id)) {
          notificationMessage = "Ada pesanan baru masuk!";
          break;
        }

        // 2. Status pesanan berubah menjadi siap/selesai.
        const oldStatus = previousOrderStatuses.get(id);

        const isCompleted =
          status === "siap" || status === "selesai";

        if (
          oldStatus !== undefined &&
          oldStatus !== status &&
          isCompleted
        ) {
          notificationMessage =
            `Pesanan #${order.id} berubah menjadi ${status}!`;
          break;
        }
      }

      if (notificationMessage) {
        showToast(notificationMessage);
        await playSellerNotification();
      }
    }

    previousOrderIds = currentIds;
    previousOrderStatuses = currentStatuses;
    currentOrders = orders;

    renderOrders();
  } catch (error) {
    console.error("Gagal memuat pesanan:", error);
    showToast(error.message);
  } finally {
    isLoading = false;
  }
}

ordersContainer.addEventListener("click", async (event) => {
  const button = event.target.closest("button[data-action]");
  if (!button) return;

  showToast("Klik terdeteksi. Mengirim permintaan ke server...");

  event.preventDefault();

  const action = button.dataset.action;
  const id = button.dataset.id;

  const endpoints = {
    preparing: `/api/admin/orders/${id}/preparing`,
    ready: `/api/admin/orders/${id}/ready`,
    deliver: `/api/admin/orders/${id}/deliver`,
    "approve-return": `/api/admin/returns/${id}/review`,
    "reject-return": `/api/admin/returns/${id}/review`
  };

  const url = endpoints[action];
  if (!url) {
    showToast("Aksi tombol tidak dikenali: " + action);
    return;
  }

  let body;

  if (action === "approve-return") {
    body = { decision: "approve" };
  } else if (action === "reject-return") {
    body = { decision: "reject" };
  }

  button.disabled = true;
  showToast("Memproses pesanan #" + id + "...");

  try {
    const result = await api(url, {
      method: "POST",
      ...(body ? { body: JSON.stringify(body) } : {})
    });

    showToast(result.message || "Pesanan berhasil diproses.");

    // Ambil ulang data agar status terbaru ditampilkan.
    const orders = await api("/api/admin/orders");
    currentOrders = orders;
    renderOrders();
    } catch (error) {
    alert("GAGAL: " + error.message);
  }
});

tenantSelect.addEventListener("change", renderOrders);
refreshButton.addEventListener("click", loadOrders);

async function startDashboard() {
  try {
    if (!adminKey) {
      adminKey = prompt("Masukkan kunci admin KantinHijau:");

      if (!adminKey) {
        soundState.textContent =
          "Kunci admin diperlukan untuk memuat pesanan.";
        return;
      }

      sessionStorage.setItem("kantinAdminKey", adminKey);
    }

    await loadTenants();
    await loadOrders();

    setInterval(loadOrders, POLLING_INTERVAL);
  } catch (error) {
    console.error(error);
    showToast(error.message);
  }
}

startDashboard();
