import { Outlet, Link, useNavigate } from 'react-router-dom'
import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'

export default function Layout() {
  const [user, setUser] = useState(null)
  const [role, setRole] = useState(null)
  const navigate = useNavigate()

  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session } }) => setUser(session?.user ?? null))
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_e, session) => setUser(session?.user ?? null))
    return () => subscription.unsubscribe()
  }, [])

  // Decides which links to show; the database enforces what each role can do
  const userId = user?.id
  useEffect(() => {
    if (!userId) return
    let stale = false
    supabase.from('profiles').select('role').eq('id', userId).single()
      .then(({ data }) => { if (!stale) setRole(data?.role ?? null) })
    return () => { stale = true; setRole(null) }
  }, [userId])

  const handleSignOut = async () => {
    await supabase.auth.signOut()
    navigate('/')
  }

  return (
    <div className="min-h-screen flex flex-col">
      <header className="bg-[#0a0a0a] border-b border-[#333] sticky top-0 z-50">
        <div className="max-w-6xl mx-auto px-4 py-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
          <Link to="/" className="flex items-center gap-2 group">
            <span className="text-[#cc0000] font-display text-2xl tracking-wide uppercase">
              PUNK ROCK
            </span>
            <span className="text-[#f5c518] font-display text-2xl tracking-wide uppercase">
              FLEA MARKET
            </span>
          </Link>

          <nav className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
            <Link to="/" className="text-[#999] hover:text-white transition-colors">Auctions</Link>
            {user ? (
              <>
                {role === 'admin' && <Link to="/admin" className="text-[#999] hover:text-white transition-colors">Admin</Link>}
                {(role === 'seller' || role === 'admin') && (<>
                <Link to="/sell" className="text-[#999] hover:text-white transition-colors">My Listings</Link>
                <Link to="/sell/new" className="bg-[#cc0000] hover:bg-red-700 text-white px-3 py-1.5 rounded font-semibold transition-colors text-xs uppercase tracking-wide">
                  + List Item
                </Link>
                </>)}
                <Link to="/purchases" className="text-[#999] hover:text-white transition-colors">Purchases</Link>
                <button onClick={handleSignOut} className="text-[#999] hover:text-white transition-colors">Sign Out</button>
              </>
            ) : (
              <>
                <Link to="/login" className="text-[#999] hover:text-white transition-colors">Sign In</Link>
                <Link to="/register" className="bg-[#cc0000] hover:bg-red-700 text-white px-3 py-1.5 rounded font-semibold transition-colors text-xs uppercase tracking-wide">
                  Join
                </Link>
              </>
            )}
          </nav>
        </div>
      </header>

      <main className="flex-1 max-w-6xl w-full mx-auto px-4 py-8">
        <Outlet />
      </main>

      <footer className="border-t border-[#333] mt-12 py-6 text-center text-[#555] text-sm">
        Punk Rock Flea Market — Buy weird stuff from cool people
      </footer>
    </div>
  )
}
