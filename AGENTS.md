# AGENTS.md — Guía para bots programadores de CateringCRM

Instrucciones operativas para agentes de código. Prioriza siempre las instrucciones directas del usuario.

## Qué es este proyecto

CRM operativo para catering (clientes, eventos, recetas, compras, proveedores, cotizaciones). UI en español. Login de equipo (email + contraseña); las Functions de Netlify exigen sesión una vez creado el primer usuario.

## Stack

- Vite + React 19 + TypeScript en `src/`
- Netlify Functions en `netlify/functions/`
- Netlify Database + Drizzle en `db/`
- Supabase opcional (cliente en `src/supabase.ts`, SQL en `supabase/migrations/`)
- Tipos/lógica compartida en `shared/`

## Cómo correr

```bash
npm install
npm run db:migrate
npm run dev
npm run typecheck
npm run build
```

Smoke: `GET /api/health`, `GET /api/dashboard`.

## Reglas Netlify

1. Functions: `export default` + `export const config: Config` (nunca `exports.handler`).
2. Env en functions: `Netlify.env.get("VAR")`, no `process.env`.
3. No hardcodees secretos.
4. `.netlify` está en `.gitignore`.

## Base de datos

- Esquema en `db/schema.ts` (snake_case en columnas).
- Cambios: editar schema → `npm run db:generate` → revisar SQL → `npm run db:migrate` (local) → commit schema + migración.
- Nunca `drizzle-kit push` / DDL directo contra la base hosteada.
- Drizzle en línea `@rc` (adaptador `drizzle-orm/netlify-db`).

## Convenciones

- TypeScript estricto (`noUnusedLocals` / `noUnusedParameters`).
- Textos UI en español.
- No comentarios que narren lo obvio.
- Helpers de API en `netlify/functions/_shared/` (no importar un handler desde otro).

## Manual de uso (actualización obligatoria con cada avance)

- El manual de usuario oficial vive en [`docs/manual-de-usuario.md`](./docs/manual-de-usuario.md).
- **Regla obligatoria en cada PR / avance:** si tu cambio agrega, elimina o modifica rutas, pantallas, formularios, roles/permisos, reglas de negocio visibles (estados, alertas, descuentos de stock, versiones), reportes o ajustes, **actualiza [`docs/manual-de-usuario.md`](./docs/manual-de-usuario.md) en el mismo commit/PR**.
- Añade siempre una fila al final en la tabla **Registro de actualizaciones** de `docs/manual-de-usuario.md` indicando fecha, PR/resumen del cambio y secciones tocadas.
- Si agregas nuevas variables de entorno, migraciones o comandos de desarrollo, actualiza también [`README.md`](./README.md).
