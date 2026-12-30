const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const http = require("node:http");
const { initializeSocket } = require("../config/socket");

const server = http.createServer();
const io = initializeSocket(server);
let origin;

before(async () => {
  await new Promise((resolve, reject) => {
    server.listen(0, "127.0.0.1", resolve);
    server.once("error", reject);
  });
  origin = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  await new Promise((resolve) => io.close(resolve));
});

test("Socket.IO polling handshake allows the production Vercel origin and does not require namespace auth yet", async () => {
  const response = await fetch(`${origin}/socket.io/?EIO=4&transport=polling`, {
    headers: { Origin: "https://pothseba-frontend.vercel.app" },
  });
  const body = await response.text();

  assert.equal(response.status, 200);
  assert.equal(response.headers.get("access-control-allow-origin"), "https://pothseba-frontend.vercel.app");
  assert.equal(response.headers.get("access-control-allow-credentials"), "true");
  assert.ok(body.startsWith("0{"), "Engine.IO should return its polling open packet");
});

test("Socket.IO rejects an unconfigured polling origin", async () => {
  const response = await fetch(`${origin}/socket.io/?EIO=4&transport=polling`, {
    headers: { Origin: "https://untrusted.example" },
  });

  assert.equal(response.status, 400);
  assert.equal(response.headers.get("access-control-allow-origin"), null);
});

test("Socket.IO WebSocket transport completes its Engine.IO open handshake", async (t) => {
  if (typeof WebSocket === "undefined") return t.skip("This Node.js runtime has no built-in WebSocket client");
  const socket = new WebSocket(`${origin.replace("http", "ws")}/socket.io/?EIO=4&transport=websocket`);
  try {
    const packet = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("WebSocket open packet timed out")), 2000);
      socket.addEventListener("message", (event) => {
        clearTimeout(timer);
        resolve(String(event.data));
      }, { once: true });
      socket.addEventListener("error", () => {
        clearTimeout(timer);
        reject(new Error("WebSocket transport failed"));
      }, { once: true });
    });
    assert.ok(packet.startsWith("0{"), "Engine.IO should return its WebSocket open packet");
  } finally {
    socket.close();
  }
});
