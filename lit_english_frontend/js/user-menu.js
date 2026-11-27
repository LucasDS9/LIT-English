/* ==========================================================================
   LIT English — user-menu.js
   Menu do usuário no topo (somente celular, <= 860px): transforma o nome do
   aluno/professor (.aluno-badge) num botão que abre um menu suspenso com
   "Meu perfil", "Configurações" e "Sair". No PC o badge continua só texto.
   "Sair" reaproveita o #logout-btn de cada página (que já tem a lógica de
   logout/confirmação), que fica escondido no celular.
   ========================================================================== */
(function () {
  const badge = document.querySelector(".aluno-badge");
  if (!badge) return;

  const mobileQuery = window.matchMedia("(max-width: 860px)");

  const icons = {
    profile:
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="8" r="4"/><path d="M4.5 20.5c.8-3.6 3.8-5.5 7.5-5.5s6.7 1.9 7.5 5.5"/></svg>',
    settings:
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="3.2"/><path d="M19.4 13.5a1.7 1.7 0 0 0 .35 1.9l.06.06a2 2 0 1 1-2.9 2.8l-.06-.07a1.7 1.7 0 0 0-1.9-.35 1.7 1.7 0 0 0-1 1.55V19.5a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.55 1.7 1.7 0 0 0-1.9.35l-.06.07a2 2 0 1 1-2.9-2.8l.06-.06a1.7 1.7 0 0 0 .35-1.9 1.7 1.7 0 0 0-1.55-1H4.5a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.55-1.1 1.7 1.7 0 0 0-.35-1.9l-.06-.06a2 2 0 1 1 2.9-2.8l.06.06a1.7 1.7 0 0 0 1.9.35h.1a1.7 1.7 0 0 0 1-1.55V4.5a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.55h.1a1.7 1.7 0 0 0 1.9-.35l.06-.06a2 2 0 1 1 2.9 2.8l-.06.06a1.7 1.7 0 0 0-.35 1.9v.1a1.7 1.7 0 0 0 1.55 1h.1a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.55 1Z"/></svg>',
    logout:
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 19.5H6a2 2 0 0 1-2-2v-11a2 2 0 0 1 2-2h3"/><path d="M16 16.5l4.5-4.5-4.5-4.5"/><path d="M20.5 12H10"/></svg>',
  };

  // Chevron ao lado do nome (visível só no celular, via CSS).
  const chevron = document.createElement("span");
  chevron.className = "user-menu-chevron";
  chevron.setAttribute("aria-hidden", "true");
  chevron.innerHTML =
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="m6 9 6 6 6-6"/></svg>';
  badge.appendChild(chevron);

  const menu = document.createElement("div");
  menu.className = "user-menu";
  menu.id = "user-menu";
  menu.setAttribute("role", "menu");
  menu.hidden = true;
  menu.innerHTML = `
    <a class="user-menu-item" href="perfil.html" role="menuitem">${icons.profile}<span>Meu perfil</span></a>
    <a class="user-menu-item" href="configuracoes.html" role="menuitem">${icons.settings}<span>Configurações</span></a>
    <button type="button" class="user-menu-item" id="user-menu-logout" role="menuitem">${icons.logout}<span>Sair</span></button>
  `;
  badge.appendChild(menu);

  function setOpen(open) {
    if (open && !mobileQuery.matches) return;
    menu.hidden = !open;
    badge.classList.toggle("is-open", open);
    badge.setAttribute("aria-expanded", String(open));
  }

  function applyMode() {
    if (mobileQuery.matches) {
      badge.setAttribute("role", "button");
      badge.setAttribute("tabindex", "0");
      badge.setAttribute("aria-haspopup", "menu");
      badge.setAttribute("aria-controls", "user-menu");
      badge.setAttribute("aria-expanded", "false");
    } else {
      ["role", "tabindex", "aria-haspopup", "aria-controls", "aria-expanded"].forEach((a) =>
        badge.removeAttribute(a)
      );
      setOpen(false);
    }
  }
  applyMode();
  mobileQuery.addEventListener("change", applyMode);

  badge.addEventListener("click", (e) => {
    if (!mobileQuery.matches) return;
    if (menu.contains(e.target)) return; // cliques dentro do menu não alternam
    setOpen(menu.hidden);
  });

  badge.addEventListener("keydown", (e) => {
    if (!mobileQuery.matches || e.target !== badge) return;
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      setOpen(menu.hidden);
    }
  });

  document.addEventListener("click", (e) => {
    if (!menu.hidden && !badge.contains(e.target)) setOpen(false);
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !menu.hidden) {
      setOpen(false);
      badge.focus();
    }
  });

  menu.querySelector("#user-menu-logout").addEventListener("click", () => {
    setOpen(false);
    const logoutBtn = document.getElementById("logout-btn");
    if (logoutBtn) logoutBtn.click();
  });
})();
