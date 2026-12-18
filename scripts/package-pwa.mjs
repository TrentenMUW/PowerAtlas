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

self.addEventListener("fetch", (event) => {
    if (event.request.method !== "GET") return;
    event.respondWith(caches.match(event.request).then((cached) => cached || fetch(event.request).then((response) => {
        if (response.ok && new URL(event.request.url).origin === self.location.origin) {
            const copy = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(event.request, copy));
        }
        return response;
    }).catch(() => event.request.mode === "navigate" ? caches.match("./index.html") : undefined)));
});
`;

await writeFile(join(rootPath, "sw.js"), serviceWorker, "utf8");
console.log(`Packaged offline PWA with ${assets.length} cached paths (${cacheName}).`);
