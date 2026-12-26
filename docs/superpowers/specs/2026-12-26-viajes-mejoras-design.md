# Viajes — mejoras (filtro con contadores, deseos reordenable, viajes agrupados, fecha+nota, aviso sin coordenadas)

## Contexto

Módulo Viajes (`us/src/app/(app)/viajes/`) ya en producción: pestañas Visitados/Pendientes, filtro de zona, filtro de persona (juntos/tú/pareja) vía `getMarkerCategory`, mapa con `VisitMap.tsx`, lista de deseos vía `place_wishlist`. Se pidieron 5 mejoras, en este orden de prioridad:

- (a) Contadores por chip de filtro de persona.
- (b) Reordenar la lista de deseos y marcar un item como visitado.
- (c) Agrupar visitas por viaje/fecha en vez de por lugar suelto.
- (d) Formulario de visita con fecha completa + nota en el mismo paso.
- (e) Aviso de lugares sin lat/lng.

Dos de los cinco puntos requieren una migración nueva en Supabase. Por instrucción explícita del usuario ("no hagas una migración nueva sin enseñármela primero"), ambas migraciones se muestran completas en este spec y ya fueron aprobadas antes de escribirlo — el plan de implementación las aplica tal cual, sin pedir aprobación de nuevo.

## (a) Contadores por chip de filtro de persona

`VisitadosTab.tsx` ya calcula `getMarkerCategory` por lugar (desde `src/lib/viajes/markerCategory.ts`) para las cabeceras de sección (mostradas solo cuando el filtro es "Todos") y los pines del mapa. Se extrae ese cálculo a una función pura reutilizable:

```ts
// src/lib/viajes/markerCategory.ts
export function countPlacesByCategory(
  visits: VisitWithCategory[]
): Record<MarkerCategory | 'all', number>
```

Cuenta **lugares distintos** (no visitas sueltas), mismo criterio que ya usan las cabeceras de sección hoy: un lugar es "en común" si alguna vez fuisteis juntos, aunque también existan visitas por separado.

El conteo se hace sobre el conjunto ya filtrado por zona, pero **antes** de aplicar el filtro de persona — cada chip muestra cuántos lugares habría *si se seleccionara ese chip*, no el conteo ya filtrado por el chip actualmente activo.

Cada chip pasa de "Todos" / "Tú" / "En común" / "<pareja>" a "Todos (12)" / "Tú (5)" / "En común (6)" / "<pareja> (1)".

**Test:** `markerCategory.test.ts` — casos con 0 lugares, un lugar con múltiples visitas de distintas categorías, lugares solo-yo/solo-pareja/en-común mezclados.

## (b) Lista de deseos: reordenar y marcar como visitado

### Reordenar (necesita migración)

`place_wishlist` tiene `unique(space_id, user_id, rank)`. Intercambiar el `rank` de dos filas en dos `UPDATE` separados choca contra esa constraint a mitad de camino. Se añade una función que hace el intercambio en una sola sentencia:

```sql
-- supabase/migrations/0029_wishlist_reorder.sql

create or replace function public.swap_wishlist_rank(p_item_id uuid, p_direction text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user_id uuid;
  v_rank int;
  v_space_id uuid;
  v_other_id uuid;
  v_other_rank int;
begin
  select space_id, user_id, rank into v_space_id, v_user_id, v_rank
  from public.place_wishlist where id = p_item_id;

  if not found then
    raise exception 'wishlist item not found';
  end if;

  if v_user_id <> auth.uid() then
    raise exception 'not authorized';
  end if;

  if p_direction = 'up' then
    select id, rank into v_other_id, v_other_rank
    from public.place_wishlist
    where space_id = v_space_id and user_id = v_user_id and rank < v_rank
    order by rank desc limit 1;
  elsif p_direction = 'down' then
    select id, rank into v_other_id, v_other_rank
    from public.place_wishlist
    where space_id = v_space_id and user_id = v_user_id and rank > v_rank
    order by rank asc limit 1;
  else
    raise exception 'invalid direction';
  end if;

  if v_other_id is null then
    return; -- ya está en el extremo, no-op
  end if;

  update public.place_wishlist
  set rank = case id when p_item_id then v_other_rank else v_rank end
  where id in (p_item_id, v_other_id);
end;
$$;

revoke all on function public.swap_wishlist_rank(uuid, text) from public;
revoke all on function public.swap_wishlist_rank(uuid, text) from anon;
grant execute on function public.swap_wishlist_rank(uuid, text) to authenticated;
```

`rank` es por usuario (`unique(space_id, user_id, rank)`), así que el intercambio solo reordena tus propios items dentro de tu propia sección ("Tú"), nunca los de tu pareja. En `PendientesTab.tsx` se añade un botón ↑/↓ por fila, deshabilitado en el extremo correspondiente (primer item sin ↑, último sin ↓).

### Marcar como visitado (sin migración)

Ya existen `add_visit(p_space_id, p_place_id, p_visited_at, p_note, p_together)` y `delete_wishlist_item(uuid)`. Se añade un botón "Marcar como visitado" por item que abre `AddVisitForm` prerrellenado con el `place_id`/nombre/zona del item (sin pasar por `find_or_create_place`, ya que el lugar ya existe). Al guardar: llama a `add_visit` y, si tiene éxito, a `delete_wishlist_item`. Si `delete_wishlist_item` fallara después de crear la visita, el item queda en deseos pero la visita ya existe — caso borde aceptable, no bloqueante.

