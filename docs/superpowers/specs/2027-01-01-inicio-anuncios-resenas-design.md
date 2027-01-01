# Inicio-como-tablón-de-anuncios y Reseñas: diseño

## Contexto

Hoy "Inicio" muestra tarjetas resumen de Viajes/Retos/Objetivos, una vista
previa de "Recomendación de la semana" y "Actividad reciente", más una
previsualización de los 2 anuncios más recientes con un enlace "Ver tablón".
"Tablón" es una pestaña aparte con dos sub-pestañas: Anuncios (texto libre +
recomendaciones destacadas) y Reseñas (con filtro por categoría: Comida,
Lugares, Series y pelis).

El usuario quiere invertir esa relación: Inicio pasa a ser el tablón de
anuncios del día a día en pantalla completa (no una vista previa), y Tablón
pasa a ser exclusivamente "Reseñas", con categorías nuevas y una nota
numérica en vez de estrellas.

La tabla `posts` está vacía en producción a día de hoy, así que este cambio
de esquema no necesita migrar filas existentes.

## 1. Modelo de datos

- `kind`: de `('announcement', 'recommendation', 'review')` a
  `('announcement', 'review')`. Se elimina el concepto de "recomendación".
- Se elimina la columna `about_post_id` (solo servía para enlazar una reseña
  a una recomendación).
- Se añade `is_pinned boolean not null default false` (solo tiene sentido
  para `kind = 'announcement'`).
- `category`: de `('comida', 'lugares', 'series_pelis')` a
  `('cervezas', 'restaurantes', 'libros', 'peliculas')`. Sigue aplicando
  solo a `kind = 'review'`.
- `rating`: de `between 1 and 5` a `between 0 and 10` (entero, sin
  decimales). Sigue aplicando solo a `kind = 'review'`.
- La restricción `post_kind_fields` se simplifica a dos ramas:
  - `announcement`: `title is null and category is null and rating is null`
  - `review`: `title is not null and category is not null and rating is not null`
- `create_post(p_space_id, p_kind, p_title, p_body, p_category, p_rating)`:
  pierde el parámetro `p_about_post_id`. El resto de validaciones
  (autenticado, miembro del espacio) no cambia.
- `delete_post(p_post_id)`: cambia la regla de permisos según el tipo de
  post.
  - `announcement`: cualquier miembro del espacio puede borrarlo.
  - `review`: solo el autor puede borrarlo (igual que hoy).
- Nueva función `toggle_pin_post(p_post_id)`: invierte `is_pinned`. Solo
  válida sobre posts de tipo `announcement` (error `not_an_announcement` en
  caso contrario); cualquier miembro del espacio puede llamarla.
- Las funciones nuevas/modificadas llevan el mismo patrón de
  `revoke ... from public, anon` + `grant ... to authenticated` que el
  resto del proyecto.

Al no haber filas que migrar, la migración simplemente recrea las
restricciones y funciones; no hace falta `update` sobre datos existentes.

## 2. Inicio (anuncios)

Sustituye por completo el contenido bajo la cabecera (avatares + nombre del
espacio, que se mantiene igual). Desaparecen: las tarjetas resumen de
Viajes/Retos/Objetivos, "Recomendación de la semana" y "Actividad
reciente". Con ello, `InicioPage` deja de necesitar cargar visitas, retos,
completions, goals, milestones, checkins ni fotos — esas queries se
eliminan de su `load()`.

Contenido nuevo:

- Botón "+ Publicar anuncio" abre el formulario de anuncio (solo texto
  libre, sin título/categoría/nota — mismo `PostForm` que ya existe, usado
  con `kind="announcement"`).
- Debajo, la lista de anuncios **activos**: los fijados (📌) primero,
  después los de hoy sin fijar, cada grupo ordenado de más reciente a más
  antiguo.
- Un anuncio es "activo" si `is_pinned = true`, o si se publicó el mismo
  día de calendario (hora local del navegador) que la consulta. Se calcula
  en el cliente a partir de `created_at` e `is_pinned`, sin lógica de
  caducidad en el servidor ni tarea programada: un anuncio sin fijar
  simplemente deja de aparecer en la consulta del día siguiente, pero sigue
  existiendo en la tabla.
