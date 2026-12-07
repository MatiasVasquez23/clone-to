<div align="center">

<img src="assets/icon.png" width="96" alt="Clone To">

# Clone To

**Run several accounts of the same app at the same time.**
**Usa varias cuentas de la misma app al mismo tiempo.**

[English](#english) · [Español](#español)

*Made by Matías Vásquez Gatica*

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

Push a tag and GitHub Actions builds the three installers and attaches them to a release:

```bash
git tag v1.0.0 && git push origin v1.0.0
```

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

Sube una etiqueta y GitHub Actions compila los tres instaladores y los adjunta a una Release:

```bash
git tag v1.0.0 && git push origin v1.0.0
```

### Añadir un idioma

Copia `src/i18n/locales/en.js` a `src/i18n/locales/<código>.js`, traduce los valores (conserva los `{marcadores}`), pon `_name` y regístralo en `src/i18n/index.js`. Una prueba unitaria comprueba que todos los idiomas tengan las mismas claves.

### Licencia

[MIT](LICENSE) © Matías Vásquez Gatica
