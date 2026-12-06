var pages = {
  student: "student.html",
  professor: "professor-admin.html",
  admin: "professor-admin.html"
};

var form = document.getElementById("loginForm");
var usernameInput = document.getElementById("username");
var passwordInput = document.getElementById("password");
var toggleBtn = document.getElementById("toggleBtn");
var loginBtn = document.getElementById("loginBtn");
var message = document.getElementById("message");

function goToPortal(role) {
  window.location.replace(pages[role]);
}

toggleBtn.addEventListener("click", function () {
  if (passwordInput.type === "password") {
    passwordInput.type = "text";
    toggleBtn.textContent = "Hide";
  } else {
    passwordInput.type = "password";
    toggleBtn.textContent = "Show";
  }
});

form.addEventListener("submit", function (event) {
  event.preventDefault();

  var username = usernameInput.value.trim();
  var password = passwordInput.value;

  if (username === "" || password === "") {
    message.textContent = "Please enter your username and password.";
    return;
  }

  loginBtn.disabled = true;
  message.textContent = "";

  fetch("/api/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username: username, password: password })
  })
    .then(function (response) {
      return response.json().then(function (data) {
        return { ok: response.ok, data: data };
      });
    })
    .then(function (result) {
      if (result.ok) {

        sessionStorage.setItem("session", JSON.stringify({
          token: result.data.token,
          role: result.data.role,
          name: result.data.name
        }));
        goToPortal(result.data.role);
      } else {
        message.textContent = result.data.error || "Login failed.";
        loginBtn.disabled = false;
      }
    })
    .catch(function () {
      message.textContent = "Cannot reach the server. Is server.py running?";
      loginBtn.disabled = false;
    });
});

try {
  var saved = JSON.parse(sessionStorage.getItem("session"));
  if (saved && saved.token && pages[saved.role]) {
    fetch("/api/me", { headers: { "Authorization": "Bearer " + saved.token } })
      .then(function (response) {
        if (response.ok) {
          goToPortal(saved.role);
        } else {
          sessionStorage.removeItem("session");
        }
      })
      .catch(function () {});
  }
} catch (e) {
  sessionStorage.removeItem("session");
}
