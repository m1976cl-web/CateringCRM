# Manual de uso de CateringCRM

> **Para mantener este manual al día:** cada cambio que agregue, quite o modifique pantallas, roles, flujos, reportes o ajustes debe actualizar este documento y su [registro de actualizaciones](#registro-de-actualizaciones) en el mismo PR (ver [`AGENTS.md`](../AGENTS.md) y [`.github/pull_request_template.md`](../.github/pull_request_template.md)).

CateringCRM es una aplicación web y móvil (PWA) en español para administrar la operación diaria de una empresa de catering: clientes, eventos, calendario, recetas, bodega de ingredientes, compras consolidadas y por proveedor, hojas operativas para cocina y terreno, cotizaciones con enlace público, cobranza y reportes financieros.

---

## Índice

1. [Primeros pasos y acceso](#1-primeros-pasos-y-acceso)
2. [Roles y permisos del equipo](#2-roles-y-permisos-del-equipo)
3. [Modos de guardado y barra superior](#3-modos-de-guardado-y-barra-superior)
4. [Inicio: portada de los próximos 7 días (`/`)](#4-inicio-portada-de-los-próximos-7-días-)
5. [Clientes (`/clientes`)](#5-clientes-clientes)
6. [Catálogos base: Proveedores, Ingredientes y Recetas](#6-catálogos-base-proveedores-ingredientes-y-recetas)
7. [Eventos y Calendario (`/eventos`, `/calendario`)](#7-eventos-y-calendario-eventos-calendario)
8. [Hojas operativas para cocina y terreno](#8-hojas-operativas-para-cocina-y-terreno)
9. [Compras y recepción de órdenes (`/compras`)](#9-compras-y-recepción-de-órdenes-compras)
10. [Cotizaciones y enlace público para clientes (`/cotizaciones`, `/p/:token`)](#10-cotizaciones-y-enlace-público-para-clientes-cotizaciones-ptoken)
11. [Cobranza (`/cobranza`)](#11-cobranza-cobranza)
12. [Reportes y exportación (`/reportes`)](#12-reportes-y-exportación-reportes)
13. [Ajustes, respaldos y migración a la nube (`/ajustes`)](#13-ajustes-respaldos-y-migración-a-la-nube-ajustes)
14. [Flujo recomendado de punta a punta](#14-flujo-recomendado-de-punta-a-punta)
15. [Registro de actualizaciones](#registro-de-actualizaciones)

---

## 1. Primeros pasos y acceso

### Crear la primera cuenta
En la primera visita (cuando aún no existen usuarios), CateringCRM muestra el formulario de creación de cuenta inicial:
1. Ingresa **Nombre**, **Email** y **Contraseña** (mínimo 8 caracteres).
2. El primer usuario queda registrado automáticamente con rol **Administración**.
3. Al terminar, el sistema genera y muestra un **Código de recuperación** personal. Guárdalo en un lugar seguro: sirve para restablecer tu contraseña si la olvidas sin perder el acceso.

### Iniciar sesión y modo prueba
- Ingresa con tu **Email** y **Contraseña**.
- El acceso de prueba está **desactivado por defecto**. Si aún no existe un usuario real y alguien lo activa con `DEMO_LOGIN=true` o `VITE_DEMO_LOGIN=true`, verás el botón **Probar sin contraseña**, que inicia sesión con el usuario de demostración (`demo@cateringcrm.app`) sobre un CRM vacío para explorar la plataforma.

### Recuperar contraseña olvidada
1. En la pantalla de login, pulsa **Olvidé mi contraseña**.
2. Ingresa tu **Email**, tu **Código de recuperación** personal y la nueva contraseña.

### Instalar como aplicación (PWA)
Cuando el navegador lo permite, la barra superior muestra el botón **Instalar app** para instalar CateringCRM en el escritorio o en la pantalla de inicio del teléfono y abrirla en modo app.

---

## 2. Roles y permisos del equipo

El sistema maneja tres roles definidos para separar operación comercial, administración y cocina:

| Capacidad | Administración (`admin`) | Ventas (`ventas`) | Cocina / servicio (`cocina`) |
| --- | --- | --- | --- |
| Inicio (`/`), Eventos (`/eventos`), Calendario (`/calendario`) | Sí | Sí | Sí |
| Hojas del día, Producción y Producción semanal | Sí | Sí | Sí |
| Ver precios y montos comerciales | Sí | Sí | **Oculto** |
| Clientes (`/clientes`) | Crear, editar y eliminar | Crear y editar (sin eliminar) | **Oculto** |
| Cotizaciones (`/cotizaciones`) y Cobranza (`/cobranza`) | Completo | Completo | **Oculto** |
| Reportes (`/reportes`) | Completo | Completo | **Oculto** |
| Compras (`/compras`) | Completo (marcar, órdenes, recibir, costos) | Completo | Solo lectura operativa (sin precios ni cambios de catálogo) |
| Recetas (`/recetas`) | Crear, editar y eliminar | Crear y editar (sin eliminar) | Consulta y ajustes operativos sin borrar ni tocar precios |
| Ingredientes (`/ingredientes`) | Crear, editar precios/stock, movimientos y eliminar | Crear, editar precios/stock y movimientos (sin eliminar) | Movimientos de bodega (`entrada`, `merma`, `reserva`) sin editar precios/catálogo ni eliminar |
| Proveedores (`/proveedores`) | Crear, editar y eliminar | Crear y editar (sin eliminar) | **Oculto** |
| Ajustes (`/ajustes`) | Completo (empresa, equipo, Supabase, respaldos, borrar datos) | Código recuperación, cambio de clave, respaldo/migración | Código recuperación, cambio de clave, respaldo |

> **Nota para cocina:** en todas las pantallas visibles para `cocina` (Inicio, Evento, Hoja del día, Producción, Producción semanal y Compras) se ocultan precios unitarios, totales, cotizaciones, saldos por cobrar y reportes financieros.

---

## 3. Modos de guardado y barra superior

CateringCRM detecta automáticamente dónde guardar los datos según este orden de prioridad:

1. **`Nube (se comparte)` (Supabase):** cuando hay URL y Anon Key configuradas (por variables de entorno o pegadas en **Ajustes**). Todos los dispositivos conectados comparten los mismos datos en tiempo real.
2. **`Servidor` (Netlify):** cuando la app corre conectada a Netlify Functions + Postgres.
3. **`Solo este dispositivo` (`localStorage`):** cuando se usa en modo estático sin nube configurada. Los datos quedan únicamente en ese navegador y requieren respaldo periódico.

### Elementos de la barra superior y menú
- **Indicador de modo:** muestra si estás en `Nube (se comparte)`, `Servidor` o `Solo este dispositivo`.
- **Menú lateral / móvil:** agrupa las secciones en **Operación** (`Inicio`, `Eventos`, `Calendario`, `Compras`, `Producción`, y para no-cocina `Cotizaciones`, `Cobranza`, `Reportes`) y **Catálogo** (`Recetas`, `Ingredientes`, `Ajustes`, `Manual`, y para no-cocina `Clientes`, `Proveedores`).
- **Acceso al manual en la app (`/manual`):** cualquier rol puede abrir **Manual** desde el menú superior o pulsar **Manual de uso** en **Ajustes** para consultar, buscar e imprimir esta guía directamente dentro de la plataforma (siempre sincronizada con `docs/manual-de-usuario.md`).
- **Usuario y sesión:** muestra tu nombre, botón **Instalar app** (cuando está disponible) y **Salir**.
- **Avisos automáticos:**
  - Recordatorio si llevas más de 7 días sin descargar un respaldo JSON.
  - Aviso si estás usando el modo estático local (con acceso directo para conectar Supabase) o en modo demostración.
  - Actualización automática de versión PWA: al volver a la pestaña o recibir un despliegue nuevo, la app recarga sola si no estás editando un formulario (o muestra **Hay una nueva versión de CateringCRM disponible** con botón **Actualizar ahora**).

---

## 4. Inicio: portada de los próximos 7 días (`/`)

Es la pantalla principal al entrar y resume lo que requiere atención inmediata en los **próximos 7 días**:

- **Accesos rápidos:** `Nuevo evento`, `Agregar cliente` (oculto para cocina), `Lista de compras`, `Producción semanal`, más `Cotizaciones` y `Cobranza` (ocultos para cocina).
- **Indicadores clave:** cantidad de **Eventos** en la ventana de 7 días, **Compras pendientes** y **Por cobrar** (oculto para cocina).
- **Agenda de los próximos 7 días:** cada evento muestra sus **marcas de preparación** (*ReadinessMarks*) y accesos directos a la ficha (`/eventos/:id`) y a la **Hoja del día** (`/eventos/:id/hoja`).
- **Pendientes operativos y comerciales:** compras pendientes de los eventos próximos, órdenes abiertas fuera de la ventana, y saldos pendientes por cobrar (oculto para cocina).
- **Alertas de bodega:** chips de ingredientes **Por reponer** y **Stock en cero** con enlace directo a editar cada ingrediente en `/ingredientes`.
- **Panel de bienvenida:** si el CRM está vacío, ofrece un atajo guiado para crear tus primeros registros.

---

## 5. Clientes (`/clientes`)

*(Visible para Administración y Ventas)*

1. **Crear o editar cliente:** completa **Nombre** (obligatorio), teléfono, email, empresa y notas (preferencias, facturación, contactos).
2. **Buscar:** filtra al instante por nombre, teléfono, email o empresa.
3. **Ficha e historial del cliente:** al abrir un cliente verás sus totales acumulados (**Facturado**, **Pagado**, **Saldo**) y el listado de sus eventos y cotizaciones asociadas.
4. **Acciones rápidas:**
   - Abrir chat directo por **WhatsApp** si tiene teléfono.
   - Pulsar **Nuevo evento** para abrir el formulario de evento ya precargado con ese cliente (`/eventos/nuevo?cliente=...`).
   - **Eliminar** (solo Administración).

---

## 6. Catálogos base: Proveedores, Ingredientes y Recetas

### Proveedores (`/proveedores`)
*(Visible para Administración y Ventas)*
- Registra **Nombre** (obligatorio), persona de contacto, teléfono, email y notas.
- Incluye búsqueda rápida y botón directo a **WhatsApp** para enviar pedidos.

### Ingredientes y bodega (`/ingredientes`)
Centraliza materias primas, precios de referencia, proveedores y control de inventario:
- **Campos del ingrediente:** **Nombre** (obligatorio), **Unidad** (`g`, `kg`, `ml`, `L`, `unidad`), **Precio unitario**, **Stock actual**, **Stock mínimo** (`Por reponer`) y **Proveedor**.
- **Historial de precios:** cada vez que cambia el precio unitario (ya sea editando el ingrediente o al recibir una orden de compra con variación), se conservan los últimos 5 cambios con fecha para seguimiento de inflación.
- **Movimientos de bodega:** registra movimientos manuales de **`entrada`** (suma stock), **`merma`** (descuenta pérdida/vencimiento) o **`reserva`** según permisos del rol.
- **Alertas visuales:** los ingredientes con `stockQty <= minStock` muestran la insignia **Por reponer**. Desde Inicio puedes saltar directo a `/ingredientes?editar=<id>`.

### Recetas (`/recetas`)
Construye la carta de platos y preparaciones con escalado automático:
- **Campos principales:** **Nombre** (obligatorio), **Rendimiento en porciones** (obligatorio), **Servicios adecuados** (en qué tiempos de servicio encaja), **Foto (URL)**, **Categoría**, **Costo estimado**, **Alérgenos / contiene** y **Instrucciones** paso a paso.
- **Ingredientes de la receta:** selecciona ingredientes del catálogo; las cantidades se expresan en la unidad del ingrediente para que el sistema escale exactamente al número de porciones de cada evento.
- **Búsqueda y filtros:** busca por texto o filtra por tipo de servicio.
- **Duplicar y eliminar:** puedes **Duplicar** una receta existente para crear variantes rápidamente. Eliminar está restringido a **Administración**.

---

## 7. Eventos y Calendario (`/eventos`, `/calendario`)

### Listado de eventos (`/eventos`)
- Busca por título, cliente, recinto o servicios.
- Filtra por estado mediante chips: `todos`, `borrador`, `cotizado`, `confirmado`, `realizado`, `cancelado`.
- Cada tarjeta muestra sus indicadores de preparación (*ReadinessMarks*) y estado de saldo (para roles comerciales).

### Calendario mensual (`/calendario`)
- Vista mensual de **lunes a domingo**, con navegación por mes y botón **Hoy**.
- Haz clic en cualquier evento para abrir su detalle, o pulsa **`+ evento`** en cualquier día del calendario para crear un evento con esa fecha precargada (`/eventos/nuevo?fecha=YYYY-MM-DD`).

### Ficha completa del evento (`/eventos/:id` y `/eventos/nuevo`)
Dentro de cada evento se concentra toda la operación:

1. **Datos y horarios:** cliente, título, fecha, estado, asistentes, recinto, hora de **Montaje**, **Servicio** y **Término**.
2. **Series recurrentes:** al crear un evento puedes activar **Se repite** para generar hasta 24 copias periódicas automáticamente.
3. **Servicios y planificador de menú:**
   - Agrega servicios y selecciona recetas del catálogo.
   - Las porciones del menú se sincronizan automáticamente con la cantidad de asistentes.
   - Si el evento tiene restricciones dietéticas cargadas y una receta contiene un alérgeno incompatible, el planificador muestra una **alerta de conflicto dietético**.
4. **Restricciones alimentarias y notas:** etiqueta dietas especiales y anotaciones logísticas.
5. **Packing y montaje:** checklist de implementos, vajilla o mobiliario con cantidades y casilla de listo/pendiente.
6. **Personal asignado:** registra nombre, rol y notas del equipo asignado al evento.
7. **Otros gastos y resultado del evento** *(oculto para cocina)*:
   - Registra gastos extra fuera de la lista de compras.
   - Resume **Resultado del evento**: venta aceptada o estimada, costo estimado de ingredientes, compras recibidas, otros gastos, margen, facturas y órdenes abiertas.
8. **Panel "Listo para el día" (Checklist de preparación):** evalúa automáticamente 9 puntos críticos del evento:
   - Hoja del día, Menú, Compras, Cotización, Pagos, Packing, Producción, Stock del menú y Aviso al cliente.
9. **Acciones del evento:**
   - **Generar lista de compras:** calcula y abre `/compras/:eventId` con los ingredientes escalados del menú.
   - **Duplicar:** crea una copia del evento con el título «Título (copia)» (el sufijo no se repite al duplicar de nuevo) (en modo local duplica directo con fecha vacía; en Supabase/Netlify abre el formulario precargado `/eventos/nuevo?duplicar=:id`).
   - **Abrir Hoja del día / Hoja de producción.**
   - **Cierre al pasar a `realizado`:** si el evento tiene saldo impago, muestra advertencia de cobro pendiente; además, si el menú consume stock de bodega, ofrece descontar el inventario **una sola vez** por evento (si algún ingrediente no alcanza completo, permite **Descontar lo disponible**).

---

## 8. Hojas operativas para cocina y terreno

Diseñadas para imprimir (A4 limpio) o abrir en tablet/móvil en cocina sin mostrar precios ni márgenes:

### Hoja del día (`/eventos/:id/hoja`)
- Estrictamente **sin precios**.
- Muestra banner destacado de **alertas dietéticas y alérgenos** (incluyendo avisos de conflicto si algún plato requiere atención), datos logísticos y horarios, menú agrupado por servicio con cantidades escaladas, instrucciones, checklist de **Packing**, listado de **Personal** y **Notas**.

### Hoja de producción por evento (`/eventos/:id/produccion`)
- Incluye enlace directo de **WhatsApp** al cliente, detalles de montaje/servicio, *mise en place* e ingredientes escalados por receta, personal y checklist de packing/montaje.

### Producción semanal consolidada (`/produccion-semanal`)
- Permite elegir un rango **Desde / Hasta**, decidir si **Incluir borradores** y marcar manualmente qué eventos entran en el cálculo mediante checkboxes.
- Consolida en una sola vista imprimible (sin precios):
  1. **Alertas dietéticas** de todos los eventos seleccionados.
  2. **Platos agrupados** con el desglose de porciones asignadas a cada evento.
  3. **Tabla total de ingredientes** consolidada para preparar la *mise en place* de toda la semana.

---

## 9. Compras y recepción de órdenes (`/compras`)

La sección de Compras tiene dos modos intercambiables desde los chips superiores:

### Modo 1: Por evento (`/compras` o `/compras/:eventId`)
1. Selecciona el evento y, si cambiaste el menú, pulsa **Regenerar lista desde el menú**.
2. Marca ítems comprados directamente (los checkboxes están bloqueados para `cocina`).
3. Usa **Marcar todo como comprado** o **Crear orden con lo pendiente** para agrupar por proveedor.
4. **Órdenes de compra:** al recibir mercadería de una orden, puedes ingresar **Nº factura**, **Total factura** y las cantidades reales recibidas; al confirmar la recepción, las cantidades ingresadas **suman automáticamente al stock en bodega** del ingrediente y actualizan su historial si corresponde. También puedes cancelar órdenes abiertas.
5. **Compartir e imprimir:** botón **Imprimir** y envío por **WhatsApp** de la lista completa o separada por proveedor. Si la lista no tiene ítems, **Imprimir** y **WhatsApp lista** se ocultan (y el **Imprimir** de la vista de impresión queda deshabilitado) porque no hay nada que enviar.

### Modo 2: Consolidada por fechas
1. Define el rango **Desde / Hasta**, activa **Incluir borradores** si lo necesitas y marca/desmarca eventos específicos.
2. Activa **Descontar stock actual en bodega** para restar automáticamente el inventario disponible **una sola vez sobre el total consolidado** (evitando comprar doble); los ítems ya cubiertos muestran la etiqueta **`Cubierto por bodega`**.
3. Revisa el **desglose por evento** dentro de cada ingrediente.
4. Usa **Imprimir**, **WhatsApp** (envía cantidades consolidadas sin precios) o salta directo a **Producción semanal** (`/produccion-semanal`).
*(Para `cocina`, los estimados monetarios permanecen ocultos).*

---

## 10. Cotizaciones y enlace público para clientes (`/cotizaciones`, `/p/:token`)

*(Sección oculta para Cocina / servicio)*

### Crear y gestionar cotizaciones (`/cotizaciones`)
1. **Crear desde evento:** elige el evento y usa **Copiar datos del evento** para precargar cliente, ítems e importes base; el número correlativo se asigna automáticamente (`nextQuoteNumber`).
2. **Ítems y totales:** agrega o ajusta ítems, cantidades y precios; configura **Fecha de vencimiento** (`dueDate`) y **Válida hasta** (`validUntil`), revisando subtotal, IVA (según Ajustes), total, **margen estimado** y **saldo pendiente**.
3. **Estados y sincronización automática con el evento:**
   - `borrador`: en preparación.
   - `enviada`: al marcarla como enviada, si el evento estaba en borrador pasa a **`cotizado`**.
   - `aceptada`: al aceptarse, el evento pasa a **`confirmado`**.
   - `rechazada`: rechazada por el cliente o internamente.
4. **Registrar abonos y pagos:**
   - Usa los botones rápidos **`+ 30%`** o **`+ 50%`**, o **`Agregar abono`** con monto y medio de pago (`efectivo`, `transferencia`, `tarjeta`, `otro`).
5. **Versionado y duplicación:**
   - **`Nueva versión`**: crea una nueva revisión (`-v2`, `-v3`, etc.) y reemplaza los enlaces públicos anteriores para evitar confusiones del cliente.
   - **`Duplicar`**: crea una copia en borrador (`v1`) para reutilizar en otro evento (en modo local también crea el evento copiado con el título «Título (copia)»).
   - **Cotizaciones sin ítems:** los botones **Imprimir / Guardar PDF** y **Enviar por WhatsApp** quedan deshabilitados hasta que la cotización tenga al menos un ítem.
6. **Envío al cliente:**
   - **Ver para imprimir / PDF** (`/cotizaciones/:id/imprimir`): formato limpio para guardar en PDF.
   - **Enviar por WhatsApp**: prepara el mensaje con resumen y enlace público.
   - **Copiar enlace** o **Ver como cliente**.

### Vista pública para el cliente (`/p/:token`)
- Accesible sin iniciar sesión mediante el enlace único compartido al cliente.
- Muestra el encabezado de la empresa configurado en Ajustes (nombre, contacto, notas comerciales y reglas de IVA), historial de versiones si aplica y el detalle de ítems/totales.
- Permite al cliente pulsar **Aceptar cotización** o **Rechazar** (bloquea nuevas respuestas si ya fue respondida, si expiró o si fue reemplazada por una versión más reciente).

---

## 11. Cobranza (`/cobranza`)

*(Visible para Administración y Ventas)*

Reúne automáticamente todas las cotizaciones no-borrador y no-rechazadas que aún tienen **saldo > 0**, ordenadas por fecha de vencimiento (`dueDate`):
- **Indicadores superiores:** total **Por cobrar**, cantidad de cotizaciones **Pendientes** y **Vencidas** (con insignia `Vencida` en las que superaron su fecha límite).
- **Acciones por fila:**
  - **WhatsApp:** envía recordatorio de saldo pendiente al cliente.
  - **Abrir cotización:** salta directo a registrar un abono o revisar el detalle.
  - **Contactado:** registra la fecha/hora de último seguimiento (`lastContactedAt`) para llevar control de gestión.

---

## 12. Reportes y exportación (`/reportes`)

*(Visible para Administración y Ventas)*

Permite analizar el desempeño comercial y de costos en cualquier período:
- **Filtros:** rango de fechas personalizado, atajos rápidos (**Este mes**, **Mes anterior**, **Últimos 90 días**, **Este año**) y opción **Incluir cancelados**.
- **KPIs principales:** venta aceptada, total cobrado, saldo pendiente, costo real, margen bruto (en moneda y `%`) y tasa de conversión.
- **Tablas analíticas:**
  - **Flujo de caja mensual** (`Cobrado en el mes`, agrupado por fecha real de pago).
  - **Rentabilidad por evento.**
  - **Mejores clientes** y **Recetas más utilizadas**.
  - **Variación de precios de ingredientes** (basada en el historial de cambios de precio).
- **Exportación e impresión:** botones **`CSV eventos`**, **`CSV mensual`** (generados con codificación UTF-8 BOM y separador `;` para abrir directo en Excel sin romper tildes) e **`Imprimir`**.

---

## 13. Ajustes, respaldos y migración a la nube (`/ajustes`)

### Conexión a Supabase (nube compartida)
- Permite pegar **Project URL** y **Anon key** para conectar el equipo a una base compartida.
- Indica que el proyecto Supabase debe tener aplicadas las migraciones SQL de `supabase/migrations/` (`001` a `013`).

### Datos para cotizaciones *(solo Administración)*
Configuración compartida para toda la empresa: nombre comercial, teléfono, email, dirección, días de validez por defecto (`quoteValidityDays`), si agrega IVA (`addIva`), tasa de IVA (`ivaRate`) y notas legales/comerciales de cotización (`quoteNotes`).

### Equipo *(solo Administración)*
- Lista todos los usuarios registrados, permite agregar nuevos integrantes, cambiar su rol (`admin`, `ventas`, `cocina`), restablecer contraseñas o eliminar usuarios.

### Seguridad personal *(todos los roles)*
- Consultar o copiar tu **Código de recuperación**.
- **Cambiar mi contraseña**.

### Respaldo y migración a la nube
- **Descargar respaldo:** exporta un archivo `.json` con clientes, proveedores, ingredientes, recetas, eventos, listas de compras, cotizaciones, configuración y usuarios (si corresponde). Reinicia el contador del recordatorio de 7 días.
- **Restaurar respaldo** *(modo estático)*: importa un `.json` descargando primero un respaldo de seguridad automático del estado actual.
- **Migrar datos a la nube (base vacía)** *(modo Supabase)*: sube tus datos locales desde el navegador o desde un archivo `.json` hacia una base Supabase vacía con validación y conteo previo.
- **Borrar todos los datos** *(solo Administración en modo estático/Supabase, con confirmación)*.

---

## 14. Flujo recomendado de punta a punta

1. **Configuración inicial:** crea la cuenta principal en `/`, configura los **Datos para cotizaciones** y usuarios en `/ajustes`, y conecta Supabase si trabajarán varios dispositivos.
2. **Carga de catálogos:** registra **Proveedores**, **Ingredientes** (con unidad, precio, stock mínimo y bodega) y **Recetas** (con porciones y alérgenos).
3. **Contacto comercial:** registra al **Cliente** (`/clientes`) y crea su **Evento** (`/eventos/nuevo` o desde `/calendario`) con recinto, asistentes, menú y dietas.
4. **Cotización y confirmación:** genera la **Cotización** en `/cotizaciones` copiando los datos del evento, compártela por **WhatsApp** o enlace `/p/:token` y registra el abono inicial al confirmarse.
5. **Planificación semanal y compras:** revisa **Producción semanal** (`/produccion-semanal`) y **Compras consolidadas** (`/compras`) descontando bodega, genera órdenes por proveedor y recibe con factura para mantener actualizado tu inventario.
6. **Día del evento y cierre:** imprime la **Hoja del día** (`/eventos/:id/hoja`) para cocina/terreno, registra abonos en `/cobranza`, cambia el evento a **`realizado`** (descontando el stock del menú cuando corresponda) y revisa tus márgenes en `/reportes`.

---

## Registro de actualizaciones

Cada mejora o cambio funcional debe añadir una fila aquí indicando fecha, alcance/PR y secciones actualizadas del manual.

| Fecha | Versión / PR | Cambio en la plataforma | Secciones actualizadas |
| --- | --- | --- | --- |
| 2026-12-09 | Base completa (Fases 1–5, PRs #31–#34) | Creación inicial del manual completo: roles, bodega y movimientos, producción semanal, compras consolidadas, cotizaciones con versiones y `/p/:token`, cobranza, reportes/CSV y migración guiada a Supabase. | Todas (secciones 1–14) |
| 2026-12-09 | Acceso en la app (`/manual`) | Se agregó la ruta `/manual`, el enlace **Manual** en el menú principal (visible para todos los roles), el botón **Manual de uso** en `/ajustes` y buscador interactivo conectado directo a `docs/manual-de-usuario.md`. | Sección 3, Registro de actualizaciones |
| 2026-12-29 | Ajustes de usabilidad (QA polish) | Acciones **WhatsApp/Imprimir** de la lista de compras (por evento y consolidada) se ocultan sin ítems; acciones de imprimir/WhatsApp de cotizaciones sin ítems quedan deshabilitadas; al duplicar un evento (o su copia local desde una cotización) el título recibe « (copia)» una sola vez. | Secciones 7, 9 y 10, Registro de actualizaciones |
| 2026-12-09 | Actualización PWA automática | La app verifica despliegues nuevos al volver a la pestaña y recarga automáticamente (o muestra el botón **Actualizar ahora** si estás editando un campo). | Sección 3, Registro de actualizaciones |
| 2026-12-29 | Migración `014_audit_rls_grants_demo_login.sql` | El acceso de prueba queda desactivado por defecto (se activa con `DEMO_LOGIN=true` o `VITE_DEMO_LOGIN=true`) y el RPC demo se revoca al rol anónimo. Los datos de la empresa (`company_settings`) solo pueden editarse con rol **Administración**; lectura sigue disponible para todo el equipo. | Sección 3 (Iniciar sesión y modo prueba), Registro de actualizaciones |
