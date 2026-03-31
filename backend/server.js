import express from "express";
import cors from "cors";
import sqlite3 from "sqlite3";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const port = Number(process.env.PORT || 4000);
const dbPath = process.env.DB_PATH || path.join(__dirname, "..", "data", "clinic-calendar.db");

const defaultUsers = [
  { username: "admin", password: "123456", name: "Quan tri he thong", role: "admin" },
  { username: "ha.le", password: "123456", name: "Le Thu Ha", role: "hr" },
  { username: "long.nguyen", password: "123456", name: "Nguyen Van Long", role: "sale" },
  { username: "chau.tran", password: "123456", name: "Tran Minh Chau", role: "sale" },
  { username: "hai.van", password: "123456", name: "Van Truong Hai", role: "manager" },
];

const doctorOptions = ["BS. Hanh", "BS. Minh", "BS. Tuan", "BS. Hoa", "BS. Nam"];

fs.mkdirSync(path.dirname(dbPath), { recursive: true });
const db = new sqlite3.Database(dbPath);

app.use(cors());
app.use(express.json());

function pad(value) {
  return String(value).padStart(2, "0");
}

function formatDateKey(date) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function monthBounds(month) {
  const [year, monthIndex] = month.split("-").map(Number);
  const start = `${year}-${pad(monthIndex)}-01`;
  const endDate = new Date(year, monthIndex, 0);
  const end = `${year}-${pad(monthIndex)}-${pad(endDate.getDate())}`;
  return { start, end };
}

function run(sql, params = []) {
  return new Promise((resolve, reject) => {
    db.run(sql, params, function onRun(error) {
      if (error) reject(error);
      else resolve(this);
    });
  });
}

function all(sql, params = []) {
  return new Promise((resolve, reject) => {
    db.all(sql, params, (error, rows) => {
      if (error) reject(error);
      else resolve(rows);
    });
  });
}

function get(sql, params = []) {
  return new Promise((resolve, reject) => {
    db.get(sql, params, (error, row) => {
      if (error) reject(error);
      else resolve(row);
    });
  });
}

async function ensureColumn(tableName, columnName, definition) {
  const columns = await all(`PRAGMA table_info(${tableName})`);
  if (!columns.some((column) => column.name === columnName)) {
    await run(`ALTER TABLE ${tableName} ADD COLUMN ${columnName} ${definition}`);
  }
}

