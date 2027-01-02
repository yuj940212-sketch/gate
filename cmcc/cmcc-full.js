// 中国移动全功能签到 (Surge)
// 单账号版：抓参捕获 app_token / autoLogin 模板，cron 分发各活动任务。
// 接口依据公开项目 mli84/cmcc-auto-checkin、yuriyoung997/cmcc-auto-signin 与 Tag36 cmcc_sign.js 的公开实现移植。
// 自动化操作可能触发运营商风控，请自行评估账号风险。

const STORE_KEY = "cmcc_full_v1";
const UA_H5 = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148/wkwebview leadeon/12.5.9/CMCCIT";
const UA_APP = "ChinaMobile/12.5.9 (iPhone; iOS 27.0.1; Scale/3.00)";
const ACTIVITY_ID = "1021122301";
const CHANNEL_ID = "P00000132551";

// ---------- 参数 ----------
function parseArgs() {
  const out = {};
  try {
    if (typeof $argument === "object" && $argument) {
      for (const k in $argument) out[k] = String($argument[k]);
    } else if (typeof $argument === "string") {
      $argument.split("&").forEach(p => {
        const i = p.indexOf("=");
        if (i > 0) out[p.slice(0, i)] = decodeURIComponent(p.slice(i + 1));
      });
    }
  } catch (e) {}
  return out;
}
const ARGS = parseArgs();
function argOn(name, def) {
  const v = ARGS[name];
  if (v === undefined || v === "" || v.indexOf("{{{") >= 0) return def;
  return !/^(false|0|off|no)$/i.test(v);
}

// ---------- 工具 ----------
const sleep = ms => new Promise(r => setTimeout(r, ms));
function log(m) { console.log("[CMCC] " + m); }
function notify(sub, body) { $notification.post("中国移动签到", sub || "", body || ""); }
function pad2(n) { return (n < 10 ? "0" : "") + n; }
function bjNow() { return new Date(Date.now() + 8 * 3600 * 1000); } // 以 UTC 字段读北京时间
function todayStr() { const d = bjNow(); return "" + d.getUTCFullYear() + pad2(d.getUTCMonth() + 1) + pad2(d.getUTCDate()); }
function weekdayBJ() { return bjNow().getUTCDay(); } // 0=周日
function randInt(a, b) { return a + Math.floor(Math.random() * (b - a + 1)); }
function randStr(n, chars) {
  chars = chars || "abcdefghijklmnopqrstuvwxyz0123456789";
  let s = ""; for (let i = 0; i < n; i++) s += chars[Math.floor(Math.random() * chars.length)];
  return s;
}
function uuid() {
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, c => {
    const r = Math.random() * 16 | 0; return (c === "x" ? r : (r & 0x3 | 0x8)).toString(16);
  }).toUpperCase();
}
function tryJSON(s) { try { return JSON.parse(s); } catch (e) { return null; } }

// ---------- Base64 ----------
const B64C = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
function b64encode(bytes) {
  let out = "";
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i], b = bytes[i + 1], c = bytes[i + 2];
    out += B64C[a >> 2] + B64C[((a & 3) << 4) | ((b || 0) >> 4)];
    out += b === undefined ? "=" : B64C[((b & 15) << 2) | ((c || 0) >> 6)];
    out += c === undefined ? "=" : B64C[c & 63];
  }
  return out;
}
function b64decode(str) {
  str = String(str).replace(/[^A-Za-z0-9+/=]/g, "");
  const out = [];
  for (let i = 0; i < str.length; i += 4) {
    const a = B64C.indexOf(str[i]), b = B64C.indexOf(str[i + 1]);
    const c = str[i + 2] === "=" ? -1 : B64C.indexOf(str[i + 2]);
    const d = str[i + 3] === "=" ? -1 : B64C.indexOf(str[i + 3]);
    out.push((a << 2) | (b >> 4));
    if (c >= 0) out.push(((b & 15) << 4) | (c >> 2));
    if (d >= 0) out.push(((c & 3) << 6) | d);
  }
  return out;
}
function utf8Bytes(str) {
  const s = unescape(encodeURIComponent(str)), out = [];
  for (let i = 0; i < s.length; i++) out.push(s.charCodeAt(i) & 0xff);
  return out;
}
function bytesToUtf8(bytes) {
  let s = "";
  for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
  try { return decodeURIComponent(escape(s)); } catch (e) { return s; }
}
function strBytes(str) { const o = []; for (let i = 0; i < str.length; i++) o.push(str.charCodeAt(i) & 0xff); return o; }

// ---------- MD5 ----------
function md5Bytes(input) {
  const S = [7,12,17,22,7,12,17,22,7,12,17,22,7,12,17,22,5,9,14,20,5,9,14,20,5,9,14,20,5,9,14,20,4,11,16,23,4,11,16,23,4,11,16,23,4,11,16,23,6,10,15,21,6,10,15,21,6,10,15,21,6,10,15,21];
  const K = [];
  for (let i = 0; i < 64; i++) K[i] = Math.floor(Math.abs(Math.sin(i + 1)) * 4294967296);
  const msg = input.slice();
  const bitLen = msg.length * 8;
  msg.push(0x80);
  while (msg.length % 64 !== 56) msg.push(0);
  for (let i = 0; i < 8; i++) msg.push(Math.floor(bitLen / Math.pow(2, 8 * i)) & 0xff);
  let a0 = 0x67452301, b0 = 0xefcdab89, c0 = 0x98badcfe, d0 = 0x10325476;
  const rotl = (x, c) => ((x << c) | (x >>> (32 - c))) | 0;
  for (let off = 0; off < msg.length; off += 64) {
    const M = [];
    for (let i = 0; i < 16; i++) M[i] = msg[off + i * 4] | (msg[off + i * 4 + 1] << 8) | (msg[off + i * 4 + 2] << 16) | (msg[off + i * 4 + 3] << 24);
    let A = a0, B = b0, C = c0, D = d0;
    for (let i = 0; i < 64; i++) {
      let F, g;
      if (i < 16) { F = (B & C) | (~B & D); g = i; }
      else if (i < 32) { F = (D & B) | (~D & C); g = (5 * i + 1) % 16; }
      else if (i < 48) { F = B ^ C ^ D; g = (3 * i + 5) % 16; }
      else { F = C ^ (B | ~D); g = (7 * i) % 16; }
      F = (F + A + K[i] + M[g]) | 0;
      A = D; D = C; C = B;
      B = (B + rotl(F, S[i])) | 0;
    }
    a0 = (a0 + A) | 0; b0 = (b0 + B) | 0; c0 = (c0 + C) | 0; d0 = (d0 + D) | 0;
  }
  const out = [];
  [a0, b0, c0, d0].forEach(w => { for (let i = 0; i < 4; i++) out.push((w >>> (8 * i)) & 0xff); });
  return out;
}
function md5hex(str) { return md5Bytes(utf8Bytes(str)).map(b => pad2(b.toString(16))).join(""); }
function hmacMd5hex(key, str) {
  let k = utf8Bytes(key);
  if (k.length > 64) k = md5Bytes(k);
  while (k.length < 64) k.push(0);
  const ipad = k.map(b => b ^ 0x36), opad = k.map(b => b ^ 0x5c);
  return md5Bytes(opad.concat(md5Bytes(ipad.concat(utf8Bytes(str))))).map(b => pad2(b.toString(16))).join("");
}