## (c) Agrupar visitas por viaje

Nuevo helper puro:

```ts
// src/lib/viajes/groupTrips.ts
export type TripGroup = {
  startDate: string
  endDate: string
  placeNames: string[]
  visits: VisitRow[]
}
export function groupVisitsIntoTrips(visits: VisitRow[]): {
  trips: TripGroup[]
  undated: VisitRow[]
}
```

Recibe las visitas ya filtradas por zona/persona (las mismas que hoy entran a `groupByPlace`):

1. Separa las que no tienen `visited_at` → `undated`, sin agrupar, se listan igual que hoy en una sección final "Sin fecha".
2. Ordena el resto por `visited_at` ascendente.
3. Encadena visitas consecutivas cuyo hueco de fechas es **≤ 3 días** en el mismo grupo (`siguiente.visited_at - actual.visited_at <= 3 días`); un hueco mayor abre un grupo nuevo.
4. Cada grupo expone `startDate`/`endDate` (mín/máx `visited_at` del grupo) y `placeNames` (nombres únicos, en orden de aparición).

En `VisitadosTab.tsx`, cada grupo se pinta como una cabecera ("30 oct – 5 nov · Roma, Nápoles, Palermo") seguida de las mismas tarjetas de lugar que ya genera `groupByPlace` — el render de cada tarjeta no cambia, solo qué agrupa visualmente el conjunto de tarjetas. Los grupos se muestran de más reciente a más antiguo; "Sin fecha" va al final, fuera de cualquier grupo.

**Test:** `groupTrips.test.ts` — huecos de 3 días exactos (se agrupan) y 4 días (no se agrupan, frontera), fechas nulas mezcladas con fechas válidas, una sola visita, visitas pasadas desordenadas, cadena de 3+ visitas (caso real: Roma 30 oct, Nápoles 2 nov, Palermo 5 nov → un solo grupo).

## (d) Fecha completa + nota editable

### Migración

```sql
-- supabase/migrations/0030_visit_note_edit.sql

drop function if exists public.update_visit(uuid, date, boolean);

create or replace function public.update_visit(
  p_visit_id uuid,
  p_visited_at date,
  p_note text,
  p_together boolean
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_space_id uuid;
  v_created_by uuid;
  v_other_member_id uuid;
begin
  if auth.uid() is null then
    raise exception 'not_authenticated';
  end if;

  select space_id, created_by into v_space_id, v_created_by
  from public.place_visits
  where id = p_visit_id;

  if v_space_id is null or not public.is_space_member(v_space_id) then
    raise exception 'not_a_member';
  end if;

  update public.place_visits
  set visited_at = p_visited_at,
      note = p_note
  where id = p_visit_id;

  select user_id into v_other_member_id
  from public.space_members
  where space_id = v_space_id and user_id <> v_created_by
  limit 1;

  if v_other_member_id is not null then
    if p_together then
      insert into public.place_visit_participants (visit_id, user_id, space_id)
      values (p_visit_id, v_other_member_id, v_space_id)
      on conflict (visit_id, user_id) do nothing;
    else
      delete from public.place_visit_participants
      where visit_id = p_visit_id and user_id = v_other_member_id;
    end if;
  end if;
end;
$$;

revoke execute on function public.update_visit(uuid, date, text, boolean) from public;
revoke execute on function public.update_visit(uuid, date, text, boolean) from anon;
grant execute on function public.update_visit(uuid, date, text, boolean) to authenticated;
```

Idéntica a la función viva en `0016` (mismas comprobaciones de autenticación/membresía, mismo toggle de `place_visit_participants` para "juntos") más la actualización de `note`.

### Cliente

- `AddVisitForm.tsx`: `<input type="month">` → `<input type="date">`. Se añade un `<textarea>` "Nota" opcional; hoy siempre manda `p_note: null`, pasa a mandar el texto introducido (o `null` si está vacío).
- `EditVisitForm.tsx`: mismo cambio de `month` → `date`. Se añade el mismo `<textarea>` "Nota", precargado con `visit.note`. La llamada pasa de `update_visit(id, visited_at, together)` a `update_visit(id, visited_at, note, together)`.
- Si el `select` que carga visitas en `VisitadosTab.tsx` no pide hoy la columna `note`, se añade ahí para que `EditVisitForm` pueda precargarla.

## (e) Aviso de lugares sin coordenadas

Sin migración, sin RPC nuevo. En las tarjetas de lugar de `VisitadosTab.tsx` (dentro del agrupado por viaje de (c)), si `place.lat == null || place.lng == null`, se añade un badge junto al nombre: "⚠️ sin ubicación en el mapa". Puramente informativo — el lugar sigue sin pin en `VisitMap.tsx` como hoy, pero ahora se ve el motivo en la lista.

## Verificación

- Migraciones aplicadas con `supabase db push` y verificadas con `supabase db query --linked` antes de tocar cliente.
- `npm test` (Vitest): tests nuevos para `countPlacesByCategory` y `groupVisitsIntoTrips`, más regresión del resto de la suite.
- Build + lint limpios.
- E2E con Playwright contra la cuenta real (`albeerpp@gmail.com`), cubriendo: contadores de chip tras cambiar de zona/persona, reordenar un item de deseos (botones ↑/↓), marcar un item como visitado, grupos de viaje usando el caso real de Italia (Roma/Nápoles/Palermo, ya en la base de datos), editar fecha+nota de una visita existente, y el badge de "sin coordenadas" en un lugar sin lat/lng.
