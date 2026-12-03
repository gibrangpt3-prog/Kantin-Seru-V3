
/* MENAMPILKAN DATA PROFIL PENGGUNA */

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
        renderAvatarFallback(
          container,
          profile.avatar_icon || "user-round"
        );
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
  setText(
    "profileNim",
    student.nim ? `NIM ${student.nim}` : "NIM belum diisi"
  );
  setText("profileDetailNim", student.nim);
  setText("profileStudy", student.prodi);
  setText("profileClass", student.kelas);
  setText("profileEmail", student.email || "Belum diisi");
  setText("profileDetailEmail", student.email || "Belum diisi");
}