function buildEntryKey() {
  return `entry_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

async function getUsers({ includePassword = false } = {}) {
  const rows = await all(
    `
      SELECT id, username, full_name, role, password
      FROM users
      ORDER BY id
    `,
  );

  return rows.map((row) => {
    const user = {
      id: row.id,
      username: row.username,
      name: row.full_name,
      role: row.role,
    };
    if (includePassword) user.password = row.password;
    return user;
  });
}

async function requireAdminById(userId) {
  const actor = await get(`SELECT id, role FROM users WHERE id = ?`, [Number(userId || 0)]);
  return Boolean(actor && actor.role === "admin");
}

function normalizeEntry(row) {
  return {
    entryKey: row.entryKey || buildEntryKey(),
    createdAt: row.createdAt || new Date().toISOString(),
    userId: Number(row.userId || row.staffId || 0),
    userName: row.userName || row.staffName || "",
    userRole: row.userRole || row.role || "sale",
    session: row.session || row.shift || "sang",
    patients: Number(row.patients || 0),
    note: row.note || "",
  };
}

async function saveDaySchedule(dateKey, payload, options = {}) {
  const { replaceRows = true } = options;
  const sessionLimitSang = Number(payload.sessionLimitSang ?? payload.sessionLimit ?? 40);
  const sessionLimitChieu = Number(payload.sessionLimitChieu ?? payload.sessionLimit ?? 40);

  await run(
    `
      INSERT INTO day_schedule (date_key, doctors_json, rule_note, doctor_ready, session_limit_sang, session_limit_chieu)
      VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT(date_key) DO UPDATE SET
        doctors_json = excluded.doctors_json,
        rule_note = excluded.rule_note,
        doctor_ready = excluded.doctor_ready,
        session_limit_sang = excluded.session_limit_sang,
        session_limit_chieu = excluded.session_limit_chieu
    `,
    [
      dateKey,
      JSON.stringify(payload.doctors || []),
      payload.ruleNote || "",
      payload.dayDoctorReady ? 1 : 0,
      sessionLimitSang,
      sessionLimitChieu,
    ],
  );

  if (replaceRows) {
    await run(`DELETE FROM staff_row WHERE date_key = ?`, [dateKey]);

    for (const rawRow of payload.staffRows || []) {
      const row = normalizeEntry(rawRow);
      await run(
        `
          INSERT INTO staff_row
            (date_key, entry_key, created_at, staff_id, user_id, staff_name, user_name, role, user_role, shift, patients, doctor_ready, note)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `,
        [
          dateKey,
          row.entryKey,
          row.createdAt,
          row.userId,
          row.userId,
          row.userName,
          row.userName,
          row.userRole,
          row.userRole,
          row.session,
          row.patients,
          0,
          row.note,
        ],
      );
    }
  }
}

async function initDb() {
  await run(`
    CREATE TABLE IF NOT EXISTS day_schedule (
      date_key TEXT PRIMARY KEY,
      doctors_json TEXT NOT NULL DEFAULT '[]',
      rule_note TEXT NOT NULL DEFAULT ''
    )
  `);

  await run(`
    CREATE TABLE IF NOT EXISTS staff_row (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      date_key TEXT NOT NULL,
      staff_id INTEGER NOT NULL,
      staff_name TEXT NOT NULL,
      role TEXT NOT NULL,
      shift TEXT NOT NULL,
      patients INTEGER NOT NULL DEFAULT 0,
      note TEXT NOT NULL DEFAULT ''
    )
  `);

  await run(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT NOT NULL UNIQUE,
      password TEXT NOT NULL,
      full_name TEXT NOT NULL,
      role TEXT NOT NULL
    )
  `);

  await ensureColumn("day_schedule", "doctor_ready", "INTEGER DEFAULT 0");
  await ensureColumn("day_schedule", "session_limit_sang", "INTEGER DEFAULT 40");
  await ensureColumn("day_schedule", "session_limit_chieu", "INTEGER DEFAULT 40");
  await ensureColumn("day_schedule", "is_manual", "INTEGER DEFAULT 0");
  await ensureColumn("staff_row", "user_id", "INTEGER DEFAULT 0");
  await ensureColumn("staff_row", "user_name", "TEXT DEFAULT ''");
  await ensureColumn("staff_row", "user_role", "TEXT DEFAULT 'sale'");
  await ensureColumn("staff_row", "doctor_ready", "INTEGER DEFAULT 0");
  await ensureColumn("staff_row", "entry_key", "TEXT DEFAULT ''");
  await ensureColumn("staff_row", "created_at", "TEXT DEFAULT ''");

  await run(`
    CREATE TABLE IF NOT EXISTS default_rules (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      name TEXT NOT NULL DEFAULT 'Quy tắc mặc định',
      weekdays_json TEXT NOT NULL DEFAULT '[1,2,3,4,5]',
      limit_morning INTEGER NOT NULL DEFAULT 40,
      limit_afternoon INTEGER NOT NULL DEFAULT 50
    )
  `);

  const ruleExists = await get(`SELECT id FROM default_rules WHERE id = 1`);
  if (!ruleExists) {
    await run(`INSERT INTO default_rules (id, name, weekdays_json, limit_morning, limit_afternoon) VALUES (1, 'Quy tắc mặc định', '[1,2,3,4,5]', 40, 50)`);
  }

  const userCount = await get(`SELECT COUNT(*) as c FROM users`);
  if (!userCount?.c) {
    for (const user of defaultUsers) {
      await run(
        `
          INSERT INTO users (username, password, full_name, role)
          VALUES (?, ?, ?, ?)
        `,
        [user.username, user.password, user.name, user.role],
      );
    }
  }
}

async function getDefaultRule() {
  const row = await get(`SELECT * FROM default_rules WHERE id = 1`);
  return {
    name: row?.name || "Quy tắc mặc định",
    weekdays: JSON.parse(row?.weekdays_json || "[1,2,3,4,5]"),
    limitMorning: Number(row?.limit_morning || 40),
    limitAfternoon: Number(row?.limit_afternoon || 50),
  };
}

