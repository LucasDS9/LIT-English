/* Páginas em branco (Meu perfil / Configurações): só garantem login,
   preenchem o nome no topo e ligam o botão Sair. Conteúdo vem depois. */
(async function () {
  if (!Auth.isLoggedIn()) {
    window.location.href = Auth.loginRedirectUrl();
    return;
  }
  let user;
  try {
    user = await fetchCurrentUser();
  } catch (err) {
    const redirectUrl = Auth.loginRedirectUrl();
    Auth.clear();
    window.location.href = redirectUrl;
    return;
  }
  const isTeacher = user.role === "professor";
  document.getElementById("role-label").textContent = isTeacher ? "PROFESSOR" : "ALUNO";
  document.getElementById("student-name").textContent = user.name;
  document.getElementById("nav-home").href = isTeacher ? "professor.html" : "home.html";
})();

document.getElementById("logout-btn").addEventListener("click", () => {
  if (window.confirm("Deseja sair da sua conta?")) Auth.logout();
});