// ---------- AES-128-CBC (PKCS7) ----------
const AES = (() => {
  const sbox = new Array(256), invSbox = new Array(256);
  const p = new Array(256), q = new Array(256);
  let x = 1, y = 1;
  do {
    x = x ^ ((x << 1) & 0xff) ^ (x & 0x80 ? 0x1b : 0);
    y ^= (y << 1) & 0xff; y ^= (y << 2) & 0xff; y ^= (y << 4) & 0xff;
    y &= 0xff; if (y & 0x80) y ^= 0x09; y &= 0xff;
    const s = (y ^ ((y << 1) | (y >>> 7)) ^ ((y << 2) | (y >>> 6)) ^ ((y << 3) | (y >>> 5)) ^ ((y << 4) | (y >>> 4)) ^ 0x63) & 0xff;
    sbox[x] = s; invSbox[s] = x;
  } while (x !== 1);
  sbox[0] = 0x63; invSbox[0x63] = 0;
  const xtime = a => ((a << 1) ^ (a & 0x80 ? 0x1b : 0)) & 0xff;
  const mul = (a, b) => { let r = 0; while (b) { if (b & 1) r ^= a; a = xtime(a); b >>= 1; } return r; };
  function expandKey(key) {
    const w = key.slice(); let rcon = 1;
    for (let i = 16; i < 176; i += 4) {
      let t = w.slice(i - 4, i);
      if (i % 16 === 0) { t = [sbox[t[1]] ^ rcon, sbox[t[2]], sbox[t[3]], sbox[t[0]]]; rcon = xtime(rcon); }
      for (let j = 0; j < 4; j++) w.push(w[i - 16 + j] ^ t[j]);
    }
    return w;
  }
  function encryptBlock(block, w) {
    const s = block.slice();
    const addRK = r => { for (let i = 0; i < 16; i++) s[i] ^= w[r * 16 + i]; };
    addRK(0);
    for (let round = 1; round <= 10; round++) {
      for (let i = 0; i < 16; i++) s[i] = sbox[s[i]];
      const t = s.slice();
      for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) s[c * 4 + r] = t[((c + r) % 4) * 4 + r];
      if (round < 10) {
        for (let c = 0; c < 4; c++) {
          const a = s.slice(c * 4, c * 4 + 4);
          s[c * 4]     = mul(a[0], 2) ^ mul(a[1], 3) ^ a[2] ^ a[3];
          s[c * 4 + 1] = a[0] ^ mul(a[1], 2) ^ mul(a[2], 3) ^ a[3];
          s[c * 4 + 2] = a[0] ^ a[1] ^ mul(a[2], 2) ^ mul(a[3], 3);
          s[c * 4 + 3] = mul(a[0], 3) ^ a[1] ^ a[2] ^ mul(a[3], 2);
        }
      }
      addRK(round);
    }
    return s;
  }
  function decryptBlock(block, w) {
    const s = block.slice();
    const addRK = r => { for (let i = 0; i < 16; i++) s[i] ^= w[r * 16 + i]; };
    addRK(10);
    for (let round = 9; round >= 0; round--) {
      const t = s.slice();
      for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) s[c * 4 + r] = t[((c - r + 4) % 4) * 4 + r];
      for (let i = 0; i < 16; i++) s[i] = invSbox[s[i]];
      addRK(round);
      if (round > 0) {
        for (let c = 0; c < 4; c++) {
          const a = s.slice(c * 4, c * 4 + 4);
          s[c * 4]     = mul(a[0], 14) ^ mul(a[1], 11) ^ mul(a[2], 13) ^ mul(a[3], 9);
          s[c * 4 + 1] = mul(a[0], 9) ^ mul(a[1], 14) ^ mul(a[2], 11) ^ mul(a[3], 13);
          s[c * 4 + 2] = mul(a[0], 13) ^ mul(a[1], 9) ^ mul(a[2], 14) ^ mul(a[3], 11);
          s[c * 4 + 3] = mul(a[0], 11) ^ mul(a[1], 13) ^ mul(a[2], 9) ^ mul(a[3], 14);
        }
      }
    }
    return s;
  }
  return {
    encryptB64(plainStr, keyStr, ivStr) {
      const w = expandKey(strBytes(keyStr)), iv = strBytes(ivStr);
      let data = utf8Bytes(plainStr);
      const pad = 16 - (data.length % 16);
      for (let i = 0; i < pad; i++) data.push(pad);
      const out = []; let prev = iv;
      for (let i = 0; i < data.length; i += 16) {
        const blk = data.slice(i, i + 16).map((b, j) => b ^ prev[j]);
        prev = encryptBlock(blk, w);
        out.push.apply(out, prev);
      }
      return b64encode(out);
    },
    decryptB64(b64, keyStr, ivStr) {
      const w = expandKey(strBytes(keyStr));
      let prev = strBytes(ivStr);
      const data = b64decode(b64), out = [];
      for (let i = 0; i + 16 <= data.length; i += 16) {
        const blk = data.slice(i, i + 16);
        const dec = decryptBlock(blk, w).map((b, j) => b ^ prev[j]);
        out.push.apply(out, dec);
        prev = blk;
      }
      const pad = out[out.length - 1];
      if (pad > 0 && pad <= 16) out.length -= pad;
      return bytesToUtf8(out);
    }
  };
})();

// autoLogin 加密常量（公开实现通用值）
const CRYPTO = {
  reqKey: "tVkdaRWRY0ZkV1Vr", reqIv: "VjFSQ1ZtVkQxRTlQ",
  respKey: "RYV0hCV1lV25KYVJ",
  tokKey: "bAIgvwAuA4tbDr9d", tokIv: "9791027341711819",
  salt: "Leadeon/SecurityOrganization"
};

// ---------- 状态 ----------
function loadState() {
  try { return JSON.parse($persistentStore.read(STORE_KEY) || "{}"); } catch (e) { return {}; }
}
function saveState(st) { $persistentStore.write(JSON.stringify(st), STORE_KEY); }

// ---------- HTTP ----------
function httpReq(method, url, headers, body) {
  return new Promise((resolve, reject) => {
    const req = {
      url, headers: headers || {}, timeout: 30,
      "auto-cookie": false, "auto-redirect": false, "full-header-mode": true
    };
    if (body !== undefined && body !== null) req.body = body;
    $httpClient[method.toLowerCase()](req, (err, resp, data) => {
      if (err) return reject(new Error(String(err)));
      const hdrs = {};
      const raw = resp.headers || {};
      if (Array.isArray(raw)) raw.forEach(h => {
        const k = (h.field || h.name || "").toLowerCase();
        if (!hdrs[k]) hdrs[k] = [];
        hdrs[k].push(h.value);
      });
      else Object.keys(raw).forEach(k => { hdrs[k.toLowerCase()] = [].concat(raw[k]); });
      resolve({ status: resp.status, headers: hdrs, body: data || "" });
    });
  });
}
function setCookies(resp) { return resp.headers["set-cookie"] || []; }
function cookieVal(cookies, name) {
  for (const c of cookies) {
    const m = new RegExp("(?:^|;\\s*)" + name + "=([^;]+)").exec(c);
    if (m) return m[1];
  }
  return null;
}
async function postJSON(url, headers, obj) {
  const r = await httpReq("POST", url, headers, JSON.stringify(obj));
  const j = tryJSON(r.body);
  if (!j) throw new Error("响应非JSON HTTP" + r.status + " " + r.body.slice(0, 80));
  return { resp: r, json: j };
}
function apiHeaders(referer, cookie) {
  const h = {
    "Accept": "*/*", "Content-Type": "application/json;charset=UTF-8",
    "Origin": "https://wx.10086.cn", "Referer": referer,
    "login-check": "1", "x-requested-with": "XMLHttpRequest",
    "User-Agent": UA_H5, "Accept-Language": "zh-CN,zh-Hans;q=0.9"
  };
  if (cookie) h["Cookie"] = cookie;
  return h;
}

