fetch("/api/visit", {
  method: "POST",
  headers: {"Content-Type": "application/json"},
  body: JSON.stringify({path: location.pathname})
}).catch(() => {});

function esc(s) {
  return String(s || "").replace(/[&<>"']/g, c => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;",
    '"': "&quot;", "'": "&#39;"
  }[c]));
}

async function loadCat(category) {
  const box = document.getElementById("cards");

  try {
    const items = await (await fetch("/api/content/" + category)).json();

    if (!items.length) {
      box.innerHTML = '<div class="empty">No content has been published here yet.</div>';
      return;
    }

    box.innerHTML = items.map(x => `
      <article class="card">
        ${x.cover ? `<img src="${esc(x.cover)}">` : ""}
        <div class="cardbody">
          <h3>${esc(x.title)}</h3>
          <p>${esc(x.summary)}</p>
          <div class="price">
            ${Number(x.price) > 0
              ? "₦" + Number(x.price).toLocaleString()
              : "Free"}
          </div>
          ${x.media_type === "video"
            ? `<video controls src="${esc(x.media)}" style="width:100%"></video>`
            : ""}
          ${x.media_type === "pdf" || x.media_type === "image"
            ? `<a class="btn" href="${esc(x.media)}" target="_blank">Open ${x.media_type}</a>`
            : ""}
          ${["course","ebook","book"].includes(category)
            ? `<button class="btn" onclick="orderItem('${esc(x.title)}',${Number(x.price)})">Order / Enquire</button>`
            : ""}
        </div>
      </article>
    `).join("");

  } catch (e) {
    box.innerHTML = '<div class="empty">Unable to load this section.</div>';
  }
}

async function orderItem(title, price) {
  const name = prompt("Full name");
  if (!name) return;

  const email = prompt("Email address");
  if (!email) return;

  const phone = prompt("Phone (optional)") || "";

  const result = await fetch("/api/orders", {
    method: "POST",
    headers: {"Content-Type": "application/json"},
    body: JSON.stringify({
      name, email, phone,
      item_title: title,
      amount: price
    })
  });

  const data = await result.json();
  alert(data.message || data.error);
}