async function autoFillMonth(month) {
  const rule = await getDefaultRule();
  const { start, end } = monthBounds(month);
  const [year, monthIdx] = month.split("-").map(Number);
  const lastDate = new Date(year, monthIdx, 0).getDate();

  for (let day = 1; day <= lastDate; day += 1) {
    const currentDate = new Date(year, monthIdx - 1, day);
    const dateKey = formatDateKey(currentDate);
    const existing = await get(`SELECT date_key, is_manual FROM day_schedule WHERE date_key = ?`, [dateKey]);

    if (existing && existing.is_manual) continue;

    if (!rule.weekdays.includes(currentDate.getDay())) {
      if (!existing) {
        await saveDaySchedule(dateKey, {
          doctors: [],
          ruleNote: "",
          dayDoctorReady: false,
          sessionLimitSang: rule.limitMorning,
          sessionLimitChieu: rule.limitAfternoon,
          staffRows: [],
        });
      }
      continue;
    }
    if (existing) continue;

    await saveDaySchedule(dateKey, {
      doctors: [],
      ruleNote: String(rule.name),
      dayDoctorReady: false,
      sessionLimitSang: rule.limitMorning,
      sessionLimitChieu: rule.limitAfternoon,
      staffRows: [],
    });
  }
}

app.get("/api/meta", async (_req, res) => {
  try {
    const users = await getUsers();
    res.json({ users, doctors: doctorOptions });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});

app.post("/api/auth/login", async (req, res) => {
  try {
    const { username, password } = req.body;
    if (!username || !password) {
      return res.status(400).json({ message: "Thiếu username hoặc password" });
    }

    const user = await get(
      `
        SELECT id, username, full_name, role
        FROM users
        WHERE username = ? AND password = ?
      `,
      [String(username).trim(), String(password)],
    );

    if (!user) {
      return res.status(401).json({ message: "Sai tai khoan hoac mat khau" });
    }

    res.json({
      user: {
        id: user.id,
        username: user.username,
        name: user.full_name,
        role: user.role,
      },
    });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});

app.post("/api/auth/register", async (req, res) => {
  try {
    const requesterId = Number(req.body.requesterId || 0);
    const isAdminRequester = await requireAdminById(requesterId);
    if (!isAdminRequester) {
      return res.status(403).json({ message: "Chi admin moi duoc tao user moi" });
    }

    const name = String(req.body.name || "").trim();
    const username = String(req.body.username || "").trim();
    const password = String(req.body.password || "");
    const validRoles = ["admin", "hr", "sale", "telesale", "manager"];
    const role = req.body.role;

    if (!name || !username || !password) {
      return res.status(400).json({ message: "Thiếu thông tin tạo user" });
    }

    const roleList = String(role || "").split(",").map(r => r.trim()).filter(Boolean);
    if (roleList.length === 0 || !roleList.every(r => validRoles.includes(r))) {
      return res.status(400).json({ message: "Vui lòng chọn vai trò hợp lệ" });
    }
    const finalRole = roleList.join(",");

    const existing = await get(`SELECT id FROM users WHERE username = ?`, [username]);
    if (existing) {
      return res.status(409).json({ message: "Username da ton tai" });
    }

    const result = await run(
      `
        INSERT INTO users (username, password, full_name, role)
        VALUES (?, ?, ?, ?)
      `,
      [username, password, name, finalRole],
    );

    res.json({
      user: {
        id: result.lastID,
        username,
        name,
        role: finalRole,
      },
    });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});

app.post("/api/auth/change-password", async (req, res) => {
  try {
    const userId = Number(req.body.userId || 0);
    const currentPassword = String(req.body.currentPassword || "");
    const newPassword = String(req.body.newPassword || "");

    if (!userId || !currentPassword || !newPassword) {
      return res.status(400).json({ message: "Thieu thong tin doi mat khau" });
    }

    if (newPassword.length < 6) {
      return res.status(400).json({ message: "Mat khau moi toi thieu 6 ky tu" });
    }

    const user = await get(`SELECT id, password FROM users WHERE id = ?`, [userId]);
    if (!user) {
      return res.status(404).json({ message: "Khong tim thay user" });
    }

    if (user.password !== currentPassword) {
      return res.status(401).json({ message: "Mat khau hien tai khong dung" });
    }

    await run(`UPDATE users SET password = ? WHERE id = ?`, [newPassword, userId]);
    res.json({ ok: true });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});

app.get("/api/users", async (req, res) => {
  try {
    const requesterId = Number(req.query.requesterId || 0);
    const isAdmin = await requireAdminById(requesterId);
    if (!isAdmin) {
      return res.status(403).json({ message: "Chỉ admin mới xem được danh sách" });
    }
    const users = await getUsers();
    res.json({ users });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});

app.post("/api/auth/admin-reset-password", async (req, res) => {
  try {
    const requesterId = Number(req.body.requesterId || 0);
    const isAdmin = await requireAdminById(requesterId);
    if (!isAdmin) {
      return res.status(403).json({ message: "Chỉ admin mới được đặt lại mật khẩu" });
    }

    const targetUserId = Number(req.body.targetUserId || 0);
    const newPassword = String(req.body.newPassword || "");

    if (!targetUserId || !newPassword) {
      return res.status(400).json({ message: "Thiếu thông tin" });
    }
    if (newPassword.length < 6) {
      return res.status(400).json({ message: "Mật khẩu tối thiểu 6 ký tự" });
    }

    const target = await get(`SELECT id FROM users WHERE id = ?`, [targetUserId]);
    if (!target) {
      return res.status(404).json({ message: "Không tìm thấy user" });
    }

    await run(`UPDATE users SET password = ? WHERE id = ?`, [newPassword, targetUserId]);
    res.json({ ok: true });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});

app.post("/api/auth/update-role", async (req, res) => {
  try {
    const requesterId = Number(req.body.requesterId || 0);
    const isAdmin = await requireAdminById(requesterId);
    if (!isAdmin) {
      return res.status(403).json({ message: "Chỉ admin mới được cập nhật vai trò" });
    }

    const targetUserId = Number(req.body.targetUserId || 0);
    const validRoles = ["admin", "hr", "sale", "telesale", "manager"];
    const roleList = String(req.body.role || "").split(",").map(r => r.trim()).filter(Boolean);

    if (!targetUserId) {
      return res.status(400).json({ message: "Thiếu thông tin user" });
    }
    if (roleList.length === 0 || !roleList.every(r => validRoles.includes(r))) {
      return res.status(400).json({ message: "Vai trò không hợp lệ" });
    }

    const target = await get(`SELECT id FROM users WHERE id = ?`, [targetUserId]);
    if (!target) {
      return res.status(404).json({ message: "Không tìm thấy user" });
    }

    const finalRole = roleList.join(",");
    await run(`UPDATE users SET role = ? WHERE id = ?`, [finalRole, targetUserId]);
    res.json({ ok: true, role: finalRole });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});

app.get("/api/schedule", async (req, res) => {
  try {
    const month = String(req.query.month || "");
    if (!/^\d{4}-\d{2}$/.test(month)) {
      return res.status(400).json({ message: "month phải có dạng YYYY-MM" });
    }

    // Auto-fill missing days from default rule
    await autoFillMonth(month);

    const { start, end } = monthBounds(month);
    const rows = await all(
      `
        SELECT
          ds.date_key,
          ds.doctors_json,
          ds.rule_note,
          ds.doctor_ready,
          ds.session_limit_sang,
          ds.session_limit_chieu,
          sr.entry_key,
          sr.created_at,
          sr.user_id,
          sr.user_name,
          sr.user_role,
          sr.staff_id,
          sr.staff_name,
          sr.role,
          sr.shift,
          sr.patients,
          sr.note
        FROM day_schedule ds
        LEFT JOIN staff_row sr ON sr.date_key = ds.date_key
        WHERE ds.date_key BETWEEN ? AND ?
        ORDER BY ds.date_key, COALESCE(sr.created_at, ''), COALESCE(sr.user_id, sr.staff_id)
      `,
      [start, end],
    );

    const grouped = {};
    for (const row of rows) {
      if (!grouped[row.date_key]) {
        grouped[row.date_key] = {
          doctors: JSON.parse(row.doctors_json || "[]"),
          ruleNote: row.rule_note || "",
          dayDoctorReady: Boolean(row.doctor_ready),
          sessionLimitSang: Number(row.session_limit_sang || 40),
          sessionLimitChieu: Number(row.session_limit_chieu || 40),
          staffRows: [],
        };
      }

      if (row.user_id || row.staff_id) {
        grouped[row.date_key].staffRows.push({
          entryKey: row.entry_key || buildEntryKey(),
          createdAt: row.created_at || "",
          userId: Number(row.user_id || row.staff_id || 0),
          userName: row.user_name || row.staff_name || "",
          userRole: row.user_role || row.role || "nhan_vien",
          session: row.shift || "sang",
          patients: Number(row.patients || 0),
          note: row.note || "",
        });
      }
    }

    res.json(grouped);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});

app.put("/api/day/:dateKey", async (req, res) => {
  try {
    await saveDaySchedule(req.params.dateKey, req.body);
    res.json({ ok: true });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});

app.get("/api/default-rule", async (_req, res) => {
  try {
    const rule = await getDefaultRule();
    res.json(rule);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});

app.put("/api/default-rule", async (req, res) => {
  try {
    const { name, weekdays, limitMorning, limitAfternoon } = req.body;
    await run(`
      UPDATE default_rules SET
        name = ?,
        weekdays_json = ?,
        limit_morning = ?,
        limit_afternoon = ?
      WHERE id = 1
    `, [
      String(name || "Quy tắc mặc định"),
      JSON.stringify(weekdays || [1,2,3,4,5]),
      Number(limitMorning || 40),
      Number(limitAfternoon || 50),
    ]);
    res.json({ ok: true });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});

app.post("/api/rules/apply", async (req, res) => {
  try {
    const { month, rule } = req.body;
    if (!/^\d{4}-\d{2}$/.test(month)) {
      return res.status(400).json({ message: "month phải có dạng YYYY-MM" });
    }

    // Save as default rule
    await run(`
      UPDATE default_rules SET name = ?, weekdays_json = ?, limit_morning = ?, limit_afternoon = ? WHERE id = 1
    `, [
      String(rule.name || "Quy tắc mặc định"),
      JSON.stringify(rule.weekdays || [1,2,3,4,5]),
      Number(rule.limitMorning || 40),
      Number(rule.limitAfternoon || 40),
    ]);

    // Only UPDATE limits on existing non-manual days — do NOT delete staff data
    const { start, end } = monthBounds(month);
    await run(`
      UPDATE day_schedule SET
        session_limit_sang = ?,
        session_limit_chieu = ?,
        rule_note = ?
      WHERE date_key BETWEEN ? AND ? AND is_manual = 0
    `, [
      Number(rule.limitMorning || 40),
      Number(rule.limitAfternoon || 40),
      String(rule.name || "Quy tắc mặc định"),
      start, end,
    ]);

    // Create missing days (no data yet) from rule
    const [year, monthIdx] = month.split("-").map(Number);
    const lastDate = new Date(year, monthIdx, 0).getDate();
    for (let day = 1; day <= lastDate; day += 1) {
      const currentDate = new Date(year, monthIdx - 1, day);
      const dateKey = formatDateKey(currentDate);
      const existing = await get(`SELECT date_key FROM day_schedule WHERE date_key = ?`, [dateKey]);
      if (!existing && (rule.weekdays || []).includes(currentDate.getDay())) {
        await saveDaySchedule(dateKey, {
          doctors: [],
          ruleNote: String(rule.name || "Quy tắc mặc định"),
          dayDoctorReady: false,
          sessionLimitSang: Number(rule.limitMorning || 40),
          sessionLimitChieu: Number(rule.limitAfternoon || 40),
          staffRows: [],
        });
      }
    }

    res.json({ ok: true });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});

app.post("/api/rules/apply-day", async (req, res) => {
  try {
    const { dateKey, rule } = req.body;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) {
      return res.status(400).json({ message: "dateKey phải có dạng YYYY-MM-DD" });
    }

    await run(`DELETE FROM staff_row WHERE date_key = ?`, [dateKey]);
    await saveDaySchedule(dateKey, {
      doctors: [],
      ruleNote: `${rule.name || "Quy tắc"} — áp riêng`,
      dayDoctorReady: false,
      sessionLimitSang: Number(rule.limitMorning || 40),
      sessionLimitChieu: Number(rule.limitAfternoon || 40),
      staffRows: [],
    });
    // Mark as manual override
    await run(`UPDATE day_schedule SET is_manual = 1 WHERE date_key = ?`, [dateKey]);

    res.json({ ok: true });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});

// Serve frontend static files in production
const frontendDist = path.join(__dirname, "..", "frontend", "dist");
if (fs.existsSync(frontendDist)) {
  app.use(express.static(frontendDist));
  app.get("*", (_req, res) => {
    res.sendFile(path.join(frontendDist, "index.html"));
  });
}

initDb().then(() => {
  app.listen(port, "0.0.0.0", () => {
    console.log(`Server running on http://0.0.0.0:${port}`);
  });
});