// ---------- 抓参 ----------
function captureNotify(st, what) {
  const now = Date.now();
  if (st.ckNotifyAt && now - st.ckNotifyAt < 120000) return;
  st.ckNotifyAt = now;
  notify("CK 已获取", what + "。之后可自动签到。");
}
function onCaptureRequest() {
  const url = $request.url || "";
  const headers = $request.headers || {};
  const st = loadState();
  let changed = false, what = "";
  try {
    if (url.indexOf("wap.fj.10086.cn") >= 0) {
      const auth = headers["Authorization"] || headers["authorization"];
      if (auth && /^Bearer\s+/i.test(auth)) { st.fjBearer = auth; st.fjAt = Date.now(); changed = true; what = "大转盘凭证已保存"; }
    } else if (url.indexOf("/qwhdsso/appTokenLogin") >= 0 && $request.body) {
      const j = tryJSON($request.body);
      if (j) {
        if (j.token && j.token.indexOf("JSESSIONID=") >= 0) { st.appToken = j.token; st.appTokenAt = Date.now(); changed = true; what = "App CK 已保存"; }
        if (j.jwtToken) { st.jwt = j.jwtToken; st.jwtAt = Date.now(); changed = true; }
        st.base = {
          provinceCode: j.provinceCode, cityCode: j.cityCode, userCheckId: j.userCheckId,
          carrierOperator: j.carrierOperator || "002", appVersionCode: j.appVersionCode || "12.5.9"
        };
        if (j.userCheckId) {
          const ph = String(parseInt(j.userCheckId, 16));
          if (/^1\d{10}$/.test(ph)) st.phone = ph;
        }
        const ua = headers["User-Agent"] || headers["user-agent"];
        if (ua) st.h5Ua = ua;
      }
    } else if (/\/biz-orange\/LN\/.+autoLogin/.test(url) && $request.body) {
      const plain = AES.decryptB64($request.body.trim(), CRYPTO.reqKey, CRYPTO.reqIv);
      const tpl = tryJSON(plain);
      if (tpl && tpl.xk) {
        st.tpl = plain; st.xk = tpl.xk; st.tplUrl = url; st.tplAt = Date.now();
        const ua = headers["User-Agent"] || headers["user-agent"];
        if (ua) st.tplUa = ua;
        if (tpl.tel && /^1\d{10}$/.test(String(tpl.tel))) st.phone = String(tpl.tel);
        changed = true; what = "自动登录模板已保存，可自动刷新 CK";
      }
    } else if (url.indexOf("/qwhdhub/api/mark/") >= 0) {
      const cookie = headers["Cookie"] || headers["cookie"] || "";
      const m = /QWHD_SESSION_TOKEN=([^;]+)/.exec(cookie);
      if (m) {
        st.h5Cookie = cookie; st.h5Token = m[1]; st.h5At = Date.now();
        const ref = headers["Referer"] || headers["referer"];
        if (ref && ref.indexOf("/qwhdmark/") >= 0) st.referer = ref;
        changed = true; what = "活动 CK 已获取";
      }
    }
  } catch (e) { log("抓参异常 " + e.message); }
  if (changed) { saveState(st); if (what) captureNotify(st, what); }
  $done({});
}
function onCaptureResponse() {
  const url = $request.url || "";
  const st = loadState();
  let changed = false, what = "";
  try {
    const respHeaders = ($response && $response.headers) || {};
    let cookies = [];
    Object.keys(respHeaders).forEach(k => {
      if (k.toLowerCase() === "set-cookie") cookies = cookies.concat(respHeaders[k]);
    });
    const body = ($response && $response.body) || "";
    if (url.indexOf("/qwhdsso/appTokenLogin") >= 0) {
      const j = tryJSON(body);
      if (j && j.code === "SUCCESS" && j.data && j.data.jwt) {
        st.jwt = j.data.jwt; st.jwtAt = Date.now(); changed = true; what = "登录凭证已更新";
      }
    } else if (/\/biz-orange\/LN\/.+autoLogin/.test(url)) {
      const plain = AES.decryptB64(body.trim(), CRYPTO.respKey, CRYPTO.reqIv);
      const j = tryJSON(plain);
      if (j && j.retCode === "000000") {
        const js = cookies.find(c => c.indexOf("JSESSIONID=") >= 0);
        if (js) { st.appToken = js; st.appTokenAt = Date.now(); changed = true; what = "App CK 已保存"; }
        const un = j.rspBody && j.rspBody.userName;
        if (un && /^1\d{10}$/.test(String(un))) st.phone = String(un);
      }
    } else if (url.indexOf("/qwhdhub/qwhdmark/") >= 0) {
      const tok = cookieVal(cookies, "QWHD_SESSION_TOKEN");
      if (tok) {
        const parts = [];
        const router = cookieVal(cookies, "qwhd_center_router");
        const yx = cookieVal(cookies, "yx");
        if (router) parts.push("qwhd_center_router=" + router);
        if (yx) parts.push("yx=" + yx);
        parts.push("QWHD_SESSION_TOKEN=" + tok);
        st.h5Cookie = parts.join("; "); st.h5Token = tok; st.h5At = Date.now();
        st.referer = url; changed = true; what = "活动 CK 已获取";
      }
    }
  } catch (e) { log("抓参响应异常 " + e.message); }
  if (changed) { saveState(st); if (what) captureNotify(st, what); }
  $done({});
}

// ---------- autoLogin 现签新 app_token ----------
const BLOCKED = { "214100": 2 * 3600e3, "214103": 24 * 3600e3, "213245": 2 * 3600e3, "233031": 10 * 60e3, "420000": 2 * 3600e3 };
async function mintAppToken(st) {
  if (!st.tpl || !st.xk) throw new Error("无自动登录模板，请打开中国移动 App 进一次签到页抓参");
  const now = Date.now();
  if (st.blockedUntil && now < st.blockedUntil)
    throw new Error("登录风控静默中（码 " + (st.blockedCode || "?") + "），暂不自动刷新 CK");
  if (st.mintAt && now - st.mintAt < 10 * 60e3)
    throw new Error("距上次自动登录不足10分钟，跳过刷新");
  const tpl = tryJSON(st.tpl);
  if (tpl && tpl.tel && st.phone && String(tpl.tel) !== st.phone)
    throw new Error("模板手机号与账号不一致，防串号中止");
  st.mintAt = now; saveState(st);
  const url = st.tplUrl || "https://client.app.coc.10086.cn/biz-orange/LN/uamrandcodelogin/autoLogin";
  const path = url.replace(/^https?:\/\/[^/]+/, "");
  const ts = String(now), nonce = String(randInt(10000000, 99999999)), jsid = uuid();
  const xToken = AES.encryptB64(st.xk + "_" + path + "_" + ts + "_" + nonce, CRYPTO.tokKey, CRYPTO.tokIv);
  const headers = {
    "Content-Type": "application/Json", "Accept-Encoding": "deflate",
    "Accept-Language": "zh-Hans-CN;q=1", "User-Agent": st.tplUa || UA_APP,
    "x-token": xToken,
    "xs": md5hex(url + "_" + st.tpl + "_" + CRYPTO.salt),
    "x-sign": md5hex(xToken + "_" + ts + "_" + nonce + "_" + jsid),
    "x-nonce": nonce, "x-time": ts, "x-qen": "14",
    "Cookie": "JSESSIONID=" + jsid + "; UID=placeholder"
  };
  const body = AES.encryptB64(st.tpl, CRYPTO.reqKey, CRYPTO.reqIv);
  const r = await httpReq("POST", url, headers, body);
  const plain = AES.decryptB64((r.body || "").trim(), CRYPTO.respKey, CRYPTO.reqIv);
  const j = tryJSON(plain);
  if (!j) throw new Error("autoLogin 响应解密失败 HTTP" + r.status);
  if (j.retCode !== "000000") {
    if (BLOCKED[j.retCode]) {
      st.blockedUntil = Date.now() + BLOCKED[j.retCode];
      st.blockedCode = j.retCode; saveState(st);
    }
    throw new Error("autoLogin 失败 retCode=" + j.retCode + " " + (j.retDesc || ""));
  }
  const js = setCookies(r).find(c => c.indexOf("JSESSIONID=") >= 0);
  if (!js) throw new Error("autoLogin 成功但未下发 JSESSIONID");
  st.appToken = js; st.appTokenAt = Date.now(); saveState(st);
  log("autoLogin 现签成功");
  return js;
}

