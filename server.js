require("dotenv").config();

const express = require("express");
const session = require("express-session");
const PgSession = require("connect-pg-simple")(session);
const { Pool } = require("pg");
const bcrypt = require("bcryptjs");
const helmet = require("helmet");
const multer = require("multer");
const cloudinary = require("cloudinary").v2;
const path = require("path");

const app = express();

const db = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.DATABASE_URL?.includes("localhost")
    ? false
    : { rejectUnauthorized: false }
});

cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key: process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET
});

app.use(helmet({ contentSecurityPolicy: false }));
app.use(express.json({ limit: "2mb" }));

app.use(session({
  store: new PgSession({
    pool: db,
    createTableIfMissing: true
  }),
  secret: process.env.SESSION_SECRET,
  resave: false,
  saveUninitialized: false,
  cookie: {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    maxAge: 28800000
  }
}));

app.use(express.static(path.join(__dirname, "public")));

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 100 * 1024 * 1024 }
});

const isAdmin = (req, res, next) => {
  if (req.session.admin) return next();
  res.status(401).json({ error: "Admin login required" });
};

async function init() {
  await db.query(`
    CREATE TABLE IF NOT EXISTS admins (
      id SERIAL PRIMARY KEY,
      username TEXT UNIQUE,
      password_hash TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS content (
      id SERIAL PRIMARY KEY,
      category TEXT NOT NULL,
      title TEXT NOT NULL,
      summary TEXT DEFAULT '',
      body TEXT DEFAULT '',
      price NUMERIC DEFAULT 0,
      cover TEXT DEFAULT '',
      media TEXT DEFAULT '',
      media_type TEXT DEFAULT '',
      published BOOLEAN DEFAULT TRUE,
      featured BOOLEAN DEFAULT FALSE,
      created_at TIMESTAMPTZ DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS orders (
      id SERIAL PRIMARY KEY,
      name TEXT,
      email TEXT,
      phone TEXT,
      item_title TEXT,
      amount NUMERIC DEFAULT 0,
      status TEXT DEFAULT 'pending',
      created_at TIMESTAMPTZ DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS visits (
      id BIGSERIAL PRIMARY KEY,
      path TEXT,
      created_at TIMESTAMPTZ DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );
  `);

  if (process.env.ADMIN_USERNAME && process.env.ADMIN_PASSWORD) {
    const hash = await bcrypt.hash(process.env.ADMIN_PASSWORD, 12);

    await db.query(
      `INSERT INTO admins(username,password_hash)
       VALUES($1,$2)
       ON CONFLICT(username) DO NOTHING`,
      [process.env.ADMIN_USERNAME, hash]
    );
  }
}

app.get("/api/health", (req, res) => {
  res.json({ ok: true, app: "AREWA SMART HUB" });
});

app.post("/api/visit", async (req, res) => {
  try {
    await db.query(
      "INSERT INTO visits(path) VALUES($1)",
      [String(req.body.path || "/").slice(0, 200)]
    );
  } catch (e) {}

  res.json({ ok: true });
});

app.get("/api/content/:cat", async (req, res) => {
  const categories = [
    "course", "ebook", "book",
    "quiz", "article", "video"
  ];

  if (!categories.includes(req.params.cat)) {
    return res.status(404).json([]);
  }

  const result = await db.query(
    `SELECT * FROM content
     WHERE category=$1 AND published=TRUE
     ORDER BY featured DESC, created_at DESC`,
    [req.params.cat]
  );

  res.json(result.rows);
});

app.post("/api/admin/login", async (req, res) => {
  try {
    const result = await db.query(
      "SELECT * FROM admins WHERE username=$1",
      [req.body.username || ""]
    );

    if (
      !result.rowCount ||
      !await bcrypt.compare(
        req.body.password || "",
        result.rows[0].password_hash
      )
    ) {
      return res.status(401).json({
        error: "Incorrect login"
      });
    }

    req.session.admin = {
      username: result.rows[0].username
    };

    res.json({ ok: true });
  } catch (e) {
    res.status(500).json({
      error: "Database not ready"
    });
  }
});

app.get("/api/admin/me", isAdmin, (req, res) => {
  res.json(req.session.admin);
});

app.post("/api/admin/logout", isAdmin, (req, res) => {
  req.session.destroy(() => res.json({ ok: true }));
});

app.get("/api/admin/content", isAdmin, async (req, res) => {
  const result = await db.query(
    "SELECT * FROM content ORDER BY created_at DESC"
  );

  res.json(result.rows);
});

