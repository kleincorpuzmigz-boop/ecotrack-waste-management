require("dotenv").config();
const express = require("express");
const mysql = require("mysql2/promise");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const cookieParser = require("cookie-parser");
const path = require("path");

const app = express();
app.use(express.json());
app.use(cookieParser());
app.use(express.static(__dirname));

const pool = mysql.createPool({
  host: process.env.DB_HOST,
  port: Number(process.env.DB_PORT || 3306),
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  database: process.env.DB_NAME,
  waitForConnections: true,
  connectionLimit: 10,
  dateStrings: true
});
const JWT_SECRET = process.env.JWT_SECRET || "change-this-secret-before-deploying";

function auth(req, res, next) {
  const token = req.cookies.ecotrack_token;
  if (!token) return res.status(401).json({ error: "Please log in first." });
  try { req.user = jwt.verify(token, JWT_SECRET); next(); }
  catch { res.clearCookie("ecotrack_token"); return res.status(401).json({ error: "Session expired. Please log in again." }); }
}
function allow(...roles) {
  return (req, res, next) => roles.includes(req.user.role) ? next() : res.status(403).json({ error: "You do not have permission for this action." });
}
const clean = v => String(v ?? "").trim();

app.get("/api/health", async (req, res) => {
  try { await pool.query("SELECT 1"); res.json({ ok: true, database: "connected" }); }
  catch { res.status(500).json({ ok: false, database: "unavailable" }); }
});

app.post("/api/register", async (req, res) => {
  try {
    const name = clean(req.body.name), email = clean(req.body.email).toLowerCase();
    const password = String(req.body.password || "");
    if (!name || !email || password.length < 8) return res.status(400).json({ error: "Name and valid email are required. Password must be at least 8 characters." });
    const [existing] = await pool.query("SELECT id FROM users WHERE email = ?", [email]);
    if (existing.length) return res.status(409).json({ error: "That email is already registered." });
    const hash = await bcrypt.hash(password, 12);
    const [result] = await pool.query("INSERT INTO users (name,email,password_hash,role) VALUES (?,?,?,'resident')", [name,email,hash]);
    res.status(201).json({ message: "Account created. You can now log in.", userId: result.insertId });
  } catch (e) { console.error(e); res.status(500).json({ error: "Could not create account." }); }
});

app.post("/api/login", async (req, res) => {
  try {
    const email = clean(req.body.email).toLowerCase(), password = String(req.body.password || "");
    const [rows] = await pool.query("SELECT id,name,email,password_hash,role FROM users WHERE email = ?", [email]);
    if (!rows.length || !(await bcrypt.compare(password, rows[0].password_hash))) return res.status(401).json({ error: "Incorrect email or password." });
    const u = rows[0], token = jwt.sign({ id:u.id, name:u.name, email:u.email, role:u.role }, JWT_SECRET, { expiresIn:"8h" });
    res.cookie("ecotrack_token", token, { httpOnly:true, sameSite:"lax", secure:process.env.NODE_ENV === "production", maxAge:8*60*60*1000 });
    res.json({ user:{ id:u.id, name:u.name, email:u.email, role:u.role } });
  } catch (e) { console.error(e); res.status(500).json({ error: "Login failed." }); }
});
app.post("/api/logout", (req,res) => { res.clearCookie("ecotrack_token"); res.json({ message:"Logged out." }); });
app.get("/api/me", auth, (req,res) => res.json({ user:req.user }));

app.get("/api/bins", auth, async (req,res) => {
  const [rows] = await pool.query("SELECT b.*, u.name AS updated_by_name FROM bins b LEFT JOIN users u ON u.id=b.updated_by ORDER BY b.id DESC");
  res.json(rows);
});
app.post("/api/bins", auth, allow("admin"), async (req,res) => {
  const name=clean(req.body.name), area=clean(req.body.area), location=clean(req.body.location);
  if (!name || !area) return res.status(400).json({error:"Bin name and area are required."});
  const [r]=await pool.query("INSERT INTO bins(name,area,location,status,updated_by) VALUES(?,?,?,'Empty',?)",[name,area,location,req.user.id]);
  res.status(201).json({id:r.insertId,message:"Bin added."});
});
app.put("/api/bins/:id", auth, allow("collector","admin"), async (req,res) => {
  const statuses=["Empty","Half full","Full","Overflowing"], status=clean(req.body.status);
  if (!statuses.includes(status)) return res.status(400).json({error:"Invalid bin status."});
  const conn=await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [rows]=await conn.query("SELECT id,status FROM bins WHERE id=? FOR UPDATE",[req.params.id]);
    if (!rows.length) { await conn.rollback(); return res.status(404).json({error:"Bin not found."}); }
    const previous=rows[0].status;
    await conn.query("UPDATE bins SET status=?,updated_by=?,updated_at=CURRENT_TIMESTAMP WHERE id=?",[status,req.user.id,req.params.id]);
    await conn.query("INSERT INTO bin_logs(bin_id,previous_status,new_status,changed_by) VALUES(?,?,?,?)",[req.params.id,previous,status,req.user.id]);
    if (["Full","Overflowing"].includes(status)) await conn.query("INSERT INTO alerts(bin_id,message) VALUES(?,?)",[req.params.id,`Bin #${req.params.id} is ${status.toLowerCase()}.`]);
    await conn.commit(); res.json({message:"Bin status updated."});
  } catch(e) { await conn.rollback(); console.error(e); res.status(500).json({error:"Update failed."}); }
  finally { conn.release(); }
});
app.delete("/api/bins/:id", auth, allow("admin"), async (req,res) => {
  const [r]=await pool.query("DELETE FROM bins WHERE id=?",[req.params.id]);
  if (!r.affectedRows) return res.status(404).json({error:"Bin not found."});
  res.json({message:"Bin deleted."});
});