// ---------- 换票建立活动会话 ----------
function baseInfo(st) {
  const b = st.base || {};
  let userCheckId = b.userCheckId;
  if (!userCheckId && st.phone) userCheckId = Number(st.phone).toString(16);
  return {
    provinceCode: b.provinceCode || "", cityCode: b.cityCode || "",
    userCheckId: userCheckId || "", carrierOperator: b.carrierOperator || "002",
    appVersionCode: b.appVersionCode || "12.5.9"
  };
}
// 返回 {cookie, referer}；actUrl 为目标活动页
async function establish(st, actUrl, force) {
  const cacheKey = "sess_" + md5hex(actUrl).slice(0, 8);
  const cached = st[cacheKey];
  if (!force && cached && Date.now() - cached.at < 20 * 60e3) return cached;
  if (!st.jwt && !st.appToken && !st.tpl)
    throw new Error("尚未获取 CK，请打开中国移动 App → 我的 → 签到有礼，进签到页一次");
  const loginPage = "https://wx.10086.cn/qwhdsso/login?dlwmh=true&actUrl=" + encodeURIComponent(actUrl);
  const page = await httpReq("GET", loginPage, {
    "Accept": "text/html,application/xhtml+xml", "Accept-Language": "zh-CN,zh-Hans;q=0.9",
    "User-Agent": st.h5Ua || UA_H5
  });
  let m = /loginPath\s*=\s*'([^']+)'/.exec(page.body) || /(\/appTokenLogin\?sid=[^'"\s]+)/.exec(page.body);
  if (!m) throw new Error("登录页未提取到 sid");
  let loginPath = m[1];
  if (loginPath.indexOf("http") !== 0)
    loginPath = "https://wx.10086.cn/qwhdsso" + (loginPath[0] === "/" ? "" : "/") + loginPath;
  const base = baseInfo(st);
  async function tryLogin(jwtToken, token) {
    const payload = Object.assign({}, base, {
      took: randInt(60, 359), jwtToken: jwtToken || null, token: token || ""
    });
    const { json } = await postJSON(loginPath, {
      "Content-Type": "application/json;charset=UTF-8", "Origin": "https://wx.10086.cn",
      "Referer": loginPage, "User-Agent": st.h5Ua || UA_H5
    }, payload);
    return json;
  }
  let j = null;
  if (st.jwt) { j = await tryLogin(st.jwt, ""); if (j.code !== "SUCCESS") j = null; }
  if (!j && st.appToken) { j = await tryLogin(null, st.appToken); if (j.code !== "SUCCESS") j = null; }
  if (!j) {
    await mintAppToken(st);
    j = await tryLogin(null, st.appToken);
    if (j.code !== "SUCCESS") throw new Error("CK 已失效，请重新打开中国移动 App 进签到页抓参（" + (j.msg || j.code) + "）");
  }
  if (j.data && j.data.jwt) { st.jwt = j.data.jwt; st.jwtAt = Date.now(); }
  const dataUrl = j.data && j.data.url;
  if (!dataUrl) throw new Error("换票成功但无活动页 URL");
  // 跟随重定向收集 SESSION_TOKEN
  let url = dataUrl, cookie = null;
  for (let hop = 0; hop < 6; hop++) {
    const r = await httpReq("GET", url, {
      "Accept": "text/html,application/xhtml+xml", "Accept-Language": "zh-CN,zh-Hans;q=0.9",
      "User-Agent": st.h5Ua || UA_H5, "Referer": loginPage
    });
    const cookies = setCookies(r);
    const tokName = cookies.map(c => /([A-Z_]*SESSION_TOKEN)=/.exec(c)).filter(Boolean)[0];
    if (tokName) {
      const parts = [];
      ["qwhd_center_router", "yx"].forEach(n => { const v = cookieVal(cookies, n); if (v) parts.push(n + "=" + v); });
      parts.push(tokName[1] + "=" + cookieVal(cookies, tokName[1]));
      cookie = parts.join("; ");
      break;
    }
    const loc = (r.headers["location"] || [])[0];
    if (r.status >= 300 && r.status < 400 && loc) { url = loc.indexOf("http") === 0 ? loc : "https://wx.10086.cn" + loc; continue; }
    break;
  }
  if (!cookie) throw new Error("活动页未下发 SESSION_TOKEN");
  const sess = { cookie, referer: dataUrl, at: Date.now() };
  st[cacheKey] = sess; saveState(st);
  return sess;
}
const SIGN_PAGE = "https://wx.10086.cn/qwhdhub/qwhdmark/" + ACTIVITY_ID + "?channelId=" + CHANNEL_ID;
async function markPost(st, sess, path, body) {
  const { json } = await postJSON("https://wx.10086.cn/qwhdhub/api/mark/" + path,
    apiHeaders(sess.referer, sess.cookie), body || {});
  return json;
}

// ---------- 签到 + 累计奖励 ----------
async function taskSign(st, lines) {
  let sess = await establish(st, SIGN_PAGE);
  let j = await markPost(st, sess, "mark31/markstatus", {});
  if (j.code !== "SUCCESS") {
    sess = await establish(st, SIGN_PAGE, true);
    j = await markPost(st, sess, "mark31/markstatus", {});
    if (j.code !== "SUCCESS") throw new Error("markstatus 失败 " + (j.msg || j.code));
  }
  const today = todayStr();
  const entry = ((j.data && j.data.markstatus) || []).find(e => String(e.date) === today);
  const signed = entry && (String(entry.status) === "1" || String(entry.status) === "2");
  if (signed) lines.push("签到：今日已签");
  else {
    const d = await markPost(st, sess, "mark31/domark", { date: today });
    if (d.code === "SUCCESS" || d.status === "HAVE_MARKED" || /已签/.test(d.msg || "")) {
      const prize = d.data && d.data.markPrize && d.data.markPrize.name;
      lines.push("签到：成功" + (prize ? "，获得 " + prize : ""));
    } else lines.push("签到：失败 " + (d.msg || d.code));
    j = await markPost(st, sess, "mark31/markstatus", {});
  }
  const acc = j.data && j.data.userinfo && j.data.userinfo.accumulateTimes;
  if (acc !== undefined) lines.push("累计签到 " + acc + " 天");
  // 可领奖励四池判定
  const ids = new Set();
  ((j.data && j.data.taskAwardChance) || []).forEach(t => { if (t && t.id) ids.add(String(t.id)); });
  ["accumulateTaskInfo", "myTaskInfo", "fullmarkTask"].forEach(k => {
    const t = j.data && j.data[k];
    if (!t || !t.id) return;
    if (t.lackDay) return;
    if (String(t.status) === "1") return;
    ids.add(String(t.id));
  });
  for (const id of ids) {
    const a = await markPost(st, sess, "mark31/taskAward/" + id, {});
    const name = a.data && (a.data.prizeName || (a.data.markPrize && a.data.markPrize.name));
    if (a.code === "SUCCESS" || name) lines.push("累计奖励：" + (name || "已领取"));
    else lines.push("累计奖励领取失败 " + (a.msg || a.code));
    await sleep(1200);
  }
  return sess;
}

// ---------- AI豆任务 ----------
async function taskAiBeans(st, sess, lines) {
  sess = sess || await establish(st, SIGN_PAGE);
  const base = "https://wx.10086.cn/qwhdhub/api/mark/task";
  const post = async (path, body, referer) => {
    const { json } = await postJSON(base + path, apiHeaders(referer || sess.referer, sess.cookie), body || {});
    return json;
  };
  const list = await post("/taskList", {});
  if (list.code !== "SUCCESS") throw new Error("taskList 失败 " + (list.msg || list.code));
  const tasks = (list.data && list.data.tasks) || [];
  let beans = 0, done = 0;
  for (const t of tasks) {
    try {
      if (String(t.status) === "1") {
        const a = await post("/getTaskAward", { taskId: t.taskId });
        if (a.data && a.data.awardNum) beans += Number(a.data.awardNum) || 0;
        continue;
      }
      if (String(t.status) !== "0") continue;
      if (t.taskClasifiName === "外部合作区") continue;
      const info = await post("/taskInfo", { taskId: t.taskId });
      const d = info.data || {};
      if (/公众号/.test(info.msg || "")) continue;
      const scan = Math.min(Number(d.scanTime) || 0, 15);
      let ok = false;
      if (d.taskToken && t.jumpUrl && t.jumpUrl.indexOf("hlwyxhdhub") >= 0) {
        // 握手型（hlwyxhdhub）
        const h1 = await postJSON("https://wx.10086.cn/hlwyxhdhub/api/open/_pub/task/getOneTaskInfo",
          apiHeaders(t.jumpUrl, sess.cookie), { jtToken: d.taskToken });
        const cToken = h1.json.data && h1.json.data.cToken;
        if (cToken) {
          await sleep((scan + 1) * 1000);
          const h2 = await postJSON("https://wx.10086.cn/hlwyxhdhub/api/open/_pub/task/openFinish",
            apiHeaders(t.jumpUrl, sess.cookie), { cToken });
          ok = h2.json.code === "SUCCESS";
        }
      } else if (d.taskToken) {
        log("AI豆任务 " + (t.taskName || t.taskId) + " 为 cmlive 握手型，本版跳过");
        continue;
      } else {
        let f = await post("/finishTask", { taskId: t.taskId, taskType: d.taskType });
        if (f.code !== "SUCCESS" && t.jumpUrl) {
          await httpReq("GET", t.jumpUrl, { "User-Agent": UA_H5, "Cookie": sess.cookie }).catch(() => null);
          await sleep((scan + 1) * 1000);
          f = await post("/finishTask", { taskId: t.taskId, taskType: d.taskType }, t.jumpUrl);
        }
        ok = f.code === "SUCCESS" || /已完成|已领取/.test(f.msg || "");
      }
      if (ok) {
        const a = await post("/getTaskAward", { taskId: t.taskId });
        if (a.data && a.data.awardNum) beans += Number(a.data.awardNum) || 0;
        done++;
      }
      await sleep(1000);
    } catch (e) { log("AI豆任务单项失败 " + (t.taskName || "") + " " + e.message); }
  }
  lines.push("AI豆任务：完成 " + done + " 个，领豆 " + beans);
}

