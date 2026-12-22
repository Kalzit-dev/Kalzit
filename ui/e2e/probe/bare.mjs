// Temporary: a bare server without any Kalzit code, with Kalzit's policy headers.
import http from "node:http";

const csp = (ancestors) =>
  `default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self'; worker-src 'self' blob:; frame-src 'self' blob:; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors ${ancestors}`;

function pdf() {
  const text = "BT /F1 48 Tf 40 700 Td (PROBE PDF) Tj ET 1 0 0 rg 40 300 400 300 re f";
  const parts = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
    `<< /Length ${text.length} >>\nstream\n${text}\nendstream`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ];
  let out = "%PDF-1.4\n";
  const at = [];
  parts.forEach((part, i) => {
    at.push(out.length);
    out += `${i + 1} 0 obj\n${part}\nendobj\n`;
  });
  const xref = out.length;
  out += `xref\n0 6\n0000000000 65535 f \n${at.map((n) => `${String(n).padStart(10, "0")} 00000 n \n`).join("")}`;
  return `${out}trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
}

const PDF_JS = `
const note = [];
window.__note = note;
const look = (when, frame) => {
  const one = { when };
  try { one.document = frame.contentDocument === null ? "null" : "there"; } catch (e) { one.document = String(e); }
  try {
    const d = frame.contentDocument;
    if (d) Object.assign(one, { url: d.URL.slice(0, 12), type: d.contentType, ready: d.readyState, elements: d.querySelectorAll("*").length, html: d.documentElement?.outerHTML.slice(0, 200) });
  } catch (e) { one.error = String(e); }
  try { one.href = frame.contentWindow.location.href.slice(0, 12); } catch (e) { one.href = String(e).slice(0, 90); }
  note.push(one);
};
document.addEventListener("securitypolicyviolation", (e) => note.push({ when: "violation event", directive: e.effectiveDirective, blocked: e.blockedURI }));
note.push({ pdfViewerEnabled: navigator.pdfViewerEnabled, mime: navigator.mimeTypes.length });
(async () => {
  const kind = new URLSearchParams(location.search).get("kind");
  const frame = document.createElement("iframe");
  frame.style.cssText = "width:700px;height:500px;border:2px solid black";
  frame.addEventListener("load", () => look("load event", frame));
  frame.addEventListener("error", () => look("error event", frame));
  const answer = await fetch("/file.pdf");
  const blob = await answer.blob();
  frame.src = kind === "url" ? "/framed.pdf" : URL.createObjectURL(new Blob([blob], { type: "application/pdf" }));
  document.body.append(frame);
  setTimeout(() => { look("after 4 s", frame); window.__done = true; }, 4000);
})();`;

// Reads that are still under way when the page is closed, as an app's pages have them.
const APP_JS = `
document.querySelector("h1").textContent = "ready";
for (const ms of [0, 20, 60, 150, 400, 900]) fetch("/api/slow?ms=" + ms).catch(() => {});`;

export async function bareServer() {
  const arrived = new Map();
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, "http://x");
    arrived.set(req.url, (arrived.get(req.url) ?? 0) + 1);
    const own = url.searchParams.get("ancestors") === "self" ? "'self'" : "'none'";
    const send = (type, body, policy = csp(own)) => {
      res.writeHead(200, {
        "content-type": type,
        "content-security-policy": policy,
        "x-content-type-options": "nosniff",
        "cross-origin-opener-policy": "same-origin",
        ...(url.pathname.endsWith(".js") ? { "cache-control": "public, max-age=31536000" } : { "cache-control": "no-store" }),
      });
      res.end(body);
    };
    if (url.pathname === "/file.pdf") return send("application/pdf", pdf());
    if (url.pathname === "/framed.pdf") return send("application/pdf", pdf(), csp("'self'"));
    if (url.pathname === "/pdf.js") return send("text/javascript", PDF_JS);
    if (url.pathname === "/app.js") return send("text/javascript", APP_JS);
    if (url.pathname === "/api/slow") {
      setTimeout(() => send("application/json", "{}"), Number(url.searchParams.get("ms")));
      return;
    }
    const script = url.pathname === "/pdf" ? "pdf.js" : "app.js";
    send("text/html", `<!doctype html><title>probe</title><link rel="icon" href="data:,"><h1>probe</h1><script src="/${script}"></script>`);
  });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  return { url: `http://127.0.0.1:${server.address().port}`, arrived, close: () => server.close() };
}
