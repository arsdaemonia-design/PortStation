# PortStation

Launcher y gestor local de preservación de descompilaciones y ports nativos. Cada release publica paquetes para **Windows x64** (`.zip` y `.exe`), **Linux x86_64 / Steam Deck** (`.tar.gz`), **macOS ARM64** (`.dmg`) y **Android ARM64** (`.apk`).

## Características principales

- **Catálogo curado de proyectos comunitarios:** 281 fichas de repositorios en GitHub, GitLab y Forgejo. Catálogo sincronizable remotamente con ports, recompilaciones estáticas y descompilaciones nativas.
- **Escáner Heurístico Inteligente:** Detección automática de ejecutables, firmas y carpetas de ports.
- **Sincronización Dinámica de Catálogo:** Actualizaciones del catálogo de juegos (`ports_db.json`) directamente desde GitHub sin requerir una nueva instalación de la app.
- **Actualización asistida de PortStation en Windows:** Descarga el ejecutable desde la release, comprueba su SHA-256 y usa un auxiliar para cerrar, reemplazar y volver a abrir la app.
- **Hash SHA-256 y VirusTotal:** Calcula hashes locales y consulta su reputación. Con tu propia clave gratuita, cada descarga del catálogo se comprueba; si VirusTotal no la conoce, se le envía el paquete (hasta 650 MB) y se te avisa antes de extraerlo si hay detecciones. Los paquetes enviados se comparten con los socios de VirusTotal. Nunca se envían ROMs ni otros archivos tuyos. Un resultado limpio no garantiza que un binario sea seguro.
- **Descargas y paquetes protegidos:** Solo se descarga de las releases del repositorio registrado. Se rechazan paquetes con enlaces simbólicos, rutas que salgan de la carpeta o nombres típicos de malware, y se avisa si incluyen scripts.
- **Dos interfaces:** PortCave Clásico y Cinema Modern.
- **Personalización de Arte y Metadatos:** Carátulas, artes de disco/cartucho y notas técnicas.
- **Navegación Total con Gamepad:** Soporte integrado para mandos Xbox, PlayStation y mandos genéricos.
- **Game Station:** 45 consolas clásicas; tú eliges cuáles se muestran. En Windows, PortStation instala y configura RetroArch y sus cores; en Linux y macOS usa tu RetroArch y descarga los cores. También puedes usar emuladores propios (Dolphin, PCSX2, RPCS3, Cemu…), que detecta en las carpetas habituales. No incluye ni descarga ROMs o BIOS. Las carátulas se buscan en tu PC con la lista pública de libretro y solo se descargan las que coinciden; se pueden desactivar. En **Android** (teléfonos y tabletas, 37 consolas con GameCube como máximo) los juegos se abren en RetroArch, que debes instalar tú: PortStation descarga cada core y te guía para instalarlo.
- **Big Picture:** Vista a pantalla completa para la tele, manejada con mando o flechas (F11). Puede abrirse sola al iniciar.
- **PAD+ (Windows):** Conexión opcional con [PAD+](https://github.com/arsdaemonia-design/PADPlus) para usar mandos de Switch y DirectInput.

## Estructura del Proyecto

- `src/`: Interfaz moderna construida con React 18, TypeScript, Vite y Lucide Icons.
- `src-tauri/`: Backend nativo en Rust con SQLite, motor heurístico de escaneo y sincronización con GitHub.
- `src-tauri/ports_db.json`: Catálogo curado de ports comunitarios.

### Actualizar PortStation en Windows

1. Abre **Configuración → Actualización de PortStation** y pulsa **Actualizar y reiniciar**.
2. Confirma la operación. PortStation descarga el ejecutable de la release y compara su SHA-256 con el digest publicado por GitHub.
3. La app se cierra. Un auxiliar espera a que el proceso termine, conserva la copia anterior como `PortStation.exe.previous`, instala la nueva y vuelve a abrir PortStation.

La carpeta de PortStation debe permitir escritura. Si está en una ubicación protegida o la release no publica un digest verificable, usa el ZIP manual: cierra PortStation, extrae el paquete y reemplaza `PortStation.exe` en la carpeta original. No abras la copia directamente desde Descargas, porque eso deja la versión anterior intacta.

En Linux, descarga el `.tar.gz`, cierra PortStation, extrae el ejecutable y reemplaza la copia existente. En macOS, abre el `.dmg` y arrastra PortStation a Aplicaciones. En Android se descarga el `.apk` y se instala desde el sistema; Android solicitará confirmar la instalación. El botón asistido de reemplazo se limita a Windows en esta versión.

**Android, desde la 0.1.8 o anteriores:** aquellas versiones se firmaron con claves temporales, así que hay que desinstalar PortStation una última vez antes de instalar la 0.1.9. Exporta antes tu respaldo JSON. Las siguientes se actualizarán con normalidad.

Las versiones anteriores no reciben notificaciones push cuando PortStation está cerrada. Las versiones que ya incluyen el chequeo de actualizaciones consultan GitHub al abrirse y muestran la actualización disponible; para instalar el auxiliar hace falta actualizar manualmente a una release que lo incluya una vez.

## Desarrollo

### Requisitos
- Node.js 18+
- Rust (Cargo) y herramientas de compilación de C++ (MSVC / Build Tools)

### Comandos
```bash
npm install
npm run dev          # Desarrollo frontend
npm run tauri dev    # Ejecutar en entorno de escritorio Tauri
npm run build        # Compilar frontend
cargo test --manifest-path src-tauri/Cargo.toml --lib # Pruebas unitarias
```

Para probar la interfaz desde otro dispositivo de una red de confianza, define `PORTSTATION_LAN=1` antes de `npm run dev`. Por defecto el servidor de desarrollo solo es accesible desde este equipo.

### Publicar una release

1. La primera vez, ejecuta `scripts/setupAndroidSigning.ps1` y guarda los tres secretos que indica en GitHub. Conserva una copia del keystore: sin él, Android no podrá actualizar la app.
2. Sube la misma versión en `package.json`, `src-tauri/Cargo.toml` y `src-tauri/tauri.conf.json`.
3. Publica el tag `vX.Y.Z`. La release solo se crea si compilan las cuatro plataformas. Para una prueba sin publicar, lanza el workflow a mano desde la pestaña Actions.