// ---------- AI豆兑换话费券（默认关） ----------
async function taskExchange(st, sess, lines) {
  sess = sess || await establish(st, SIGN_PAGE);
  const base = "https://wx.10086.cn/qwhdhub/api/mark/task";
  const post = async (path, body) => (await postJSON(base + path, apiHeaders(sess.referer, sess.cookie), body)).json;
  for (let round = 0; round < 8; round++) {
    const j = await post("/getExchangeList", { channel: "app" });
    if (j.code !== "SUCCESS") throw new Error("getExchangeList 失败 " + (j.msg || j.code));
    const balance = Number(j.data.currentFee) || 0;
    const prizes = (j.data.prizes || [])
      .filter(p => p.status === "WITHOUT" && Number(p.stock) > 100 && Number(p.cost) <= balance)
      .filter(p => /话费券/.test(p.name || "") && !/加赠|0\.5/.test(p.name || ""))
      .sort((a, b) => parseFloat(b.name) - parseFloat(a.name));
    if (!prizes.length) { lines.push("AI豆兑换：余额 " + balance + "，无可兑档位"); return; }
    const p = prizes[0];
    const chk = await post("/checkStock", { prizeId: p.id });
    if (chk.data && Number(chk.data.stock) <= 100) { lines.push("AI豆兑换：" + p.name + " 已抢光"); return; }
    const ex = await post("/exchange", { prizeId: p.id });
    if (ex.code === "SUCCESS") lines.push("AI豆兑换：兑得 " + p.name);
    else { lines.push("AI豆兑换失败：" + p.name + " " + (ex.msg || ex.data || ex.code)); return; }
    await sleep(1000);
  }
}

