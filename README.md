# Bitxisoise

Diario de tomas, pañales y peso de la bebé. Es una web estática alojada en GitHub Pages con una base de datos compartida en Firebase (Firestore). Los dos veis lo mismo al momento, y funciona sin conexión: los cambios se sincronizan cuando vuelve.

## Archivos

| Archivo | Para qué sirve |
|---|---|
| `index.html` | La página |
| `app.js` | Toda la lógica y la conexión con Firebase |
| `firebase-config.js` | **Lo tienes que rellenar tú** con los datos de tu proyecto |
| `firestore.rules` | Reglas de seguridad: **pon vuestros dos correos** y pégalas en Firebase |
| `manifest.webmanifest`, `sw.js`, `icon.svg`, `icon-192.png`, `icon-512.png`, `apple-touch-icon.png` | Para instalarla en el móvil como una app y que abra sin conexión |

## Puesta en marcha

### 1. Crear el proyecto en Firebase
1. Entra en https://console.firebase.google.com y pulsa **Añadir proyecto**. Ponle de nombre `bitxisoise`; Google Analytics no hace falta.
2. **Authentication** → Comenzar → pestaña *Método de inicio de sesión* → **Correo electrónico/contraseña** → Habilitar → Guardar.
3. En Authentication, pestaña **Usuarios** → *Añadir usuario*. Crea uno con tu correo y otro con el de tu mujer, cada uno con su contraseña.
4. **Firestore Database** → Crear base de datos → ubicación en Europa (por ejemplo `eur3`) → **modo de producción**.
5. En Firestore, pestaña **Reglas**: borra lo que haya, pega el contenido de `firestore.rules` con vuestros dos correos (en minúsculas) y pulsa **Publicar**.
6. Pulsa el engranaje → **Configuración del proyecto** → *Tus apps* → icono **`</>`** (web) → nombre `Bitxisoise` → *Registrar app*. No marques Firebase Hosting.
7. Copia los valores de `firebaseConfig` que aparecen y pégalos en `firebase-config.js`, sustituyendo cada `PEGA_AQUI`.

> La `apiKey` de Firebase no es secreta: puede estar en GitHub sin problema. Lo que protege los datos son las reglas del paso 5.

### 2. Subirla a GitHub Pages
1. En https://github.com/new crea un repositorio público llamado `bitxisoise`.
2. Pulsa **Add file → Upload files**, elige todos los archivos (todos van sueltos, sin carpetas; desde el iPhone puedes seleccionarlos todos a la vez en Archivos) y pulsa **Commit changes**.
3. Ve a **Settings → Pages**. En *Source* elige *Deploy from a branch*, rama `main`, carpeta `/ (root)`, y pulsa **Save**.
4. En uno o dos minutos estará en `https://TU_USUARIO.github.io/bitxisoise/`.
5. Vuelve a Firebase → Authentication → **Configuración → Dominios autorizados** → *Añadir dominio* → `TU_USUARIO.github.io`.

### 3. Traer los datos que ya tenéis
1. En el diario de Claude: **Ajustes → Copia de seguridad → Copiar datos**.
2. En Bitxisoise: entra, ve a **Ajustes → Copia de seguridad**, pega el texto y pulsa **Importar copia**.

Hazlo una sola vez, desde un solo móvil. Si lo repites no se duplica nada: los registros se identifican por su id.

### 4. Instalarla en los dos móviles
- **iPhone:** abre la dirección en Safari → botón Compartir → **Añadir a pantalla de inicio**.
- **Android:** ábrela en Chrome → menú ⋮ → **Instalar app**.

Cada uno entra con su correo y su contraseña. La sesión se queda guardada.

## Cambios futuros
Para actualizar la app, sustituye los archivos en GitHub (Add file → Upload files). Cerrad y volved a abrir la app para ver la versión nueva. Los datos no se tocan: viven en Firebase.

## Si algo falla
- **"Sin permiso: revisa las reglas de Firestore"**: el correo con el que has entrado no coincide con el de las reglas. Revísalo, en minúsculas, y vuelve a publicar.
- **Se queda en la pantalla del elefante**: `firebase-config.js` todavía tiene `PEGA_AQUI` o algún valor está mal copiado.
- **"Correo o contraseña incorrectos"**: comprueba el usuario en Authentication → Usuarios. Desde ahí también puedes restablecer la contraseña.

El plan gratuito de Firebase (Spark) sobra de largo para dos personas.
