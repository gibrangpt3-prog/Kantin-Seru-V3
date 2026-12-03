```javascript
console.log("SELLER LOGIN JS BERJALAN");
const loginForm = document.getElementById("sellerLoginForm");
const loginButton = document.getElementById("loginButton");
const message = document.getElementById("message");

if (!loginForm || !loginButton || !message) {
  alert("Elemen login tidak ditemukan. Periksa seller-login.html.");
} else {
  loginForm.addEventListener("submit", async function (event) {
    event.preventDefault();

    const username = document.getElementById("username").value.trim();
    const password = document.getElementById("password").value;

    message.textContent = "Sedang memeriksa akun...";
    loginButton.disabled = true;
    loginButton.textContent = "Memeriksa akun...";

    try {
      const response = await fetch("/api/seller/login", {
        method: "POST",
        headers: {
          "Content-Type": "application/json"
        },
        credentials: "same-origin",
        body: JSON.stringify({ username, password })
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || "Login gagal.");
      }

      message.style.color = "green";
      message.textContent = "Login berhasil! Membuka dashboard...";

      window.location.href = "/seller-dashboard.html";
    } catch (error) {
      message.style.color = "#c62828";
      message.textContent =
        error.message || "Tidak dapat terhubung ke server.";

      loginButton.disabled = false;
      loginButton.textContent = "Masuk ke Dashboard";
    }
  });
}
```