- Cada anuncio muestra: texto, autor, "hace X" (`timeAgo`, ya existe), un
  botón 📌 (fijar/desfijar, llama a `toggle_pin_post`) y "Eliminar" (llama a
  `delete_post`). Ambos botones visibles para cualquiera de los dos, no
  solo el autor — coherente con el nuevo permiso de `delete_post` para
  anuncios.
- Si no hay ningún anuncio activo: mensaje "Aún no hay anuncios hoy."

## 3. Tablón → "Reseñas"

Mismo componente de ruta (`/tablon`), pero pasa a ser exclusivamente
reseñas:

- Título de la pantalla: "Reseñas". El icono en la barra de navegación
  inferior cambia de 📌 a ⭐ (el 📌 queda libre para los anuncios fijados de
  Inicio).
- Desaparece la pestaña superior "Anuncios/Reseñas" (ya no hace falta, todo
  aquí es reseñas) y con ella todo el bloque de composer/feed de anuncios y
  de "Recomendación de la semana" que vivía en esta pantalla.
- En su lugar, 4 pestañas por categoría — **Cervezas, Restaurantes, Libros,
  Películas** — sustituyendo a los chips de filtro actuales
  (`Todo/Comida/Lugares/Series y pelis`). Cada pestaña muestra solo las
  reseñas de esa categoría.
- Cada reseña muestra: título, nota "N/10" (ya no estrellas), categoría,
  autor, "hace X", texto, y "Eliminar" solo si eres el autor (sin cambios
  respecto a hoy).
- Botón "+ Nueva reseña" abre el formulario existente (`PostForm` con
  `kind="review"`), con la categoría preseleccionada según la pestaña
  activa. El selector de nota pasa de 5 estrellas a 11 botones (0 a 10,
  enteros); el valor elegido se manda como `p_rating`.

## 4. Cambios de archivos (resumen, se detallan en el plan)

- `supabase/migrations/0032_tablon_restructure.sql`: todo el punto 1.
- `src/lib/tablon/posts.ts`: `PostKind` pierde `'recommendation'`,
  `PostCategory` cambia a las 4 categorías nuevas, `PostRow` gana
  `is_pinned` y pierde `about_post_id`. Se elimina `featuredRecommendation`
  y `reviewStats`/`stars`/`formatAverage` (solo servían a la recomendación
  destacada y a las estrellas); se añaden `isActiveAnnouncement` y
  `sortAnnouncements` (fijados primero, luego por fecha descendente). Se
  mantiene `timeAgo`. `CATEGORY_LABEL` se actualiza a las 4 categorías
  nuevas.
- `PostForm.tsx` se traslada de `src/app/(app)/tablon/` a
  `src/components/` (lo usan ahora dos pantallas distintas: Inicio y
  Reseñas). Pierde la rama `'recommendation'` y las props
  `initialTitle`/`lockTitle` (solo servían para responder a una
  recomendación concreta, ya no existen). El selector de nota pasa de 5
  botones de estrella a 11 botones "0".."10".
- `src/app/(app)/inicio/page.tsx`: se simplifica según el punto 2 (se
  eliminan las queries y el render de Viajes/Retos/Objetivos/Actividad
  reciente/Recomendación de la semana; se añade el composer + lista de
  anuncios activos con fijar/borrar).
- `src/app/(app)/tablon/page.tsx`: se reescribe según el punto 3 (pestañas
  de categoría en vez de pestañas anuncios/reseñas, nota en vez de
  estrellas).
- `src/components/BottomNav.tsx`: la etiqueta/icono de la pestaña Tablón
  cambia a "Reseñas"/⭐.

## Fuera de alcance

- No se añade ningún historial/archivo de anuncios caducados — una vez
  dejan de ser "activos", no hay pantalla para volver a verlos (siguen en
  la base de datos, pero no hay UI que los muestre).
- No se migra ninguna reseña/recomendación/categoría existente: la tabla
  está vacía.
