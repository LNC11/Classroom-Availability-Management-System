/* Checks the login on every portal page, fills the header bar and has
   the api() helper for talking to the server.
   Usage: <script src="js/auth.js" data-allow="student"></script>
   (data-allow = roles that can open the page, separated by commas) */

var LOGIN_PAGE = "login-system.html";
var ROLE_PAGES = {
  student: "student.html",
  professor: "professor-admin.html",
  admin: "professor-admin.html"
};

var allowedRoles = document.currentScript.getAttribute("data-allow").split(",");
var Auth = { user: null };

function getSession() {
  try {
    return JSON.parse(sessionStorage.getItem("session"));
  } catch (e) {
    return null;
  }
}

function goToLogin() {
  sessionStorage.removeItem("session");
  window.location.replace(LOGIN_PAGE);
}

// quick check using the saved session (the server checks the token again in api())
function checkAccess() {
  var user = getSession();

  if (!user || !user.token || !ROLE_PAGES[user.role]) {
    goToLogin();
    return null;
  }
  // logged in but opened the wrong page -> send to their own page
  if (allowedRoles.indexOf(user.role) === -1) {
    window.location.replace(ROLE_PAGES[user.role]);
    return null;
  }
  return user;
}

Auth.user = checkAccess();

/* Sends a request to the server with the token.
   Returns a promise of { ok, status, data }. */
function api(method, url, body) {
  var headers = {};
  var user = getSession();
  if (user && user.token) {
    headers["Authorization"] = "Bearer " + user.token;
  }
  if (body) {
    headers["Content-Type"] = "application/json";
  }

  return fetch(url, {
    method: method,
    headers: headers,
    body: body ? JSON.stringify(body) : undefined
  }).then(function (response) {
    return response.json().catch(function () { return {}; }).then(function (data) {
      // token expired or not valid -> back to login
      if (response.status === 401) {
        goToLogin();
      }
      return { ok: response.ok, status: response.status, data: data };
    });
  });
}

// run the check again if the page comes back from the back button
window.addEventListener("pageshow", function (event) {
  if (event.persisted) {
    checkAccess();
  }
});

document.addEventListener("DOMContentLoaded", function () {
  var bar = document.getElementById("userBar");
  if (!bar || !Auth.user) return;

  var roleName = Auth.user.role.charAt(0).toUpperCase() + Auth.user.role.slice(1);

  var nameSpan = document.createElement("span");
  nameSpan.textContent = Auth.user.name;

  var roleSpan = document.createElement("span");
  roleSpan.className = "role-badge";
  roleSpan.textContent = roleName;

  var logoutBtn = document.createElement("button");
  logoutBtn.type = "button";
  logoutBtn.className = "logout-btn";
  logoutBtn.textContent = "Sign out";
  logoutBtn.addEventListener("click", function () {
    // tell the server to delete the session, then go back to login
    api("POST", "/api/logout").then(goToLogin, goToLogin);
  });

  bar.appendChild(nameSpan);
  bar.appendChild(roleSpan);
  bar.appendChild(logoutBtn);
});