// ---------- AI豆苗养成记 ----------
async function taskDoumi(st, lines) {
  if (!st.appToken && !st.tpl) throw new Error("豆苗需要 App CK，请先抓参");
  if (!st.appToken) await mintAppToken(st);
  const ACT = 17692, PAGE = "https://dev.coc.10086.cn/coc3/canvas/rightsmarket-h5-canvas/online/2026dmycj";
  const CH = "P00000050508", CH_VISIT = "P00000153856";
  const login = await postJSON("https://dev.coc.10086.cn/coc3/gr/login/ssoRights/userLoginV2", {
    "Content-Type": "application/json;charset=utf-8", "Origin": "https://dev.coc.10086.cn",
    "Referer": PAGE, "User-Agent": UA_H5
  }, { ticket: st.appToken, ticketType: 11, businessType: "RIGHTS_MARKET", wxoaType: "", m1: "", m2: "", s1: "", s2: "", from: "", jsid: st.appToken });
  let token = login.json.data && login.json.data.token;
  if (!token) {
    await mintAppToken(st);
    const retry = await postJSON("https://dev.coc.10086.cn/coc3/gr/login/ssoRights/userLoginV2", {
      "Content-Type": "application/json;charset=utf-8", "Origin": "https://dev.coc.10086.cn",
      "Referer": PAGE, "User-Agent": UA_H5
    }, { ticket: st.appToken, ticketType: 11, businessType: "RIGHTS_MARKET", wxoaType: "", m1: "", m2: "", s1: "", s2: "", from: "", jsid: st.appToken });
    token = retry.json.data && retry.json.data.token;
    if (!token) throw new Error("豆苗登录失败，CK 可能已失效，请重新抓参");
  }
  const H = {
    "Content-Type": "application/json;charset=utf-8", "Origin": "https://dev.coc.10086.cn",
    "Referer": PAGE, "User-Agent": UA_H5, "phone": token
  };
  const B = "https://dev.coc.10086.cn/coc3/coc3-market-activity";
  const post = async (path, body) => (await postJSON(B + path, H, body)).json;
  const jsidM = /JSESSIONID=([^;]+)/.exec(st.appToken || "");
  // 签到
  const sign = await post("/cmpp-manage/task/accumulateSign", {
    taskId: 3115, channelCode: CH, needLimit: 0, wtAc: CH + "_", wtAcId: jsidM ? jsidM[1] : uuid()
  });
  if (sign.resultCode === 0) lines.push("豆苗签到：成功");
  else if (/已签|重复/.test(sign.resultMsg || sign.msg || "") || sign.resultCode === 500 || sign.resultCode === 502)
    lines.push("豆苗签到：今日已签");
  else lines.push("豆苗签到：" + (sign.resultMsg || sign.msg || sign.resultCode));
  // 任务
  const home = await post("/api/activity/slgCredits/getSlgCreditsHomePage", { activityId: ACT });
  const listId = (home.data && home.data.slgTaskListId) || 55;
  const tl = await post("/cmpp-manage/task/getGrowthTaskList", { taskListId: listId });
  let done = 0;
  for (const t of (tl.data || [])) {
    if (Number(t.isFinish) === 1) continue;
    const type = Number(t.taskType);
    if (type !== 1 && type !== 2) continue; // 付费/订购/助力类跳过
    const slugM = /\/online\/([^/?#]+)/.exec(t.unfinishRedirectUrl || "");
    const slug = slugM ? slugM[1] : "2026dmycj";
    let r = type === 1
      ? await post("/cmpp-manage/task/visit", { channelCode: CH_VISIT, visitUrl: slug, taskId: t.taskId })
      : await post("/cmpp-manage/task/share", { channelCode: CH, visitUrl: "2026dmycj", taskId: t.taskId });
    if (r.resultCode === 0 && typeof r.data !== "string") done++;
    else if (typeof r.data === "string" && /频繁/.test(r.data)) {
      await sleep(4000);
      r = await post(type === 1 ? "/cmpp-manage/task/visit" : "/cmpp-manage/task/share",
        type === 1 ? { channelCode: CH_VISIT, visitUrl: slug, taskId: t.taskId }
                   : { channelCode: CH, visitUrl: "2026dmycj", taskId: t.taskId });
      if (r.resultCode === 0 && typeof r.data !== "string") done++;
    }
    await sleep(randInt(800, 2000));
  }
  // 领阳光值气泡
  const home2 = await post("/api/activity/slgCredits/getSlgCreditsHomePage", { activityId: ACT });
  let got = 0;
  for (const b of ((home2.data && home2.data.unreceivedCreditsVOList) || [])) {
    const r = await post("/api/activity/slgCredits/getGrowthBubble", {
      activityId: ACT, creditsRecordId: b.recordId, referer: "2026dmycj", channelNo: CH
    });
    if (r.resultCode === 0) got += Number(b.showNum) || 0;
    await sleep(800);
  }
  const gv = await post("/api/activity/slgCredits/queryGrowthValue", { activityId: ACT });
  lines.push("豆苗任务：完成 " + done + " 个，领阳光值 " + got +
    (gv.data && gv.data.growthValue !== undefined ? "，当前 " + gv.data.growthValue : ""));
}

// ---------- 周三充值日 ----------
const WED_PAGE = "https://wx.10086.cn/hlwyxhdhub/act-wedrecharge/1024101716?pageId=1849008675699650560&channelId=P00000093619";
async function wedSession(st) {
  const sess = await establish(st, WED_PAGE);
  const B = "https://wx.10086.cn/hlwyxhdhub/api/wedrecharge";
  const post = async (path, body) => {
    const r = await httpReq("POST", B + path, apiHeaders(sess.referer, sess.cookie), JSON.stringify(body || {}));
    const j = tryJSON(r.body);
    return j || { code: "TEXT", msg: r.body.slice(0, 60), raw: r.body.trim() };
  };
  const get = async path => {
    const r = await httpReq("GET", B + path, apiHeaders(sess.referer, sess.cookie));
    return tryJSON(r.body) || { code: "TEXT", raw: r.body.trim() };
  };
  await get("/_pub/rec_login");
  await post("/queryActivityInfo", {});
  return { sess, post, get };
}
async function taskWed(st, lines) {
  const { post } = await wedSession(st);
  let info = await post("/querySignActInfo", {});
  if (info.code !== "0" && info.code !== "SUCCESS") throw new Error("周三充值日 querySignActInfo 失败 " + (info.msg || info.code));
  const d = info.data || {};
  if (Number(d.isTodaySign) === 1) lines.push("周三充值日：今日已打卡（连签 " + (d.signTimes || "?") + " 天）");
  else {
    await post("/signFinishTask", { taskId: "llym" });
    info = await post("/querySignActInfo", {});
    if (Number(info.data && info.data.isTodaySign) !== 1) {
      const manual = ((info.data && info.data.taskList) || [])
        .filter(t => Number(t.taskType) === 5 && Number(t.status) !== 2)
        .sort((a, b) => (a.order || 0) - (b.order || 0))[0];
      if (manual) {
        await post("/signFinishTask", { taskId: manual.taskId });
        info = await post("/querySignActInfo", {});
      }
    }
    lines.push(Number(info.data && info.data.isTodaySign) === 1
      ? "周三充值日：打卡成功（连签 " + ((info.data && info.data.signTimes) || "?") + " 天）"
      : "周三充值日：打卡未确认");
  }
  // 任务换次数
  const skip = ["yqyh", "czhf", "llym", "dlhd"];
  for (const t of ((info.data && info.data.taskList) || [])) {
    if (skip.indexOf(t.taskId) >= 0 || Number(t.taskType) === 5) continue;
    if (Number(t.status) === 2) continue;
    let r = await post("/signFinishTask", { taskId: t.taskId });
    if (r.code !== "0" && r.code !== "SUCCESS" && r.raw !== "success")
      r = await post("/finishTask", { taskId: t.taskId });
    await sleep(1000);
  }
  // 拼图抽奖 + 领券
  for (let i = 0; i < 30; i++) {
    const pic = await post("/queryPictureActInfo", {});
    const pd = pic.data || {};
    if (!Number(pd.drawTimes)) break;
    const idx = pd.activeIndex;
    const pieces = (pd.pictureList && pd.pictureList[idx]) || {};
    const total = { 1: 4, 2: 6, 3: 9 }[idx];
    const held = Object.keys(pieces).filter(k => Number(pieces[k]) >= 1).length;
    if (total && held >= total) break; // 当前拼图集齐，保留次数
    const draw = await post("/drawPicture", { round: "dp" + idx });
    if (draw.code !== "0" && draw.code !== "SUCCESS") break;
    await sleep(1200);
  }
  const pic2 = await post("/queryPictureActInfo", {});
  const pd2 = pic2.data || {};
  const roundMap = { 1: "r6", 2: "r5", 3: "r4" };
  const totalMap = { 1: 4, 2: 6, 3: 9 };
  for (const idx of [1, 2, 3]) {
    const pieces = (pd2.pictureList && pd2.pictureList[idx]) || {};
    const held = Object.keys(pieces).filter(k => Number(pieces[k]) >= 1).length;
    if (held >= totalMap[idx]) {
      const rec = await post("/receiveNew", { round: roundMap[idx] });
      if (rec.code === "0" || rec.code === "SUCCESS") {
        const names = ((rec.data && rec.data.actPrizes) || []).map(p => p.prizeName).join("、");
        lines.push("周三充值日领券：" + (names || roundMap[idx] + " 已领取"));
      } else if (!/已领取/.test(rec.msg || ""))
        lines.push("周三充值日领券 " + roundMap[idx] + "：" + (rec.msg || rec.code));
    }
  }
  if (pd2.drawTimes !== undefined) lines.push("周三充值日：剩余抽奖次数 " + pd2.drawTimes);
}
async function taskWedSeckill(st, lines) {
  if (weekdayBJ() !== 3) { lines.push("周三抢券：今天不是周三，跳过"); return; }
  const { post, get } = await wedSession(st);
  const rec = await get("/_pub/rec_login");
  const hours = (rec.data && rec.data.seckillTime) || [8];
  const now = bjNow();
  const target = hours.map(h => { const t = new Date(now); t.setUTCHours(h, 0, 0, 0); return t; })
    .find(t => t.getTime() - now.getTime() > -60000);
  if (!target) { lines.push("周三抢券：今日场次已过"); return; }
  let waitMs = target.getTime() - now.getTime() - 400;
  if (waitMs > 5 * 60e3) { lines.push("周三抢券：距开抢超过5分钟，本次不等待"); return; }
  if (waitMs > 0) await sleep(waitMs);
  for (let i = 0; i < 120; i++) {
    const r = await post("/drawPrize", {});
    if (r.code === "0" || r.code === "SUCCESS") {
      const names = ((r.data && r.data.actPrizes) || []).map(p => p.prizeName).join("、");
      lines.push("周三抢券：抢到 " + (names || "奖品"));
      return;
    }
    if (String(r.code) === "160002") { lines.push("周三抢券：已抢完"); return; }
    if (String(r.code) !== "160001" && i > 20) { lines.push("周三抢券：" + (r.msg || r.code)); return; }
    await sleep(350);
  }
  lines.push("周三抢券：未抢到");
}

// ---------- 周末拓展活动（游戏中心/追剧/掼蛋） ----------
const WEEKEND = [
  { name: "周六游戏中心", page: "https://wx.10086.cn/qwhdhub/diy-client/1126086939?A_C_CODE=pXMkQhEmZ7&channelId=P00000119581",
    comp: "50HQAg0-9YaSW4St7MDT", clockStatus: ["POST", "/qwhdhub/api/diySaturdayGame/getClockInStatus"],
    clockIn: ["POST", "/qwhdhub/api/diySaturdayGame/clockIn"], coin: true },
  { name: "追剧领福利", page: "https://wx.10086.cn/qwhdhub/diy-client/1126082530?A_C_CODE=10hep1ZhkL&channelId=P00000119581",
    comp: "4EC96l0-9btuobajC9Yu", clockStatus: ["GET", "/qwhdhub/api/diyVideoDayRedesign/sign/querySignStatus"],
    clockIn: ["GET", "/qwhdhub/api/diyVideoDayRedesign/sign/doSign"] },
  { name: "全民掼蛋", page: "https://wx.10086.cn/qwhdhub/diy-client/1126090514?A_C_CODE=aEvxYYAV3C&channelId=P00000119581",
    comp: "7M6vIq0-TFMj5T-ZGjks" }
];
async function weekendOne(st, act, doLottery, lines) {
  const sess = await establish(st, act.page);
  const H = apiHeaders(sess.referer, sess.cookie);
  const call = async (method, path, body) => {
    const r = await httpReq(method, "https://wx.10086.cn" + path, H,
      method === "POST" ? JSON.stringify(body || {}) : undefined);
    return tryJSON(r.body) || { code: "TEXT", msg: r.body.slice(0, 60) };
  };
  if (act.clockStatus) {
    const s = await call(act.clockStatus[0], act.clockStatus[1], {});
    const signed = (s.data && (s.data.signed || String(s.data.todaySignFlag) === "1")) || /已签到/.test(s.msg || s.message || "");
    if (signed) lines.push(act.name + "：今日已打卡");
    else {
      const c = await call(act.clockIn[0], act.clockIn[1], {});
      lines.push(act.name + "打卡：" + (c.code === "SUCCESS" ? "成功" : (c.msg || c.message || c.code)));
    }
  }
  // 代币任务
  const list = await call("GET", "/qwhdhub/diyTask/list/" + act.comp);
  let done = 0;
  for (const t of (Array.isArray(list.data) ? list.data : [])) {
    if (t.taskStage !== "UNDO") continue;
    if (/邀请|助力/.test(t.taskName || t.name || "")) continue;
    const f = await call("POST", "/qwhdhub/diyTask/finish/" + (t.taskId || t.id), {});
    if (f.code === "SUCCESS") done++;
    await sleep(800);
  }
  if (done) lines.push(act.name + "任务：完成 " + done + " 个");
  if (!doLottery) return;
  // 抽奖
  for (let i = 0; i < 30; i++) {
    const rem = await call("POST", "/qwhdhub/diyLottery/period/remain/" + act.comp, {});
    const rd = rem.data || {};
    const avail = act.coin ? Math.floor((Number(rd.remainGameVal) || 0) / 10) : (Number(rd.winRemain) || 0);
    if (!avail) { if (i === 0) lines.push(act.name + "抽奖：无可用次数"); break; }
    const lot = await call("GET", "/qwhdhub/diyLottery/lotterySafely/" + act.comp);
    const prize = Array.isArray(lot.data) && lot.data[0] && lot.data[0].prizeName;
    if (lot.code === "SUCCESS" && prize) lines.push(act.name + "抽奖：" + prize);
    else if (lot.code === "NOT_WON" || lot.code === "NO_WON" || /未中奖/.test(lot.msg || ""))
      lines.push(act.name + "抽奖：未中奖");
    else { lines.push(act.name + "抽奖：" + (lot.msg || lot.code)); break; }
    await sleep(1200);
  }
}
async function taskWeekend(st, lines, lotteryOnly) {
  const wd = weekdayBJ();
  for (const act of WEEKEND) {
    const isLotteryDay = act.coin ? wd === 6 : (act.name === "追剧领福利" ? wd === 0 : (wd === 6 || wd === 0));
    if (lotteryOnly && !isLotteryDay) continue;
    try { await weekendOne(st, act, lotteryOnly ? true : false, lines); }
    catch (e) { lines.push(act.name + "失败：" + e.message); }
  }
}

// ---------- 天天大转盘（福建 BASS，非福建号大概率不可用） ----------
async function taskLuck(st, lines) {
  if (!st.fjBearer) {
    lines.push("天天大转盘：未捕获福建站凭证，跳过（需在 App 打开转盘页抓一次；非福建号无此活动）");
    return;
  }
  const B = "https://wap.fj.10086.cn/bass-preferentialAreaServer/luck/";
  const H = { "Authorization": st.fjBearer, "User-Agent": UA_H5 };
  const get = async path => {
    const sep = path.indexOf("?") >= 0 ? "&" : "?";
    const r = await httpReq("GET", B + path + sep + "appId=26&timestamp=" + Date.now(), H);
    return tryJSON(r.body) || { code: "TEXT" };
  };
  const sub = await get("qrySubscription");
  if (String(sub.code) === "401") { lines.push("天天大转盘：凭证已失效，请打开转盘页重新抓参"); return; }
  let idx = await get("index");
  if (String(idx.code) !== "0000") { lines.push("天天大转盘：" + (idx.msg || idx.code)); return; }
  for (const t of ((idx.data && idx.data.taskList) || [])) {
    if (t.complete || Number(t.taskType) === 3) continue; // 好友助力不做
    if (Number(t.taskType) === 5 && t.taskUrl)
      await httpReq("GET", t.taskUrl.replace("{token}", st.fjBearer.replace(/^Bearer\s+/i, "")),
        { "User-Agent": UA_H5 }).catch(() => null);
    await get("doTask/" + t.taskType + "/" + t.id);
    await sleep(randInt(1200, 2000));
  }
  idx = await get("index");
  let count = Number(idx.data && idx.data.surplusLuckCount) || 0;
  let won = [];
  while (count > 0) {
    const j = await get("join");
    if (String(j.code) === "0000") won.push((j.data && j.data.prizeName) || "奖品");
    else break;
    count--;
    await sleep(randInt(1500, 2500));
  }
  lines.push("天天大转盘：" + (won.length ? "抽得 " + won.join("、") : "无次数或未抽中"));
}

// ---------- 限时秒杀（签到有礼，默认关） ----------
async function taskSeckill(st, sess, lines) {
  sess = sess || await establish(st, SIGN_PAGE);
  const B = "https://wx.10086.cn/qwhdhub/api/mark/markSeckill";
  const post = async (path, body) => (await postJSON(B + path, apiHeaders(sess.referer, sess.cookie), body || {})).json;
  const cfg = await post("/secConfig", {});
  const zones = (cfg.data && cfg.data.secKillData && cfg.data.secKillData.secKillZones) || [];
  if (!zones.length) { lines.push("限时秒杀：今日无场次"); return; }
  const stt = await post("/todayMarkStatus", {});
  if (!stt.data || stt.data.markStatus !== "marked") { lines.push("限时秒杀：今日未签到，无资格"); return; }
  const sys = await post("/sysTime", {});
  const offset = (sys.data && sys.data.sysTime) ? Number(sys.data.sysTime) - Date.now() : 0;
  for (const z of zones) {
    if (z.prize && String(z.prize.status) === "1") { lines.push("限时秒杀：本场已中奖"); continue; }
    const start = Number(z.startTime), end = Number(z.endTime);
    const nowSrv = Date.now() + offset;
    if (nowSrv > end) { lines.push("限时秒杀：场次已结束"); continue; }
    if (start - nowSrv > 5 * 60e3) {
      lines.push("限时秒杀：距开抢超过5分钟，本次不等待（开抢时间以 App 为准）");
      continue;
    }
    if (start > nowSrv) await sleep(start - nowSrv - 400);
    for (let i = 0; i < 30; i++) {
      const r = await post("/redeem", { secId: String(z.id), prizeId: String(z.prize && z.prize.id) });
      if (r.code === "SUCCESS" || r.status === "ZONE_TODAY_COMPLETE") {
        lines.push("限时秒杀：抢到 " + ((z.prize && z.prize.name) || "奖品")); break;
      }
      if (r.status === "NOT_TIME_IN") { await sleep(80); continue; }
      if (r.status === "TRAFFIC_LIMITED") { await sleep(350); continue; }
      lines.push("限时秒杀：" + (r.msg || r.status || r.code)); break;
    }
  }
}

// ---------- 灵犀（福利官 / 口令） ----------
async function lingxiAuth(st) {
  if (!st.appToken) await mintAppToken(st);
  const uidM = /UID=([^;]+)/.exec(st.appToken || "");
  const jsM = /JSESSIONID=([^;]+)/.exec(st.appToken || "");
  const tidM = /ticketID=([^;]+)/.exec(st.appToken || "");
  if (!uidM) throw new Error("App CK 缺 UID，请重新抓参");
  const jsid = jsM ? jsM[1] : uuid();
  const r = await httpReq("POST", "https://wx.10086.cn/api/nguac/model/sso/jsession", {
    "Content-Type": "text/plain", "Origin": "https://h.app.coc.10086.cn",
    "Referer": "https://h.app.coc.10086.cn", "User-Agent": UA_H5
  }, JSON.stringify({
    jsessionid: jsid, uid: uidM[1], comment: "SessionServer-unity", path: "/",
    ticketId: tidM ? tidM[1] : "SuZhou"
  }));
  const j = tryJSON(r.body);
  if (!j || String(j.rtnCode) !== "0" || !j.bean || !j.bean.authCode)
    throw new Error("灵犀 authCode 获取失败");
  return { authCode: j.bean.authCode, jsid };
}
async function lingxiChat(st, msg) {
  const { authCode, jsid } = await lingxiAuth(st);
  const body = {
    sessionId: randStr(32, "0123456789abcdef"), msg, type: "2",
    requestId: randStr(16, "0123456789abcdef"), tokenId: jsid,
    extInfo: {
      callId: "lingxi" + randStr(28, "0123456789abcdef"),
      device: { netType: "", osType: "ios", appVersion: "12.5.9", phoneBrand: "apple" },
      scene: {
        brand: "iPhone",
        initPageUrl: "https://wx.10086.cn/website/largemodel/h5new/assistant/index.html",
        latestPageUrl: "https://wx.10086.cn/website/largemodel/h5new/assistant/index.html",
        pageTitle: "灵犀", pageType: "1",
        ext: { entranceType: "前置触点-tab", messageType: "floattab" }
      },
      productExplain: [], orderExplain: [], location: {}, uiState: "FullScreen",
      evaluateStatus: "", evaluateLastTime: ""
    },
    videoEnabled: false, inputType: "CardTouch"
  };
  const r = await httpReq("POST", "https://h.app.coc.10086.cn/lingxi/api/v1/chat", {
    "Content-Type": "application/json", "Accept": "text/event-stream",
    "authtoken": authCode, "sdkappkey": "zgydAppSDK",
    "Origin": "https://wx.10086.cn", "Referer": "https://wx.10086.cn", "User-Agent": UA_H5
  }, JSON.stringify(body));
  return r.body || "";
}
function parseLingxiCard(sse) {
  let text = "", card = null;
  sse.split("\n").forEach(line => {
    line = line.trim();
    if (line.indexOf("data:") !== 0) return;
    const j = tryJSON(line.slice(5).trim());
    const d = j && j.data;
    if (!d) return;
    if (d.type === "Txt" && d.content) {
      text += d.content;
      const m = /<card>([\s\S]*?)<\/card>/.exec(d.content);
      if (m) card = tryJSON(m[1]) || card;
    }
    if (d.cardslots) card = d;
  });
  return { text: text.replace(/<card>[\s\S]*?<\/card>/g, "").trim(), card };
}
async function taskLingxiOfficer(st, lines) {
  const sse = await lingxiChat(st, "灵犀福利官");
  const { text, card } = parseLingxiCard(sse);
  if (/已完成今日|已打卡/.test(text)) { lines.push("灵犀福利官：今日已打卡"); return; }
  const slot = card && card.cardslots && card.cardslots[0];
  const rtnText = slot && slot.rtnText;
  const tokenM = rtnText && /lingxi_sign_token=([^&#]+)/.exec(rtnText);
  if (!tokenM) { lines.push("灵犀福利官：未拿到打卡卡片" + (text ? "（" + text.slice(0, 40) + "）" : "")); return; }
  const days = ["SUNDAY", "MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY"];
  const sess = await establish(st, SIGN_PAGE);
  const { json } = await postJSON("https://wx.10086.cn/qwhdhub/api/diyLxWelfareOfficer/diyFinishClockIn",
    apiHeaders(rtnText, sess.cookie),
    { lxParam: decodeURIComponent(tokenM[1]), channelName: days[weekdayBJ()] + "_ACTIVITY" });
  if (json.code === "SUCCESS") lines.push("灵犀福利官：打卡成功");
  else if (/今日已打卡/.test(json.msg || "")) lines.push("灵犀福利官：今日已打卡");
  else lines.push("灵犀福利官：" + (json.msg || json.code));
}
async function taskLingxiCode(st, lines) {
  const wd = weekdayBJ();
  if (wd !== 2 && wd !== 4) { lines.push("灵犀口令：今天不是周二/周四，跳过"); return; }
  const code = (ARGS.lingxiCode || "").trim();
  if (!code || code.indexOf("{{{") >= 0) {
    lines.push("灵犀口令：未填当日口令（模块参数 lingxiCode），跳过。口令在 10086 公众号/微博当日发布");
    return;
  }
  // 口令领取无公开接口实现，此处走灵犀对话发送口令并回显结果，未经真机验证
  const sse = await lingxiChat(st, code);
  const { text, card } = parseLingxiCard(sse);
  const slot = card && card.cardslots && card.cardslots[0];
  lines.push("灵犀口令：已发送「" + code + "」" +
    (slot ? "，收到卡片：" + (slot.cardName || slot.topText || "请到 App 查看") : "") +
    (text ? "；回复：" + text.slice(0, 60) : "") + "。请到 App 我的卡券确认是否到账");
}

// ---------- 福利中心（领券中心 touch.10086.cn） ----------
async function taskVoucher(st, lines) {
  if (!st.phone) throw new Error("福利中心需要手机号，请先抓参");
  if (!st.appToken) await mintAppToken(st);
  const uidM = /UID=([^;]+)/.exec(st.appToken || "");
  if (!uidM) throw new Error("App CK 缺 UID，请重新抓参");
  const uid = uidM[1];
  const KEY = "043AOQGK6ykklyZA";
  const enc1 = obj => AES.encryptB64(JSON.stringify(obj), KEY, KEY);
  const enc2 = obj => b64encode(strBytes(AES.encryptB64(JSON.stringify(obj), KEY, KEY)));
  const dec2 = s => tryJSON(AES.decryptB64(bytesToUtf8(b64decode(s)), KEY, KEY));
  const msgId = () => enc2({ v: String(Date.now()) + randStr(12, "0123456789") });
  const base = st.base || {};
  const init = await httpReq("POST", "https://touch.10086.cn/i/v1/cust/initMessage?" + Date.now(), {
    "Content-Type": "application/json", "User-Agent": UA_H5,
    "Referer": "https://touch.10086.cn/i/mobile/mycoupons.html"
  }, JSON.stringify({
    data: enc1({
      UID: uid, sign: hmacMd5hex("", "B3A128FA" + uid + "B3A128FA"),
      deviceInfo: {
        sb: "iPhone", sn: "", osType: "ios", packageName: "com.greenpoint.iphone.mc10086",
        imei: "", loginProvince: base.provinceCode || "", loginCity: base.cityCode || ""
      }
    }),
    channel: "12"
  }));
  const initJ = tryJSON(init.body);
  const sessCookie = setCookies(init).find(c => c.indexOf("jsessionid-cmcc") >= 0);
  if (!initJ || initJ.retCode !== "000000" || !sessCookie)
    throw new Error("福利中心 initMessage 失败 " + ((initJ && initJ.retCode) || init.status));
  const cookie = sessCookie.split(";")[0];
  const phoneEnc = encodeURIComponent(AES.encryptB64(st.phone, KEY, KEY));
  const H = {
    "Content-Type": "application/json", "User-Agent": UA_H5, "Cookie": cookie,
    "Referer": "https://touch.10086.cn/i/mobile/vouchercent.html", "x-requested-with": "XMLHttpRequest"
  };
  const qry = await httpReq("POST", "https://touch.10086.cn/i/v1/cust/couponQry/" + phoneEnc, H, JSON.stringify({
    inParam: enc2({
      busiType: "jx", areaCode: base.provinceCode || "", channelId: "11", loginNo: st.phone,
      loginType: "0", isQuality: "0", obtainBusi: "lqzx", recommendChannel: "11"
    }),
    msgId: msgId()
  }));
  const qryJ = tryJSON(qry.body);
  if (!qryJ || qryJ.retCode !== "000000") throw new Error("福利中心查券失败 " + ((qryJ && qryJ.retCode) || qry.status));
  const out = qryJ.data && qryJ.data.outParam ? dec2(qryJ.data.outParam) : null;
  const batches = [];
  ((out && out.busiData) || []).forEach(b => (b.batchInfo || []).forEach(x => batches.push(x)));
  const now = Date.now();
  const cand = batches.filter(b =>
    Number(b.userObtainNum || 0) === 0 &&
    !/充值|首充|开通|助力|满/.test(b.cardName || "") &&
    !/5GB|10GB/.test(b.cardName || "") &&
    (!b.obtainEffTime || now >= Number(b.obtainEffTime)) &&
    (!b.obtainExpTime || now <= Number(b.obtainExpTime)));
  if (!cand.length) { lines.push("福利中心：无可领免费券"); return; }
  let got = [];
  for (const b of cand.slice(0, 10)) {
    const rec = await httpReq("POST", "https://touch.10086.cn/i/v1/cust/couponReceive/" + phoneEnc, H, JSON.stringify({
      inParam: enc2({
        loginNo: st.phone, loginType: "0", channelId: "11", oprType: "2",
        batchID: b.batchID, areaCode: "100", payCode: "11"
      }),
      msgId: msgId()
    }));
    const recJ = tryJSON(rec.body);
    if (recJ && recJ.retCode === "000000") got.push(b.cardName || b.batchID);
    await sleep(800);
  }
  lines.push("福利中心：" + (got.length ? "领得 " + got.join("、") : "未领到（可能已领过）"));
}

// ---------- 分发 ----------
async function runTask(name) {
  const st = loadState();
  const lines = [];
  const run = async (label, fn) => {
    try { await fn(); }
    catch (e) {
      log(label + " 失败：" + e.message);
      lines.push(label + "失败：" + e.message);
    }
  };
  if (name === "main") {
    let sess = null;
    if (argOn("sign", true)) await run("签到", async () => { sess = await taskSign(st, lines); });
    if (argOn("aiBeans", true)) await run("AI豆任务", () => taskAiBeans(st, sess, lines));
    if (argOn("exchange", false)) await run("AI豆兑换", () => taskExchange(st, sess, lines));
    if (argOn("doumi", true)) await run("AI豆苗", () => taskDoumi(st, lines));
    if (argOn("wed", true)) await run("周三充值日", () => taskWed(st, lines));
    if (argOn("weekend", true)) await run("周末拓展", () => taskWeekend(st, lines, false));
    if (argOn("luck", true)) await run("天天大转盘", () => taskLuck(st, lines));
    if (argOn("voucher", true)) await run("福利中心", () => taskVoucher(st, lines));
    if (argOn("seckill", false)) await run("限时秒杀", () => taskSeckill(st, sess, lines));
  } else if (name === "lingxiOfficer") {
    if (argOn("lingxiOfficer", true)) await run("灵犀福利官", () => taskLingxiOfficer(st, lines));
  } else if (name === "lingxiCode") {
    if (argOn("lingxiCodeOn", true)) await run("灵犀口令", () => taskLingxiCode(st, lines));
  } else if (name === "satLottery") {
    if (argOn("satGame", true)) await run("周六游戏中心抽奖", () => taskWeekend(st, lines, true));
  } else if (name === "sunLottery") {
    if (argOn("weekend", true)) await run("周日抽奖", () => taskWeekend(st, lines, true));
  } else if (name === "wedSeckill") {
    if (argOn("wed", true)) await run("周三抢券", () => taskWedSeckill(st, lines));
  } else {
    lines.push("未知任务 " + name);
  }
  saveState(st);
  if (lines.length) notify("执行完成", lines.join("\n"));
  $done();
}
(function main() {
  const captureOn = argOn("capture", true);
  if (typeof $response !== "undefined" && $response) {
    if (captureOn) onCaptureResponse(); else $done({});
  } else if (typeof $request !== "undefined" && $request && $request.url) {
    if (captureOn) onCaptureRequest(); else $done({});
  } else {
    runTask(ARGS.task || "main").catch(e => {
      notify("执行异常", e.message);
      $done();
    });
  }
})();
