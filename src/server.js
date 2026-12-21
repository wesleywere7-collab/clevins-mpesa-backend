src/server.js
const fs = require("fs");
const path = require("path");
require("dotenv").config();
const express = require("express");
const helmet = require("helmet");
const rateLimit = require("express-rate-limit");
const Database = require("better-sqlite3");
const crypto = require("crypto");

const app = express();
app.use(helmet());
app.use(express.json({ limit: "100kb" }));
const PORT = Number(process.env.PORT || 3000);
const BASE = process.env.MPESA_ENV === "production"
  ? "https://api.safaricom.co.ke" : "https://sandbox.safaricom.co.ke";
const required = ["MPESA_CONSUMER_KEY","MPESA_CONSUMER_SECRET","MPESA_SHORTCODE","MPESA_PASSKEY","MPESA_CALLBACK_URL"];
const missing = required.filter(k => !process.env[k]);

const db = new Database(process.env.DB_PATH || "data/clevins.sqlite");
db.pragma("journal_mode = WAL");
db.exec(`CREATE TABLE IF NOT EXISTS payments (
 id TEXT PRIMARY KEY, checkout_id TEXT UNIQUE, phone TEXT NOT NULL,
 amount INTEGER NOT NULL, reference TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'PENDING',
 result_code INTEGER, result_desc TEXT, receipt TEXT, created_at TEXT DEFAULT CURRENT_TIMESTAMP
)`);

let tokenCache = { value: null, expires: 0 };
async function accessToken() {
  if (tokenCache.value && Date.now() < tokenCache.expires) return tokenCache.value;
  const basic = Buffer.from(process.env.MPESA_CONSUMER_KEY + ":" + process.env.MPESA_CONSUMER_SECRET).toString("base64");
  const r = await fetch(BASE + "/oauth/v1/generate?grant_type=client_credentials", {
    headers: { Authorization: "Basic " + basic }
  });
  const j = await r.json();
  if (!r.ok || !j.access_token) throw new Error(j.errorMessage || "Daraja authentication failed");
  tokenCache = { value: j.access_token, expires: Date.now() + (Number(j.expires_in || 3599) - 60) * 1000 };
  return tokenCache.value;
}
function stamp() {
  const d = new Date();
  return [d.getFullYear(), String(d.getMonth()+1).padStart(2,"0"), String(d.getDate()).padStart(2,"0"),
    String(d.getHours()).padStart(2,"0"), String(d.getMinutes()).padStart(2,"0"), String(d.getSeconds()).padStart(2,"0")].join("");
}
function phoneKE(v) {
  const n = String(v || "").replace(/\D/g,"");
  if (/^0[17]\d{8}$/.test(n)) return "254" + n.slice(1);
  if (/^254[17]\d{8}$/.test(n)) return n;
  if (/^[17]\d{8}$/.test(n)) return "254" + n;
  return null;
}
app.get("/api/health", (_q,s) => s.json({ok:true, service:"Clevins M-Pesa"}));

app.post("/api/payments/stk-push", rateLimit({windowMs:60000,limit:5}), async (req,res) => {
  try {
    const phone = phoneKE(req.body.phoneNumber);
    const amount = Number(req.body.amount);
    const reference = String(req.body.orderReference || "");
    if (!phone) return res.status(400).json({error:"Enter a valid Kenyan mobile number."});
    if (!Number.isInteger(amount) || amount < 1 || amount > 250000) return res.status(400).json({error:"Amount must be a whole number from KSh 1 to KSh 250,000."});
    if (!/^[A-Za-z0-9_-]{1,20}$/.test(reference)) return res.status(400).json({error:"Enter a valid short order reference."});
    if (missing.length) return res.status(503).json({error:"Payment service is not configured yet."});

    const token = await accessToken();
    const time = stamp(), shortcode = process.env.MPESA_SHORTCODE;
    const password = Buffer.from(shortcode + process.env.MPESA_PASSKEY + time).toString("base64");
    const payload = {
      BusinessShortCode: shortcode, Password: password, Timestamp: time,
      TransactionType: process.env.MPESA_TRANSACTION_TYPE || "CustomerPayBillOnline",
      Amount: amount, PartyA: phone, PartyB: shortcode, PhoneNumber: phone,
      CallBackURL: process.env.MPESA_CALLBACK_URL, AccountReference: reference,
      TransactionDesc: "Clevins Fast Food order"
    };
    const r = await fetch(BASE + "/mpesa/stkpush/v1/processrequest", {
      method:"POST", headers:{Authorization:"Bearer "+token,"Content-Type":"application/json"},
      body:JSON.stringify(payload)
    });
    const j = await r.json();
    if (!r.ok || !j.CheckoutRequestID) return res.status(502).json({error:j.errorMessage || j.ResponseDescription || "Safaricom did not accept the request."});
    const id = crypto.randomUUID();
    db.prepare("INSERT INTO payments (id,checkout_id,phone,amount,reference) VALUES (?,?,?,?,?)")
      .run(id,j.CheckoutRequestID,phone,amount,reference);
    res.status(202).json({paymentId:id,status:"PENDING",message:"STK Push sent. Check your phone and approve using your M-Pesa PIN."});
  } catch(e) {
    console.error("STK error:",e.message);
    res.status(502).json({error:"Could not start payment. Please try again."});
  }
});

app.post("/api/mpesa/callback",(req,res) => {
  try {
    const c = req.body?.Body?.stkCallback;
    if (!c?.CheckoutRequestID) return res.status(400).json({Result:"Invalid callback"});
    const row = db.prepare("SELECT id FROM payments WHERE checkout_id=?").get(c.CheckoutRequestID);
    if (row) {
      const code = Number(c.ResultCode);
      const items = c.CallbackMetadata?.Item || [];
      const receipt = items.find(x=>x.Name==="MpesaReceiptNumber")?.Value || null;
      db.prepare("UPDATE payments SET status=?,result_code=?,result_desc=?,receipt=? WHERE checkout_id=?")
        .run(code===0?"PAID":"FAILED",code,c.ResultDesc || "",receipt,c.CheckoutRequestID);
    }
    res.json({Result:"Accepted"});
  } catch(e) {
    console.error("Callback error:",e.message);
    res.status(500).json({Result:"Callback error"});
  }
});

app.get("/api/payments/:id",(req,res) => {
  const p = db.prepare("SELECT id,amount,reference,status,result_desc,receipt,created_at FROM payments WHERE id=?").get(req.params.id);
  if (!p) return res.status(404).json({error:"Payment not found"});
  res.json(p);
});
app.listen(PORT,()=>console.log("Clevin's M-Pesa backend listening on "+PORT));
