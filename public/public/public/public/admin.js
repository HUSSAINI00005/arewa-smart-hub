async function api(url, options = {}) {
  const headers = {
    ...(options.body instanceof FormData
      ? {}
      : {"Content-Type": "application/json"}),
    ...(options.headers || {})
  };

  const response = await fetch(url, {
    ...options,
    headers
  });

  const data = await response.json().catch(() => ({}));

  if (!response.ok) {
    throw Error(data.error || "Request failed");
  }

  return data;
}

async function doLogin() {
  try {
    await api("/api/admin/login", {
      method: "POST",
      body: JSON.stringify({
        username: username.value,
        password: password.value
      })
    });

    login.classList.add("hidden");
    dashboard.classList.remove("hidden");
    stats();

  } catch (e) {
    loginmsg.textContent = e.message;
  }
}

async function checkLogin() {
  try {
    await api("/api/admin/me");
    login.classList.add("hidden");
    dashboard.classList.remove("hidden");
    stats();
  } catch (e) {}
}

function showTab(id, button) {
  ["analytics","upload","manage","orders","settings"]
    .forEach(x => document.getElementById(x)
      .classList.toggle("hidden", x !== id));

  document.querySelectorAll(".tabs button")
    .forEach(x => x.classList.remove("active"));

  button.classList.add("active");
}

async function uploadFile(file) {
  if (!file) return "";

  const form = new FormData();
  form.append("file", file);

  const result = await api("/api/admin/upload", {
    method: "POST",
    body: form
  });

  return result.url;
}

async function publish() {
  pubmsg.textContent = "Uploading...";

  try {
    const cover = await uploadFile(coverfile.files[0]);
    const mediaFile = mediafile.files[0];
    const media = await uploadFile(mediaFile);

    const type = mediaFile
      ? mediaFile.type === "application/pdf"
        ? "pdf"
        : mediaFile.type.startsWith("video/")
          ? "video"
          : "image"
      : "";

    await api("/api/admin/content", {
      method: "POST",
      body: JSON.stringify({
        category: category.value,
        title: title.value,
        summary: summary.value,
        body: body.value,
        price: price.value,
        cover,
        media,
        media_type: type,
        featured: featured.checked,
        published: published.checked
      })
    });

    pubmsg.textContent = "Published successfully.";

  } catch (e) {
    pubmsg.textContent = e.message;
  }
}

async function stats() {
  try {
    const a = await api("/api/admin/analytics");

    today.textContent = a.today;
    week.textContent = a.week;
    month.textContent = a.month;

    top.innerHTML = `
      <table>
      <tr><th>Page</th><th>Views</th></tr>
      ${a.top.map(x => `
        <tr><td>${x.path}</td><td>${x.views}</td></tr>
      `).join("")}
      </table>
    `;

  } catch (e) {}
}

async function items() {
  const data = await api("/api/admin/content");

  itemlist.innerHTML = `
    <table>
    <tr><th>Category</th><th>Title</th><th>Price</th><th>Action</th></tr>
    ${data.map(x => `
      <tr>
        <td>${x.category}</td>
        <td>${x.title}</td>
        <td>₦${Number(x.price).toLocaleString()}</td>
        <td><button onclick="deleteItem(${x.id})">Delete</button></td>
      </tr>
    `).join("")}
    </table>
  `;
}

async function deleteItem(id) {
  if (!confirm("Delete this content?")) return;

  await api("/api/admin/content/" + id, {
    method: "DELETE"
  });

  items();
}

async function orders() {
  const data = await api("/api/admin/orders");

  orderlist.innerHTML = `
    <table>
    <tr><th>Customer</th><th>Item</th><th>Amount</th><th>Status</th></tr>
    ${data.map(x => `
      <tr>
        <td>${x.name}<br>${x.email}</td>
        <td>${x.item_title}</td>
        <td>₦${Number(x.amount).toLocaleString()}</td>
        <td>${x.status}</td>
      </tr>
    `).join("")}
    </table>
  `;
}

async function settings() {
  const data = await api("/api/admin/settings");

  data.forEach(x => {
    const el = document.getElementById(x.key);
    if (el) el.value = x.value;
  });
}

async function saveSettings() {
  try {
    for (const key of ["announcement","contact_email"]) {
      await api("/api/admin/settings", {
        method: "PUT",
        body: JSON.stringify({
          key,
          value: document.getElementById(key).value
        })
      });
    }

    setmsg.textContent = "Settings saved.";

  } catch (e) {
    setmsg.textContent = e.message;
  }
}

checkLogin();
