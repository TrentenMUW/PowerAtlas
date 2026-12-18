// Power Atlas desktop shell.
// Serves the built web app (dist/) over a private app:// protocol so fetch() of the data files works
// exactly as it does on a web host, and opens citation links in the user's normal browser.
const { app, BrowserWindow, Menu, net, protocol, shell } = require("electron");
const path = require("node:path");
const { pathToFileURL } = require("node:url");

const scheme = "app";
const host = "power-atlas";
const distDirectory = path.join(__dirname, "..", "dist");
const startUrl = `${scheme}://${host}/index.html`;

protocol.registerSchemesAsPrivileged([{ scheme, privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: false } }]);

function serveDist() {
    protocol.handle(scheme, (request) => {
        const url = new URL(request.url);
        const relative = decodeURIComponent(url.pathname).replace(/^\/+/, "") || "index.html";
        const filePath = path.normalize(path.join(distDirectory, relative));
        // Never serve anything outside the bundled app folder.
        if (url.host !== host || !filePath.startsWith(distDirectory + path.sep)) return new Response("Not found", { status: 404 });
        return net.fetch(pathToFileURL(filePath).toString());
    });
}

function createWindow() {
    const window = new BrowserWindow({
        width: 1440,
        height: 900,
        minWidth: 360,
        minHeight: 500,
        backgroundColor: "#111315",
        title: "Power Atlas",
        icon: path.join(__dirname, "icon.png"),
        show: false,
        autoHideMenuBar: true,
        webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true }
    });
    window.once("ready-to-show", () => window.show());

    // Citation and source links open in the default browser, never inside the app.
    window.webContents.setWindowOpenHandler(({ url }) => {
        if (/^https?:\/\//i.test(url)) shell.openExternal(url);
        return { action: "deny" };
    });
    window.webContents.on("will-navigate", (event, url) => {
        if (url.startsWith(`${scheme}://${host}/`)) return;
        event.preventDefault();
        if (/^https?:\/\//i.test(url)) shell.openExternal(url);
    });

    window.loadURL(startUrl);
    return window;
}

if (!app.requestSingleInstanceLock()) {
    app.quit();
} else {
    app.on("second-instance", () => {
        const [window] = BrowserWindow.getAllWindows();
        if (window) { if (window.isMinimized()) window.restore(); window.focus(); }
    });
    app.whenReady().then(() => {
        Menu.setApplicationMenu(Menu.buildFromTemplate([
            { label: "File", submenu: [{ role: "quit" }] },
            { label: "View", submenu: [{ role: "reload" }, { role: "togglefullscreen" }, { type: "separator" }, { role: "resetZoom" }, { role: "zoomIn" }, { role: "zoomOut" }, { type: "separator" }, { role: "toggleDevTools" }] },
            { label: "Help", submenu: [{ label: "About Power Atlas", click: () => app.showAboutPanel() }] }
        ]));
        app.setAboutPanelOptions({ applicationName: "Power Atlas", applicationVersion: app.getVersion() });
        serveDist();
        createWindow();
        app.on("activate", () => { if (!BrowserWindow.getAllWindows().length) createWindow(); });
    });
    app.on("window-all-closed", () => { if (process.platform !== "darwin") app.quit(); });
}