app.post(
  "/api/admin/upload",
  isAdmin,
  upload.single("file"),
  async (req, res) => {
    try {
      if (!req.file) {
        return res.status(400).json({
          error: "Choose a file"
        });
      }

      const configured =
        process.env.CLOUDINARY_CLOUD_NAME &&
        process.env.CLOUDINARY_API_KEY &&
        process.env.CLOUDINARY_API_SECRET;

      if (!configured) {
        return res.status(503).json({
          error: "Cloudinary credentials missing"
        });
      }

      const type = req.file.mimetype.startsWith("video/")
        ? "video"
        : req.file.mimetype === "application/pdf"
        ? "raw"
        : "image";

      const result = await new Promise((resolve, reject) => {
        const stream = cloudinary.uploader.upload_stream(
          {
            resource_type: type,
            folder: "arewa-smart-hub"
          },
          (error, uploaded) => {
            if (error) reject(error);
            else resolve(uploaded);
          }
        );

        stream.end(req.file.buffer);
      });

      res.json({
        url: result.secure_url,
        type
      });

    } catch (error) {
      res.status(500).json({
        error: "Upload failed"
      });
    }
  }
);

app.post("/api/admin/content", isAdmin, async (req, res) => {
  const x = req.body;

  const categories = [
    "course", "ebook", "book",
    "quiz", "article", "video"
  ];

  if (!x.title || !categories.includes(x.category)) {
    return res.status(400).json({
      error: "Title and category required"
    });
  }

  const result = await db.query(
    `INSERT INTO content
    (category,title,summary,body,price,cover,media,
     media_type,published,featured)
    VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
    RETURNING *`,
    [
      x.category,
      x.title,
      x.summary || "",
      x.body || "",
      Number(x.price) || 0,
      x.cover || "",
      x.media || "",
      x.media_type || "",
      x.published !== false,
      !!x.featured
    ]
  );

  res.json(result.rows[0]);
});

app.delete("/api/admin/content/:id", isAdmin, async (req, res) => {
  await db.query(
    "DELETE FROM content WHERE id=$1",
    [req.params.id]
  );

  res.json({ ok: true });
});

app.post("/api/orders", async (req, res) => {
  const x = req.body;

  if (!x.name || !x.email || !x.item_title) {
    return res.status(400).json({
      error: "Name, email and item required"
    });
  }

  const result = await db.query(
    `INSERT INTO orders(name,email,phone,item_title,amount)
     VALUES($1,$2,$3,$4,$5) RETURNING id`,
    [
      x.name,
      x.email,
      x.phone || "",
      x.item_title,
      Number(x.amount) || 0
    ]
  );

  res.json({
    ok: true,
    message: "Order request received. Admin will contact you.",
    id: result.rows[0].id
  });
});

app.get("/api/admin/orders", isAdmin, async (req, res) => {
  const result = await db.query(
    "SELECT * FROM orders ORDER BY created_at DESC"
  );

  res.json(result.rows);
});

app.get("/api/admin/analytics", isAdmin, async (req, res) => {
  const today = await db.query(
    "SELECT COUNT(*)::int n FROM visits WHERE created_at >= CURRENT_DATE"
  );

  const week = await db.query(
    "SELECT COUNT(*)::int n FROM visits WHERE created_at >= NOW()-INTERVAL '7 days'"
  );

  const month = await db.query(
    "SELECT COUNT(*)::int n FROM visits WHERE created_at >= NOW()-INTERVAL '30 days'"
  );

  const top = await db.query(
    `SELECT path,COUNT(*)::int views
     FROM visits GROUP BY path
     ORDER BY views DESC LIMIT 10`
  );

  res.json({
    today: today.rows[0].n,
    week: week.rows[0].n,
    month: month.rows[0].n,
    top: top.rows
  });
});

app.get("/api/admin/settings", isAdmin, async (req, res) => {
  const result = await db.query("SELECT * FROM settings");
  res.json(result.rows);
});

app.put("/api/admin/settings", isAdmin, async (req, res) => {
  await db.query(
    `INSERT INTO settings(key,value)
     VALUES($1,$2)
     ON CONFLICT(key)
     DO UPDATE SET value=EXCLUDED.value`,
    [req.body.key, String(req.body.value || "")]
  );

  res.json({ ok: true });
});

app.get("*", (req, res) => {
  res.sendFile(path.join(__dirname, "public", "index.html"));
});

const PORT = process.env.PORT || 10000;

init().then(() => {
  app.listen(PORT, () => {
    console.log("AREWA SMART HUB running on " + PORT);
  });
}).catch(error => {
  console.error(error);
  process.exit(1);
});
