import { createHash } from "node:crypto";
import { readdir, readFile, writeFile } from "node:fs/promises";
import { join, relative, sep } from "node:path";

const outputDirectory = new URL("../dist/", import.meta.url);
const rootPath = outputDirectory.pathname.replace(/^\/(.:\/)/, "$1");

async function filesBelow(directory) {
    const entries = await readdir(directory, { withFileTypes: true });
    const files = [];
    for (const entry of entries) {
        const fullPath = join(directory, entry.name);
        if (entry.isDirectory()) files.push(...await filesBelow(fullPath));
        else if (entry.name !== "sw.js") files.push(fullPath);
    }
    return files;
}

const files = (await filesBelow(rootPath)).sort();
const hash = createHash("sha256");
for (const file of files) hash.update(await readFile(file));
const cacheName = `power-atlas-${hash.digest("hex").slice(0, 12)}`;
const assets = ["./", ...files.map((file) => `./${relative(rootPath, file).split(sep).join("/")}`)];

const serviceWorker = `const CACHE_NAME = ${JSON.stringify(cacheName)};
const ASSETS = ${JSON.stringify(assets, null, 4)};

self.addEventListener("install", (event) => {
    event.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.addAll(ASSETS)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
    event.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((key) => key.startsWith("power-atlas-") && key !== CACHE_NAME).map((key) => caches.delete(key)))).then(() => self.clients.claim()));
});

// Page and data: network first, so updates and newly published records appear on the next visit;
// the cached copy is used when offline. Hashed assets and icons: cache first (they never change in place).
self.addEventListener("fetch", (event) => {
    if (event.request.method !== "GET") return;
    const url = new URL(event.request.url);
    if (url.origin !== self.location.origin) return;
    const fresh = event.request.mode === "navigate" || url.pathname.includes("/data/") || url.pathname.endsWith(".webmanifest");
    const store = (response) => { if (response.ok) { const copy = response.clone(); caches.open(CACHE_NAME).then((cache) => cache.put(event.request, copy)); } return response; };
    if (fresh) {
        event.respondWith(fetch(event.request, { cache: "no-cache" }).then(store).catch(() => caches.match(event.request, { ignoreSearch: true }).then((cached) => cached || caches.match("./index.html"))));
        return;
    }
    event.respondWith(caches.match(event.request).then((cached) => cached || fetch(event.request).then(store)));
});
`;

await writeFile(join(rootPath, "sw.js"), serviceWorker, "utf8");
console.log(`Packaged offline PWA with ${assets.length} cached paths (${cacheName}).`);
