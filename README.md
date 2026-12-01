# Cada Día Tú · Etapa 1 (Supabase + Vite + Vercel)

Aplicación web para crear calendarios de regalos personalizados donde preparas un detalle distinto para cada día.

## Estructura del proyecto

- `index.html`, `src/main.js`, `src/styles/main.css`: punto de entrada Vite y estilos de las 4 temáticas (`rosa`, `navidad`, `noche`, `crema`).
- `src/config/supabase.js`: cliente oficial de Supabase y llamadas seguras a la Edge Function.
- `src/services/`:
  - `calendarService.js`: creación, recuperación por token privado, actualización de calendario, días y vales.
  - `storageService.js`: validación multimedia (incluyendo límite de 150 MB para vídeos), deduplicación SHA-256, subida con progreso y limpieza en bucket privado.
  - `editorService.js`: autoguardado con debounce, cola secuencial y control optimista de versiones (`version`).
  - `migrationService.js`: detección y migración segura de datos antiguos en `localStorage` (`cdt`).
- `src/components/`: asistente de 3 pasos, editor de casillas, vista previa interactiva y modales.
- `supabase/migrations/001_initial_schema.sql`: tablas (`calendars`, `calendar_days`, `redemptions`), índices, triggers, políticas RLS y bucket privado `calendar-media`.
- `supabase/functions/calendar-api/index.ts`: Edge Function que valida el hash SHA-256 del token privado en el servidor y autoriza operaciones de base de datos y URLs firmadas de Storage.
- `vercel.json`: rewrites SPA para soportar enlaces `/editar/TOKEN_PRIVADO` y cabeceras de privacidad.

---

## 1. Configuración manual en Supabase

1. Crea un proyecto nuevo en [Supabase](https://supabase.com/dashboard).
2. **Crear tablas, índices, RLS y bucket privado**:
   - Entra en **SQL Editor → New query**.
   - Copia y pega el contenido completo de `supabase/migrations/001_initial_schema.sql` y pulsa **Run**.
   - Verifica en **Storage → Buckets** que exista el bucket privado `calendar-media` (con *Public bucket* desactivado).
3. **Desplegar la Edge Function `calendar-api`**:
   - Opción A (CLI de Supabase):
     ```bash
     npx supabase login
     npx supabase link --project-ref TU_PROJECT_REF
     npx supabase functions deploy calendar-api --no-verify-jwt
     ```
     > Se usa `--no-verify-jwt` en el gateway porque la función autoriza cada petición validando el token privado `X-Editor-Token` contra `editor_token_hash` en PostgreSQL (además de aceptar la `publishable key` del proyecto).
   - Opción B (desde el Dashboard web de Supabase):
     - Ve a **Edge Functions → Deploy a new function** (o *Create a new function*) con nombre `calendar-api`, pega el código de `supabase/functions/calendar-api/index.ts` y desactiva *Enforce JWT verification* si utilizas claves publishable modernas (`sb_publishable_...`).
4. **Obtener credenciales públicas para el frontend**:
   - Entra en **Project Settings → API** (o **API Keys**).
   - Copia **Project URL** y la clave pública (**Publishable key** / `anon` public).

---

## 2. Ejecución local

1. Instala las dependencias:
   ```bash
   npm install
   ```
2. Crea el archivo `.env` a partir de `.env.example`:
   ```bash
   cp .env.example .env
   ```
   Completa:
   ```env
   VITE_SUPABASE_URL=https://TU_PROJECT_ID.supabase.co
   VITE_SUPABASE_PUBLISHABLE_KEY=TU_PUBLISHABLE_KEY
   ```
3. Ejecuta las pruebas unitarias:
   ```bash
   npm test
   ```
4. Inicia el servidor de desarrollo:
   ```bash
   npm run dev
   ```

---

## 3. Despliegue en Vercel

1. Sube el repositorio a GitHub.
2. En [Vercel](https://vercel.com), importa el repositorio (`Framework Preset: Vite`, `Build Command: npm run build`, `Output Directory: dist`).
3. En **Settings → Environment Variables**, agrega:
   - `VITE_SUPABASE_URL`
   - `VITE_SUPABASE_PUBLISHABLE_KEY`
4. Despliega. El archivo `vercel.json` redirigirá automáticamente rutas como `/editar/TOKEN_PRIVADO` hacia `index.html`.
