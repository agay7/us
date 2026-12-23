// Tiny pub/sub so an avatar upload on one screen (Perfil) can tell every
// other mounted <Avatar> for that same user to refetch — needed because
// BottomNav lives in the (app) layout and never remounts while navigating
// client-side, so its Avatar instance would otherwise keep showing
// whatever it first resolved for the rest of the session.
type Listener = (userId: string) => void

const listeners = new Set<Listener>()

export function notifyAvatarChanged(userId: string) {
  for (const listener of listeners) listener(userId)
}

export function subscribeAvatarChanged(listener: Listener): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}
