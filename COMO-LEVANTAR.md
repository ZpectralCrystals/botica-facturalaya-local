# Cómo levantar FacturalaYa local

Instrucciones para encender la aplicación en macOS, usarla a diario, detenerla y cuidar sus datos.

El alcance actual es operación local. SUNAT/SIRE, WhatsApp y bancos/billeteras externas quedan [solo documentados](docs/MAPA-INTEGRACIONES-EXCLUIDAS.md); no necesitas sus credenciales para levantar o probar el sistema. Se conservan registros y pagos manuales.

## 1. Requisitos

- macOS con Terminal.
- Node.js 24 o posterior y npm.
- Conexión a Internet solo para instalar dependencias la primera vez.

El repositorio fija Node 24 en `.nvmrc`. Si usas `nvm`, abre Terminal y ejecuta:

```bash
cd "/Users/gg/Documents/ChatGPT/boticaa"
nvm install
nvm use
node --version
npm --version
```

Si no usas `nvm`, instala Node.js 24 o posterior y abre una Terminal nueva.

## 2. Instalar e iniciar por primera vez

En Terminal:

```bash
cd "/Users/gg/Documents/ChatGPT/boticaa"
npm ci
npm run dev
```

Deja esa ventana de Terminal abierta mientras usas la aplicación. Cuando Next.js indique que está listo, abre en el navegador:

**http://127.0.0.1:3000**

La aplicación escucha en `127.0.0.1`: funciona desde este Mac. No está publicada para otros equipos de la red.

Comprueba que el servidor está respondiendo con:

```bash
curl http://127.0.0.1:3000/health
```

Una respuesta `{"status":"ok"}` indica que Next.js está disponible.

La primera vez aparecerá **Crear administrador local**. Crea una cuenta propia para esta copia y guarda su contraseña en un lugar seguro. Esta cuenta es independiente del acceso de FacturalaYa en Internet. En los siguientes inicios aparecerá el formulario para iniciar sesión.

### Credenciales del clon local

- **Correo del administrador:** el que ingresaste al crear la cuenta local.
- No hay usuario ni contraseña predeterminados. En el primer inicio, la pantalla pide crear la cuenta administradora local con el nombre, correo y contraseña que elijas.
- Esa cuenta solo sirve para esta copia local; no reutiliza ni almacena las credenciales de FacturalaYa.
- **Contraseña:** la que se definió al crear esa cuenta. La aplicación guarda solo su hash; no puede mostrarse ni recuperarse desde la base de datos.
- **Clave predeterminada:** no existe. El clon no reutiliza la contraseña de la cuenta web de FacturalaYa.

No guardes contraseñas reales en este documento versionado. Usa un gestor de contraseñas. Si olvidaste la contraseña local, consulta la sección de problemas comunes.

Ya dentro, el administrador puede abrir **Gestión de Usuarios** para crear cuentas locales. Cada colaborador debe tener una contraseña nueva de al menos 8 caracteres y uno o más módulos asignados. Desactivar la cuenta cierra sus sesiones.

### Puesta en marcha mínima del negocio

Antes de operar, completa estos pasos con datos propios:

1. En **Configuración del negocio**, guarda nombre comercial y, si corresponde, RUC, dirección y teléfono.
2. En **Sucursales y almacenes**, revisa la sucursal y el almacén activos. Crea ubicaciones adicionales solo si las necesitas.
3. En **Formas de pago**, activa los medios que realmente aceptarás. Configura condiciones de crédito si venderás a plazo.
4. En **Inventario**, crea categorías y productos, define unidad, afectación tributaria, precios y stock inicial. Configura lotes cuando aplique.
5. Registra clientes y proveedores que usarás en ventas y compras. Importa archivos propios solo después de revisar la vista previa.
6. En **Personaliza tus comprobantes**, revisa series, diseño, sucursal y tamaño de papel antes de imprimir.
7. Crea colaboradores locales y asigna únicamente los módulos/acciones que necesitan.
8. Valida el flujo completo en una base separada para no mezclar pruebas con datos operativos. Primero detén el servidor normal con `Control + C`; luego inicia:

   ```bash
   BOTICA_DB_PATH="$PWD/.data/prueba.sqlite" npm run dev
   ```

   Abre `http://127.0.0.1:3000`, crea otro administrador local y prueba compra → stock → venta → abono → Caja/CxC. Detén esa instancia con `Control + C` y vuelve a iniciar con tu comando normal (incluye el mismo `BOTICA_DB_PATH` si configuraste uno).
