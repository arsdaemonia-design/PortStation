# PortStation

[![Descargas](https://img.shields.io/github/downloads/arsdaemonia-design/PortStation/total?label=descargas&color=d847ee&labelColor=0b0f17)](https://github.com/arsdaemonia-design/PortStation/releases)

**[Ver el sitio](https://arsdaemonia-design.github.io/PortStation/)** · **[Descargar](https://github.com/arsdaemonia-design/PortStation/releases/latest)** · [English](#english)

Un launcher gratis para tus ports nativos y tus consolas clásicas, en Windows, Linux, macOS y Android.

![Explorar Ports en PortStation](docs/img/portada.jpg)

Un **port nativo** es un juego de consola que la comunidad ha recompilado o reescrito para que corra directamente en tu equipo, sin emulador. PortStation los reúne en un catálogo, te ayuda a descargarlos y ordena los que ya tienes.

> PortStation **no incluye ni descarga juegos, ROMs ni BIOS**. Casi todos los ports necesitan los archivos del juego original, que aportas tú.

## Descargar

| Sistema | Archivo | Tamaño |
|---|---|---|
| **Windows** (64 bits) | [`.exe`](https://github.com/arsdaemonia-design/PortStation/releases/latest/download/PortStation-windows-x64.exe), listo para abrir | 44 MB |
| | [`.zip`](https://github.com/arsdaemonia-design/PortStation/releases/latest/download/PortStation-windows-x64.zip) | 30 MB |
| **Linux / Steam Deck** (x86_64) | [`.tar.gz`](https://github.com/arsdaemonia-design/PortStation/releases/latest/download/PortStation-linux-x86_64.tar.gz) | 31 MB |
| **macOS** (Apple Silicon) | [`.dmg`](https://github.com/arsdaemonia-design/PortStation/releases/latest/download/PortStation-macos-arm64.dmg) | 32 MB |
| **Android** (ARM64) | [`.apk`](https://github.com/arsdaemonia-design/PortStation/releases/latest/download/PortStation-android-arm64.apk) | 50 MB |

En Windows no hay instalador: deja el `.exe` en una carpeta tuya donde se pueda escribir. Si Windows dice «editor desconocido», es porque no tiene firma digital. Puedes comprobar cada archivo con [`SHA256SUMS.txt`](https://github.com/arsdaemonia-design/PortStation/releases/latest/download/SHA256SUMS.txt).

## Empezar

1. Abre PortStation y pulsa **Elegir carpeta** para que reconozca los ports que ya tengas.
2. ¿Ninguno? Entra en **Explorar Ports**, abre una ficha y descarga el archivo que te marca para tu sistema.
3. Sigue las instrucciones del repositorio de ese port para añadir los archivos de tu juego.

## Qué hace

- **Explorar Ports:** 634 proyectos de la comunidad, agrupados en 516 juegos (catálogo 2.28.0). Filtra por consola y por el sistema donde corren. El catálogo se actualiza sin reinstalar la app.
- **Biblioteca:** encuentra tus ports, busca sus carátulas y te deja editar portadas, discos, cartuchos y notas.
- **Game Station:** 45 consolas clásicas para tus ROMs.
  - En Windows instala y configura RetroArch y sus cores.
  - En Linux y macOS usa tu RetroArch y descarga los cores.
  - También detecta emuladores como Dolphin, PCSX2, RPCS3 o Cemu.
  - En Android son 37 consolas y los juegos se abren en RetroArch, que instalas tú.
- **Big Picture (F11):** pantalla completa para la tele, con mando o flechas.
- **Mandos:** toda la app se maneja con mandos de Xbox, PlayStation o genéricos. En Windows también se conecta con [PAD+](https://github.com/arsdaemonia-design/PADPlus) para los de Switch.
- **Dos interfaces:** PortCave y Cinema.

La interfaz está en español.

## Seguridad y privacidad

- Solo descarga de las releases del repositorio registrado. Rechaza paquetes con enlaces simbólicos, rutas que salgan de la carpeta o nombres típicos de malware, y avisa si traen scripts.
- Con tu propia clave gratuita de VirusTotal, comprueba cada descarga del catálogo. Si VirusTotal no la conoce, le envía el paquete (hasta 650 MB), que se comparte con sus socios.
- **Nunca envía tus ROMs ni otros archivos tuyos.**
- Un resultado limpio no garantiza que un programa sea seguro.
- Las carátulas de Game Station se buscan en tu PC con la lista pública de libretro y solo se descargan las que coinciden. Se puede desactivar.

## Actualizar

**Windows**

1. Abre **Configuración → Actualización de PortStation** y pulsa **Actualizar y reiniciar**.
2. Confirma la operación. PortStation descarga el ejecutable de la release y compara su SHA-256 con el digest publicado por GitHub.
3. La app se cierra. Un auxiliar espera a que el proceso termine, conserva la copia anterior como `PortStation.exe.previous`, instala la nueva y vuelve a abrir PortStation.

La carpeta de PortStation debe permitir escritura. Si está en una ubicación protegida o la release no publica un digest verificable, usa el ZIP manual: cierra PortStation, extrae el paquete y reemplaza `PortStation.exe` en la carpeta original. No abras la copia directamente desde Descargas, porque eso deja la versión anterior intacta.

En Linux, descarga el `.tar.gz`, cierra PortStation, extrae el ejecutable y reemplaza la copia existente. En macOS, abre el `.dmg` y arrastra PortStation a Aplicaciones. En Android se descarga el `.apk` y se instala desde el sistema; Android solicitará confirmar la instalación. El botón asistido de reemplazo se limita a Windows en esta versión.

**Android, desde la 0.1.8 o anteriores:** aquellas versiones se firmaron con claves temporales, así que hay que desinstalar PortStation una última vez antes de instalar la 0.1.9. Exporta antes tu respaldo JSON. Las siguientes se actualizarán con normalidad.

## Desarrollo

### Requisitos
- Node.js 18+
- Rust (Cargo) y herramientas de compilación de C++ (MSVC / Build Tools)

### Estructura

- `src/`: interfaz en React 18, TypeScript y Vite.
- `src-tauri/`: programa en Rust con SQLite, escáner y sincronización con GitHub.
- `src-tauri/ports_db.json`: catálogo de ports.

### Comandos
```bash
npm install
npm run dev          # Desarrollo frontend
npm run tauri dev    # Ejecutar en entorno de escritorio Tauri
npm run build        # Compilar frontend
cargo test --manifest-path src-tauri/Cargo.toml --lib # Pruebas unitarias
```

Para probar la interfaz desde otro dispositivo de una red de confianza, define `PORTSTATION_LAN=1` antes de `npm run dev`. Por defecto el servidor de desarrollo solo es accesible desde este equipo.

### Actualizar el sitio

El sitio está en `docs/`. Cuando cambie el catálogo, regenera los datos de la portada con `node scripts/buildSiteCatalog.cjs`.

### Publicar una release

1. La primera vez, ejecuta `scripts/setupAndroidSigning.ps1` y guarda los tres secretos que indica en GitHub. Conserva una copia del keystore: sin él, Android no podrá actualizar la app.
2. Sube la misma versión en `package.json`, `src-tauri/Cargo.toml` y `src-tauri/tauri.conf.json`.
3. Publica el tag `vX.Y.Z`. La release solo se crea si compilan las cuatro plataformas. Para una prueba sin publicar, lanza el workflow a mano desde la pestaña Actions.

Las marcas, consolas y carátulas son de sus dueños. PortStation no tiene relación con ellos.

## Apoya a Skaso

Si te gusta lo que hago, puedes invitarme un café. Es un apoyo voluntario a mi trabajo como creador: todo seguirá siendo gratis y no se paga por juegos, ports ni mods.

**[Invítame un café en Ko-fi](https://ko-fi.com/I8J82DBPFP)**

---

## English

**[Website](https://arsdaemonia-design.github.io/PortStation/)** · **[Download](https://github.com/arsdaemonia-design/PortStation/releases/latest)** (the app is in Spanish)

A free launcher for your native ports and classic consoles, on Windows, Linux, macOS and Android.

A **native port** is a console game that the community has recompiled or rewritten to run directly on your device, with no emulator. PortStation gathers them in one catalog, helps you download them and organizes the ones you already have.

> PortStation **does not include or download games, ROMs or BIOS**. Almost every port needs the files of the original game, which you provide.

**Download:** [Windows](https://github.com/arsdaemonia-design/PortStation/releases/latest/download/PortStation-windows-x64.exe) · [Linux / Steam Deck](https://github.com/arsdaemonia-design/PortStation/releases/latest/download/PortStation-linux-x86_64.tar.gz) · [macOS, Apple Silicon](https://github.com/arsdaemonia-design/PortStation/releases/latest/download/PortStation-macos-arm64.dmg) · [Android](https://github.com/arsdaemonia-design/PortStation/releases/latest/download/PortStation-android-arm64.apk)

- **Explorar Ports (Explore):** 634 community projects, grouped into 516 games (catalog 2.28.0), with filters by console and by the system they run on.
- **Game Station:** 45 classic consoles for your ROMs, through RetroArch or your own emulators. 37 on Android.
- **Big Picture (F11):** full screen for the TV, with a controller or the arrow keys.
- **Careful downloads:** only from the registered repository, with optional VirusTotal checks using your own free key. Your ROMs are never sent.

**Support Skaso:** If you like what I do, you can buy me a coffee. It is a voluntary way to support my work as a creator: everything stays free, and you are not paying for games, ports or mods. [Ko-fi](https://ko-fi.com/I8J82DBPFP)

PortStation is not affiliated with Nintendo, Sony, Sega or Microsoft. Trademarks and covers belong to their owners.
