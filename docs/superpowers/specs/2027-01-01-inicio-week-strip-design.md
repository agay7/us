# Inicio: tira semanal de anuncios — Design

**Estado:** Aprobado por el usuario (brainstorming, 2027-01-01)

## Contexto

Inicio (`us/src/app/(app)/inicio/page.tsx`) ya es el tablón de anuncios del día a día (ver `docs/superpowers/specs/2027-01-01-inicio-anuncios-resenas-design.md`). Muestra el compositor y la lista de anuncios activos (`sortAnnouncements`: fijados + los de hoy). El usuario pidió añadir, debajo de esa lista, una vista tipo semana — "tal y como haces en el dashboard de diario" — para poder consultar también los anuncios de días anteriores, que hoy desaparecen de la vista sin dejar rastro visible en la UI.

Dato clave: `InicioPage.load()` ya trae **todos** los posts de `kind = 'announcement'` del espacio, sin filtrar por fecha (`supabase.from('posts')...eq('kind', 'announcement').order('created_at', ...)`). El filtrado a "activos" ocurre en el cliente, en `sortAnnouncements`. Esto significa que el histórico que necesita esta función **ya está en memoria** — no hace falta ninguna query nueva a Supabase, ni para pintar la tira ni para navegar a semanas anteriores.

## Alternativas consideradas

- **(Elegida) Reutilizar los posts ya cargados, todo en cliente.** Cero queries nuevas. Sencillo, encaja con el volumen de datos de una app de 2 personas.
- Query dedicada por rango de semana (como Calendario hace por mes) — más escalable si el histórico de anuncios creciera mucho, pero es complejidad innecesaria ahora (YAGNI).
- Vista/RPC agregada en Supabase con recuento por día — sobre-ingeniería para este caso.

Nota: el histórico de `posts` sin filtrar por fecha en el cliente ya era una observación (M4) de la revisión final de la rama anterior, marcada como no bloqueante. Esta función no la agrava — de hecho es la primera vez que ese histórico se usa para algo visible. Si el volumen de anuncios creciera mucho en el futuro, sería un motivo para revisar esa query, pero está fuera de alcance aquí.

## Diseño

### 1. Helpers nuevos en `src/lib/tablon/posts.ts`

Todas las fechas se tratan en **hora local del navegador** (igual que `isActiveAnnouncement`, que ya compara año/mes/día con `getFullYear`/`getMonth`/`getDate` locales — no UTC, a diferencia de los helpers de Calendario que trabajan con fechas-sin-hora predefinidas).

```ts
export type WeekDay = { date: string; label: string; isToday: boolean; hasAnnouncement: boolean }

/** 'YYYY-MM-DD' local del Date dado (no UTC). */
function localDateKey(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

/** Lunes (local) de la semana que contiene `now`, como 'YYYY-MM-DD'. */
export function weekStartLocal(now: Date = new Date()): string {
  const day = (now.getDay() + 6) % 7 // lunes=0 ... domingo=6
  const monday = new Date(now)
  monday.setDate(now.getDate() - day)
  return localDateKey(monday)
}

/** Desplaza un lunes 'YYYY-MM-DD' por `delta` semanas. */
export function shiftWeek(weekStart: string, delta: number): string {
  const [y, m, d] = weekStart.split('-').map(Number)
  const dt = new Date(y, m - 1, d + delta * 7)
  return localDateKey(dt)
}

/** Los 7 días (L-D) de la semana que empieza en `weekStart`, con indicador de actividad. */
export function weekDays(weekStart: string, posts: PostRow[], now: Date = new Date()): WeekDay[] {
  const [y, m, d] = weekStart.split('-').map(Number)
  const todayKey = localDateKey(now)
  return Array.from({ length: 7 }, (_, i) => {
    const dt = new Date(y, m - 1, d + i)
    const dateKey = localDateKey(dt)
    return {
      date: dateKey,
      label: String(dt.getDate()),
      isToday: dateKey === todayKey,
      hasAnnouncement: posts.some((p) => p.kind === 'announcement' && localDateKey(new Date(p.created_at)) === dateKey),
    }
  })
}

/** Anuncios (cualquiera, fijado o no) creados en la fecha local dada, más recientes primero. */
export function announcementsOnDate(posts: PostRow[], date: string): PostRow[] {
  return posts
    .filter((p) => p.kind === 'announcement' && localDateKey(new Date(p.created_at)) === date)
    .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
}
```

`localDateKey` no se exporta (detalle interno); los tests cubren `weekStartLocal`, `shiftWeek`, `weekDays` y `announcementsOnDate` con fechas fijas inyectando `now`/posts de prueba.

### 2. Componente nuevo `src/app/(app)/inicio/WeekStrip.tsx`

- Props: `posts: PostRow[]`, `weekStart: string`, `onWeekChange: (weekStart: string) => void`, `selectedDate: string | null`, `onSelectDate: (date: string | null) => void`.
- Cabecera con `‹`/`›` para navegar semanas (mismo patrón visual que `CalendarGrid`'s mes anterior/siguiente). `›` se deshabilita si la semana siguiente empezaría en el futuro (`shiftWeek(weekStart, 1) > weekStartLocal()`). Sin límite para ir hacia atrás.
- Etiqueta de semana entre las flechas, ej. "1 – 7 de marzo" (reutilizando `toLocaleDateString('es-ES', { day: 'numeric', month: 'long' })` en el primer y último día).
- Fila de 7 celdas (L M X J V S D), una por `WeekDay`: número del día, anillo azul (`ring-2 ring-blue-500`) si `isToday`, fondo resaltado si `date === selectedDate`, y un punto pequeño debajo del número si `hasAnnouncement`. Al pulsar una celda: si ya estaba seleccionada, deselecciona (`onSelectDate(null)`); si no, la selecciona.

### 3. Panel de día (debajo de la tira, mismo archivo o inline en `page.tsx`)

- Solo se muestra si `selectedDate !== null`.
- Cabecera: fecha completa (ej. "lunes, 1 de marzo").
- Lista de `announcementsOnDate(posts, selectedDate)`: texto del anuncio + autor (`Tú` / nombre de la pareja, reutilizando la función `nameFor` ya existente en `page.tsx`) + hora (reutilizando `timeAgo` no aplica aquí — mejor hora exacta `HH:MM` ya que son días pasados; usar `new Date(created_at).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' })`).
- Sin botones de fijar/borrar — es una vista de solo lectura del histórico; las acciones ya existen en la lista de activos de arriba.
- Si no hay anuncios ese día: "No hubo anuncios ese día."

### 4. Integración en `page.tsx`

- Nuevo estado: `weekStart` (inicializado a `weekStartLocal()`), `selectedDate` (inicializado a `null`).
- Se renderiza `<WeekStrip posts={posts} weekStart={weekStart} onWeekChange={setWeekStart} selectedDate={selectedDate} onSelectDate={setSelectedDate} />` justo debajo del bloque de "Aún no hay anuncios hoy." / lista de activos — el hueco que el usuario marcó en la captura.
- No cambia el modelo de datos, las RPCs, ni la query existente — solo lectura de lo ya cargado.

## Fuera de alcance

- No hay query nueva ni paginación del histórico — si en el futuro el volumen de anuncios crece mucho, revisar la query de `load()` es un trabajo aparte (ya señalado como M4 en la revisión de la rama anterior).
- No hay acciones (fijar/borrar) desde el panel de día — solo consulta.
- No hay límite de semanas hacia atrás — siempre se puede navegar, aunque no haya datos esa semana (el panel mostrará simplemente que no hubo anuncios).
