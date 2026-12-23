import { redirect } from 'next/navigation'
import { getSessionAndMembership } from '@/lib/session'
import { SpaceProvider } from '@/lib/space-context'
import { createClient } from '@/lib/supabase/server'
import BottomNav from '@/components/BottomNav'
import ProfileButton from '@/components/ProfileButton'

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const { user, spaceId } = await getSessionAndMembership()

  if (!user) {
    redirect('/login')
  }

  if (!spaceId) {
    redirect('/welcome')
  }

  const supabase = await createClient()
  const { data: profile } = await supabase
    .from('profiles')
    .select('display_name')
    .eq('user_id', user.id)
    .maybeSingle()

  return (
    <SpaceProvider spaceId={spaceId}>
      <div className="relative flex min-h-screen flex-col pb-16">
        <div className="absolute right-3 top-3 z-10">
          <ProfileButton userId={user.id} userName={profile?.display_name ?? ''} />
        </div>
        <main className="flex-1">{children}</main>
        <BottomNav />
      </div>
    </SpaceProvider>
  )
}
