const registrationForm = document.querySelector("#registration-form");
const registrationMessage = document.querySelector("#registration-message");
const registrationButton = registrationForm.querySelector("button[type=submit]");

async function request(path, options) {
  const response = await fetch(path, {
    ...options,
    credentials: "same-origin",
    headers: { "Content-Type": "application/json", ...(options && options.headers) },
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || "Something went wrong.");
  return result;
}

function showMessage(text, isError) {
  registrationMessage.textContent = text;
  registrationMessage.classList.toggle("message-error", isError);
  registrationMessage.classList.toggle("registration-success", !isError);
}

registrationForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const data = new FormData(registrationForm);
  const password = data.get("password");
  if (password !== data.get("confirmPassword")) {
    showMessage("The passwords do not match.", true);
    return;
  }

  registrationButton.disabled = true;
  try {
    await request("/api/auth/register", {
      method: "POST",
      body: JSON.stringify({
        name: data.get("name"),
        email: data.get("email"),
        password,
      }),
    });
    showMessage("Account created. Redirecting you to sign in…", false);
    window.location.replace("/?registered=1");
  } catch (error) {
    showMessage(error.message, true);
    registrationButton.disabled = false;
  }
});