app.get("/api/reports", auth, async (req,res) => {
  const [rows]=await pool.query(`SELECT r.*, b.name AS bin_name, u.name AS resident_name, c.name AS handled_by_name
    FROM reports r LEFT JOIN bins b ON b.id=r.bin_id JOIN users u ON u.id=r.resident_id
    LEFT JOIN users c ON c.id=r.handled_by ORDER BY r.created_at DESC`);
  res.json(rows);
});
app.post("/api/reports", auth, allow("resident"), async (req,res) => {
  const type=clean(req.body.type), details=clean(req.body.details), binId=req.body.bin_id || null;
  if (!type || !details) return res.status(400).json({error:"Report type and details are required."});
  const [r]=await pool.query("INSERT INTO reports(resident_id,bin_id,report_type,details) VALUES(?,?,?,?)",[req.user.id,binId,type,details]);
  res.status(201).json({id:r.insertId,message:"Report submitted to the collection team."});
});
app.put("/api/reports/:id/status", auth, allow("collector","admin"), async (req,res) => {
  const status=clean(req.body.status);
  if (!["Open","In progress","Resolved"].includes(status)) return res.status(400).json({error:"Invalid report status."});
  const [r]=await pool.query("UPDATE reports SET status=?,handled_by=?,updated_at=CURRENT_TIMESTAMP WHERE id=?",[status,req.user.id,req.params.id]);
  if (!r.affectedRows) return res.status(404).json({error:"Report not found."});
  res.json({message:"Report status updated."});
});

/* Two-actor transaction: resident requests a collection; collector confirms completion.
   The request row and bin status/log are committed or rolled back together. */
app.post("/api/collection-requests", auth, allow("resident"), async (req,res) => {
  const binId=Number(req.body.bin_id), notes=clean(req.body.notes);
  const conn=await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [bins]=await conn.query("SELECT id,status FROM bins WHERE id=? FOR UPDATE",[binId]);
    if (!bins.length) { await conn.rollback(); return res.status(404).json({error:"Selected bin does not exist."}); }
    const [r]=await conn.query("INSERT INTO collection_requests(bin_id,resident_id,notes,status) VALUES(?,?,?,'Pending')",[binId,req.user.id,notes]);
    await conn.query("INSERT INTO bin_logs(bin_id,previous_status,new_status,changed_by,note) VALUES(?,?,?,?,?)",[binId,bins[0].status,bins[0].status,req.user.id,`Collection request #${r.insertId} submitted`]);
    await conn.commit(); res.status(201).json({id:r.insertId,message:"Collection request sent to collectors."});
  } catch(e) { await conn.rollback(); console.error(e); res.status(500).json({error:"Could not submit collection request."}); }
  finally { conn.release(); }
});
app.get("/api/collection-requests", auth, async (req,res) => {
  const [rows]=await pool.query(`SELECT cr.*, b.name AS bin_name, u.name AS resident_name, c.name AS collector_name
    FROM collection_requests cr JOIN bins b ON b.id=cr.bin_id JOIN users u ON u.id=cr.resident_id
    LEFT JOIN users c ON c.id=cr.collector_id
    ORDER BY cr.created_at DESC`);
  res.json(rows);
});
app.put("/api/collection-requests/:id/complete", auth, allow("collector","admin"), async (req,res) => {
  const conn=await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [rows]=await conn.query("SELECT * FROM collection_requests WHERE id=? FOR UPDATE",[req.params.id]);
    if (!rows.length) { await conn.rollback(); return res.status(404).json({error:"Request not found."}); }
    if (rows[0].status !== "Pending") { await conn.rollback(); return res.status(409).json({error:"This request has already been processed."}); }
    const [bins]=await conn.query("SELECT status FROM bins WHERE id=? FOR UPDATE",[rows[0].bin_id]);
    await conn.query("UPDATE collection_requests SET status='Completed',collector_id=?,completed_at=CURRENT_TIMESTAMP WHERE id=?",[req.user.id,req.params.id]);
    await conn.query("UPDATE bins SET status='Empty',updated_by=?,updated_at=CURRENT_TIMESTAMP WHERE id=?",[req.user.id,rows[0].bin_id]);
    await conn.query("INSERT INTO bin_logs(bin_id,previous_status,new_status,changed_by,note) VALUES(?,?,?,?,?)",[rows[0].bin_id,bins[0].status,"Empty",req.user.id,`Collection request #${req.params.id} completed`]);
    await conn.commit(); res.json({message:"Collection completed. Request and bin records were updated together."});
  } catch(e) { await conn.rollback(); console.error(e); res.status(500).json({error:"Could not complete collection transaction."}); }
  finally { conn.release(); }
});
app.get("/api/dashboard", auth, allow("admin"), async (req,res) => {
  const [[bins]]=await pool.query("SELECT COUNT(*) total, SUM(status IN ('Full','Overflowing')) needs_pickup FROM bins");
  const [[reports]]=await pool.query("SELECT COUNT(*) open_reports FROM reports WHERE status <> 'Resolved'");
  const [[requests]]=await pool.query("SELECT COUNT(*) pending_requests FROM collection_requests WHERE status='Pending'");
  res.json({bins, reports, requests});
});

app.get("*", (req,res) => res.sendFile(path.join(__dirname,"index.html")));

if (!process.env.VERCEL) {
  const port=process.env.PORT || 3000;
  app.listen(port,()=>console.log(`EcoTrack running at http://localhost:${port}`));
}

module.exports = app;