9. Descarga un respaldo desde Administración y guarda también una copia privada de `.data` con la app detenida.

Sin sucursal operativa y productos activos no se puede completar el flujo de POS. Los datos de la cuenta web de FacturalaYa no se importan ni sirven para iniciar esta copia. No hagas ventas ficticias en la base operativa.

### Comprobar funcionamiento sin modificar tu base

```bash
npm test
npm run check
npm run test:http
```

El último comando levanta una copia temporal del build en un puerto libre, crea datos ficticios, verifica nueve recorridos por API y elimina esa copia al terminar. No utiliza el servidor del puerto 3000 ni la base `.data/botica.sqlite`. Ejecuta `npm run check` de nuevo antes si cambió el código de la aplicación. La [guía de pruebas funcionales](docs/PRUEBAS-FUNCIONALES.md) explica resultados, evidencia de navegador y límites de cobertura.

Para recorrer pantallas con datos desechables, después de tener el build actualizado:

```bash
npm run acceptance:ui
```

Terminal mostrará otra URL, un correo y una contraseña aleatoria de prueba. Abre esa URL e inicia sesión con esa cuenta; no uses las credenciales de tu instalación habitual. El script prepara por API un producto, proveedor y dos compras USD de ejemplo. Puedes recorrer allí los módulos. `Control + C` detiene y elimina la copia; también expira a los 60 minutos. No sustituye al servidor normal ni guarda cambios en tus datos operativos. Detalle en [Pruebas funcionales](docs/PRUEBAS-FUNCIONALES.md#levantar-el-entorno-de-aceptación-ui).

### Datos mínimos para recorrer los módulos

Usa la base de prueba del paso 8 y datos ficticios o autorizados. Sin registros de origen, una pantalla puede abrir, pero sus reportes y operaciones seguirán vacíos.

| Módulo | Carga para probar el recorrido local |
|---|---|
| Ventas e inventario | Sucursal/almacén, serie, producto activo con unidad/precio/IGV/stock, cliente y medio de pago. Prueba venta, abono, historial, anulación y restauración de stock. |
| Compras y CxP | Proveedor, producto asociado y compra de ejemplo. Recibe la compra, revisa stock/kardex y registra un pago. |
| Caja y CxC | Activa apertura de turno si corresponde. Registra cobros y egresos; prueba venta al crédito, abono y estado de cuenta. |
| Restaurante | Productos de carta, una mesa, estación de preparación y medio de cobro. Prueba pedido, avance de preparación y cobro. |
| Hotel | Tipo/habitación, tarifa y huésped. Prueba reserva, adelanto, estancia, abono y check-out. |
| Taller | Tipo de equipo, serie de órdenes, cliente/equipo y servicio; añade repuesto con stock si aplica. Prueba avance y entrega. |
| Divisas | Productos USD/EUR vinculados y tasa local. Prueba compra/venta, saldo, kardex y asiento PEN de Caja. |
| Guías | Destinatario, ruta, artículos/cantidades y transporte si aplica. Guarda y prepara una guía local; no se envía a SUNAT. |
| Reportes y libros | Crea primero ventas, compras y movimientos en la base de prueba; limita el reporte a un período con registros. SIRE es vista local, no presentación fiscal. |

El recorrido valida operaciones internas, no paridad con FacturalaYa ni todos los cálculos fiscales. Las diferencias y casos del negocio aún sin cotejo están en [el mapa de módulos](docs/FLUJOS-MODULOS.md). Las integraciones excluidas no bloquean la aceptación local.

Consulta también la [lista de cierre funcional](docs/CIERRE-FUNCIONAL.md) para ver los recorridos de aceptación y las decisiones pendientes antes de usar el clon en operación.

### Consulta opcional de RUC en Compras

La consulta de datos del proveedor usa el servicio de terceros [APIS.NET.PE](https://www.apis.net.pe/api-consulta-ruc.html). Para habilitarla, solicita un token en ese proveedor y configúralo como variable privada del servidor:

```text
APIS_NET_PE_RUC_TOKEN=tu_token_del_proveedor
```

Guárdala en `.env.local` (puedes tomar `.env.example` como referencia), nunca en código, documentos compartidos ni una variable `NEXT_PUBLIC_*`. Si `.env.local` ya existe, agrega la línea sin reemplazar sus demás valores. Reinicia `npm run dev` después de cambiarla. Sin token, la consulta queda deshabilitada y el resto de Compras sigue funcionando. Al pulsar **Consultar datos del RUC**, solo se envía el número de RUC al proveedor; los datos se precargan para que los revises antes de guardar. El proveedor externo no es SUNAT y esta función no valida oficialmente estado tributario, comprobantes, firma ni CDR.

### Publicar un catálogo local

Desde **Inventario → Catálogo en línea**, crea un catálogo, escribe el número de WhatsApp con código de país, elige productos activos y guarda el borrador. Pulsa **Publicar** para activar `/catalog/<enlace>`. La página muestra precios vigentes del inventario y abre WhatsApp con una consulta preparada. No procesa pedidos ni pagos. Mientras se ejecute en `127.0.0.1`, la URL funciona en este Mac; compartirla con clientes externos requiere alojar la aplicación en una dirección pública y accesible.

## 3. Encenderla en los siguientes usos

Abre Terminal y ejecuta:

```bash
cd "/Users/gg/Documents/ChatGPT/boticaa"
npm run dev
```

Abre **http://127.0.0.1:3000** e inicia sesión con la cuenta local. Tus datos siguen en el mismo Mac aunque cierres el navegador.

## 4. Apagarla

Vuelve a la ventana de Terminal donde corre Next.js y pulsa **Control + C**. Esto detiene el servidor; conserva la base de datos.

## 5. Modo de producción

Para compilar y encender la versión de producción local:

```bash
cd "/Users/gg/Documents/ChatGPT/boticaa"
npm ci
npm run build
npm run start
```

Abre **http://127.0.0.1:3000**. Detén el servidor con **Control + C**. Para volver al modo normal de desarrollo, usa `npm run dev`.

## 6. Datos y respaldos

La base de datos se crea automáticamente en:

```text
.data/botica.sqlite
```

Contiene cuentas locales, productos, clientes, ventas y movimientos; mantenla privada. La carpeta `.data` no se versiona en Git.

SQLite puede mantener archivos auxiliares de transacciones junto a la base. Detén el servidor con **Control + C** y respalda toda la carpeta `.data`:

```bash
mkdir -p "$HOME/Documents/respaldos-botica"
cp -R .data "$HOME/Documents/respaldos-botica/botica-data"
```

Guarda el respaldo en un lugar privado. Si configuraste `BOTICA_DB_PATH`, la copia debe incluir la carpeta que contiene esa base SQLite y sus archivos auxiliares. Para restaurarlo, detén la aplicación, renombra la carpeta actual para conservarla, copia la carpeta respaldada en su ruta original y enciende la aplicación otra vez. Con la ruta predeterminada `.data`, estos comandos sirven:

```bash
mv .data .data-anterior
cp -R "$HOME/Documents/respaldos-botica/botica-data" .data
```

También puedes descargar un respaldo JSON desde **Administración del negocio → Respaldo completo**. Incluye productos, categorías, ventas con asignaciones de lotes, movimientos, registros, auditorías operativas, contadores y adjuntos; excluye hashes de contraseñas/PIN/enlaces, sesiones e intentos de acceso. Exportación y restauración admiten archivos versión 2 de hasta 25 MB; si la exportación supera ese tamaño, el sistema la rechaza y debes copiar la carpeta de datos completa. Para restaurar JSON, selecciona el archivo, revisa el resumen y escribe `RESTAURAR`. El servidor comprueba relaciones, configuración de negocio y firmas de adjuntos antes de cambiar datos. Se reemplazan datos operativos y configuración del negocio; se conservan las cuentas, permisos, sesiones y auditoría administrativa locales. Antes de reemplazar, el servidor guarda otra copia privada junto a SQLite (por defecto en `.data/restore-backups/`). Respaldos v1 no se pueden importar porque no incluyen asignaciones de lotes de ventas.

Si restauras en un Mac nuevo, instala primero las dependencias con `npm ci`.

Puedes elegir otra ruta de base de datos antes de iniciar:

```bash
BOTICA_DB_PATH="$HOME/Documents/botica.sqlite" npm run dev
```

Usa siempre la misma ruta para conservar los datos. Si cambias entre esa ruta y la predeterminada, verás bases distintas.

## 7. Problemas comunes

**`npm: command not found` o Node demasiado antiguo**
Instala Node.js 24 o posterior. Con `nvm`, usa `nvm install` y `nvm use` desde la carpeta del proyecto.

**`Cannot find module` después de clonar o actualizar**
Desde la carpeta del proyecto ejecuta `npm ci`.

**El puerto 3000 ya está ocupado**
Inicia el servidor en otro puerto:

```bash
npm run dev -- --port 3001
```

Abre **http://127.0.0.1:3001**. Usa ese mismo puerto en el navegador.

**Olvidaste la contraseña local**
La pantalla de acceso no ofrece recuperación de contraseña; usa el comando local siguiente antes de considerar reemplazar la base de datos.

Si olvidaste la contraseña del administrador local, puedes cambiarla sin borrar el negocio. Detén el servidor, abre una terminal en la carpeta del proyecto y ejecuta:

```bash
npm run admin:reset-password
```

Escribe el correo del administrador y la nueva contraseña dos veces; la contraseña no se muestra mientras se escribe. El comando actualiza el hash local y cierra las sesiones anteriores de ese administrador. Requiere acceso a la carpeta y a la base SQLite; usa `BOTICA_DB_PATH` si la base está en otra ubicación. No guardes la contraseña en este documento.

**Quieres entrar desde otro equipo o teléfono**
El servidor se limita a este Mac. Para dar acceso por red hay que cambiar explícitamente la dirección de escucha y configurar controles de acceso y red.

## 8. Qué se enciende

La aplicación usa un servidor Next.js que entrega las pantallas y la API local. SQLite guarda la información en un archivo del Mac. No hace falta iniciar un servidor de base de datos aparte. Si se ejecutan varios procesos Next.js en este mismo equipo, los avisos SSE se comparten cuando todos usan la misma ruta `BOTICA_DB_PATH`; cada sesión consulta su propio estado autorizado. Bases de datos separadas o instalaciones en otros equipos no se sincronizan.

El menú incluye Inicio, punto de venta, inventario, clientes, comprobantes locales, compras, caja, divisas, CRM, restaurante, hotel, taller, guías y reportes. Revisa [FLUJOS-MODULOS.md](docs/FLUJOS-MODULOS.md) para conocer procesos, rutas y pendientes, y [ARQUITECTURA.md](docs/ARQUITECTURA.md) para entender API, permisos, base de datos y sincronización local. Los registros no se copian desde la cuenta web: se crean en la base local.

La emisión fiscal y el envío a SUNAT no están conectados. Compras sí permite leer UBL XML localmente para precargar un documento de proveedor; no verifica firma, CDR ni estado SUNAT, y no genera documentos electrónicos. Comprobantes creados aquí son registros locales y no tienen validez de emisión electrónica.

## 9. Docker

Docker Compose ofrece dos servicios independientes:

- Producción: `docker compose up -d --build app`; web en **http://127.0.0.1:3000**.
- Desarrollo: `docker compose up -d --build dev`; web en **http://127.0.0.1:3001**.

Cada servicio persiste SQLite en un volumen propio: producción usa `boticaa_facturalaya_data` y desarrollo `boticaa_facturalaya_dev_data`. No comparten registros. `BOTICA_DB_PATH` ya apunta a `/app/.data` y el contenedor de producción tiene permiso para escribir allí. No borres esos volúmenes si quieres conservar datos. Para revisar arranque y salud:

```bash
docker compose ps
docker compose logs -f app
```

Para apagar el servicio sin borrar datos: `docker compose down`. **No uses `docker compose down -v`** salvo que quieras eliminar también los volúmenes y sus datos. Descarga además un respaldo desde **Administración del negocio → Respaldo completo**; para copia íntegra del volumen de producción, detén primero el servicio y ejecuta desde la carpeta del proyecto:

```bash
docker compose stop app
docker run --rm \
  -v boticaa_facturalaya_data:/data:ro \
  -v "$PWD:/backup" \
  alpine tar -czf /backup/facturalaya-data-backup.tgz -C /data .
docker compose start app
```

Si elegiste nombres de volumen con `BOTICA_DATA_VOLUME` o `BOTICA_DEV_DATA_VOLUME`, usa el nombre configurado en el comando de respaldo. Guarda el archivo en un lugar privado. El servicio `dev` expone Next.js en todas las interfaces del contenedor para que Docker pueda publicar el puerto 3001; fuera de Docker, `npm run dev` sigue limitado a `127.0.0.1`.
