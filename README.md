<div align="center">

<img src="assets/icon.png" width="96" alt="Clone To">

# Clone To

**Run several accounts of the same app at the same time.**
**Usa varias cuentas de la misma app al mismo tiempo.**

[English](#english) · [Español](#español)

*Made by Matías Vásquez Gatica*

<p>
<a href="https://github.com/MatiasVasquez23/clone-to/releases/latest/download/Clone-To-Windows.exe"><img alt="Windows" src="https://img.shields.io/badge/Windows-Download%20%C2%B7%20Descargar-0078D4?style=for-the-badge&logo=windows&logoColor=white"></a>
<a href="https://github.com/MatiasVasquez23/clone-to/releases/latest/download/Clone-To-macOS-AppleSilicon.dmg"><img alt="macOS (Apple silicon)" src="https://img.shields.io/badge/macOS%20%28Apple%20silicon%29-Download%20%C2%B7%20Descargar-000000?style=for-the-badge&logo=apple&logoColor=white"></a>
<a href="https://github.com/MatiasVasquez23/clone-to/releases/latest/download/Clone-To-macOS-Intel.dmg"><img alt="macOS (Intel)" src="https://img.shields.io/badge/macOS%20%28Intel%29-Download%20%C2%B7%20Descargar-555555?style=for-the-badge&logo=apple&logoColor=white"></a>
<a href="https://github.com/MatiasVasquez23/clone-to/releases/latest/download/Clone-To-Linux.AppImage"><img alt="Linux" src="https://img.shields.io/badge/Linux-Download%20%C2%B7%20Descargar-E95420?style=for-the-badge&logo=linux&logoColor=white"></a>
</p>
<sub>One click, no account needed · Un clic, sin cuenta · <a href="../../releases/latest">All downloads / Todas las descargas</a></sub>

</div>

---

## English

Clone To makes an **independent copy** of a desktop app (Claude, Slack, Discord, Teams, VS Code, Notion…) with its own name, its own icon and its own session. Log into a personal account in one and a work account in the other, side by side, with no signing out.

Each clone is a separate app: it has its own taskbar/Dock entry, can be pinned anywhere, and opens **without Clone To running**. Clone To is only needed to create or edit clones.

### Download

Grab the installer for your system from the **[latest release](../../releases/latest)**:

| System | File | Install |
|---|---|---|
| Windows 10/11 | `Clone-To-…-Windows-Setup.exe` | Double-click. It installs in one step and opens. |
| macOS (Intel and Apple silicon) | `Clone-To-…-macOS-arm64.dmg` / `…-x64.dmg` | Open the `.dmg` and drag Clone To to Applications. |
| Linux | `Clone-To-…-Linux-x86_64.AppImage` or `.deb` | AppImage: `chmod +x` and run. Deb: `sudo apt install ./Clone-To-….deb` |

> **Unsigned builds.** The installers are not code-signed yet, so the system may warn you the first time.
> Windows: *More info → Run anyway*. macOS: right-click the app → *Open*, or run `xattr -cr "/Applications/Clone To.app"` once.

### How to use

1. Open Clone To and press **New clone**.
2. Pick the app (we list the ones you have installed) and give the clone a name.
3. Choose its icon: the original, the original with a color badge, your own logo, or an emoji.
4. Press **Create clone**. It shows up in your Desktop / Start menu / Launchpad / applications menu.
5. Open it and sign in with the other account. Repeat for as many accounts as you need.

You can change the language in **Settings → Language** (Automatic, Español, English).

### Chrome with extensions (for example, Claude)

In **New clone**, open the **Chrome extensions** tab: Clone To finds the extensions you already have in Chrome on its own. Tick the one you want and it creates a separate Chrome with its **own profile**, own icon and own taskbar button. The first time you open it, each extension's store page opens: press **Add to Chrome** and sign in with the other account. After that it stays saved, so you can use your personal account in your normal Chrome and your work account in the clone, at the same time. The extensions are the original ones from the Chrome Web Store, so they update on their own. (An extension keeps its session in the Chrome profile, which is why a profile is cloned and not the extension files.)


### Updates

Clone To checks GitHub Releases for new versions and updates itself.

- **Windows and Linux (AppImage):** the update downloads in the background and installs when you close Clone To, or right away with **Restart and update**. Your clones are not touched.
- **macOS and Linux (.deb):** the app is not code-signed / cannot replace itself, so it tells you a new version exists and opens the download page.
- Turn automatic downloads off in **Settings → Updates**, and use **Check for updates** whenever you want.

Versions before 1.0.1 do not include the updater: install 1.0.1 or newer once and it updates itself from then on.

### Platform status

| | Windows | macOS | Linux |
|---|---|---|---|
| Independent clone (own name + icon) | ✅ real copy of the app with the icon/name embedded | ✅ signed copy of the `.app` | ✅ launcher (`.desktop`) with its own profile |
| Tested on real hardware | ✅ | ⚠️ not yet | ⚠️ not yet |
| Automated tests (CI) | ✅ | ✅ | ✅ |

macOS and Linux are built and unit-tested by CI, but the clone flow has only been verified end to end on Windows. Reports are very welcome.

### Build from source

```bash
git clone <this repository>
cd clone-to
npm install
npm start            # run in development
npm test             # unit tests
npm run test:e2e     # UI test (needs xvfb on Linux)
npm run dist:win     # or dist:mac / dist:linux → installers in ./dist
```

Windows also has `./build-win.ps1 -Install`, which tests, builds and installs in one go.

### Releasing (maintainers)

Run `.\publicar-version.ps1 "What changed"` (Windows). It runs the tests, bumps the version, tags it and pushes; GitHub Actions builds the three installers and attaches them to a release, and installed copies update themselves. Manually: `npm version patch`, then `git tag vX.Y.Z && git push origin main vX.Y.Z`.

### Adding a language

Copy `src/i18n/locales/en.js` to `src/i18n/locales/<code>.js`, translate the values (keep the `{placeholders}`), set `_name`, and register it in `src/i18n/index.js`. A unit test checks that every language has the same keys.

### License

[MIT](LICENSE) © Matías Vásquez Gatica

---

## Español

Clone To crea una **copia independiente** de una aplicación de escritorio (Claude, Slack, Discord, Teams, VS Code, Notion…) con su propio nombre, su propio icono y su propia sesión. Inicia sesión con tu cuenta personal en una y con la de trabajo en la otra, lado a lado y sin cerrar sesión.

Cada clon es una app aparte: tiene su propio botón en la barra de tareas o el Dock, se puede anclar donde quieras y se abre **sin tener Clone To abierto**. Clone To solo hace falta para crear o editar clones.

### Descarga

Baja el instalador para tu sistema desde la **[última versión](../../releases/latest)**:

| Sistema | Archivo | Instalación |
|---|---|---|
| Windows 10/11 | `Clone-To-…-Windows-Setup.exe` | Doble clic. Se instala en un paso y se abre. |
| macOS (Intel y Apple silicon) | `Clone-To-…-macOS-arm64.dmg` / `…-x64.dmg` | Abre el `.dmg` y arrastra Clone To a Aplicaciones. |
| Linux | `Clone-To-…-Linux-x86_64.AppImage` o `.deb` | AppImage: `chmod +x` y ejecútalo. Deb: `sudo apt install ./Clone-To-….deb` |

> **Instaladores sin firmar.** Todavía no están firmados con certificado, así que el sistema puede avisarte la primera vez.
> Windows: *Más información → Ejecutar de todas formas*. macOS: clic derecho en la app → *Abrir*, o ejecuta una vez `xattr -cr "/Applications/Clone To.app"`.

### Cómo se usa

1. Abre Clone To y pulsa **Nuevo clon**.
2. Elige la app (listamos las que tienes instaladas) y ponle un nombre al clon.
3. Elige su icono: el original, el original con una insignia de color, tu propio logo o un emoji.
4. Pulsa **Crear clon**. Aparece en el Escritorio, el menú Inicio, Launchpad o el menú de aplicaciones.
5. Ábrelo e inicia sesión con la otra cuenta. Repite para todas las cuentas que necesites.

El idioma se cambia en **Ajustes → Idioma** (Automático, Español, English).

### Chrome con extensiones (por ejemplo, Claude)

En **Nuevo clon**, abre la pestaña **Extensiones de Chrome**: Clone To encuentra solo las extensiones que ya tienes en Chrome. Marca la que quieras y crea un Chrome aparte con **perfil propio**, su propio icono y su propio botón en la barra de tareas. La primera vez que lo abres se abre la página de cada extensión en la tienda: pulsa **Agregar a Chrome** e inicia sesión con la otra cuenta. Queda guardado, así que puedes usar tu cuenta personal en tu Chrome normal y la de trabajo en el clon, al mismo tiempo. Las extensiones son las originales de la Chrome Web Store, por eso se actualizan solas. (Una extensión guarda su sesión en el perfil de Chrome; por eso se clona el perfil y no los archivos de la extensión.)

### Actualizaciones

Clone To revisa las Releases de GitHub y se actualiza solo.

- **Windows y Linux (AppImage):** la actualización se descarga en segundo plano y se instala al cerrar Clone To, o al momento con **Reiniciar y actualizar**. Tus clones no se tocan.
- **macOS y Linux (.deb):** la app no está firmada / no puede reemplazarse sola, así que te avisa que hay una versión nueva y abre la página de descarga.
- Puedes desactivar la descarga automática en **Ajustes → Actualizaciones** y usar **Buscar actualización** cuando quieras.

Las versiones anteriores a la 1.0.1 no traen el actualizador: instala la 1.0.1 o una más nueva una vez y desde ahí se actualiza sola.

### Estado por plataforma

| | Windows | macOS | Linux |
|---|---|---|---|
| Clon independiente (nombre + icono propios) | ✅ copia real de la app con icono y nombre incrustados | ✅ copia firmada del `.app` | ✅ lanzador (`.desktop`) con perfil propio |
| Probado en equipo real | ✅ | ⚠️ aún no | ⚠️ aún no |
| Pruebas automáticas (CI) | ✅ | ✅ | ✅ |

macOS y Linux se compilan y prueban en CI, pero el flujo completo de clonado solo se ha verificado de punta a punta en Windows. Los reportes son muy bienvenidos.

### Compilar desde el código

```bash
git clone <este repositorio>
cd clone-to
npm install
npm start            # ejecutar en desarrollo
npm test             # pruebas unitarias
npm run test:e2e     # prueba de interfaz (necesita xvfb en Linux)
npm run dist:win     # o dist:mac / dist:linux → instaladores en ./dist
```

En Windows también existe `./build-win.ps1 -Install`, que prueba, compila e instala de una vez.

### Publicar una versión (mantenedor)

Ejecuta `.\publicar-version.ps1 "Qué cambió"` (Windows): corre las pruebas, sube el número de versión, crea la etiqueta y la envía; GitHub Actions compila los tres instaladores y los adjunta a una Release, y las copias instaladas se actualizan solas. A mano: `npm version patch` y luego `git tag vX.Y.Z && git push origin main vX.Y.Z`.

### Añadir un idioma

Copia `src/i18n/locales/en.js` a `src/i18n/locales/<código>.js`, traduce los valores (conserva los `{marcadores}`), pon `_name` y regístralo en `src/i18n/index.js`. Una prueba unitaria comprueba que todos los idiomas tengan las mismas claves.

### Licencia

[MIT](LICENSE) © Matías Vásquez Gatica
