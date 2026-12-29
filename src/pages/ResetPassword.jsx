import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { supabase } from '../lib/supabase'

// Reached from the emailed link, which signs the user in on arrival.
export default function ResetPassword() {
  const [signedIn, setSignedIn] = useState(undefined)
  const [password, setPassword] = useState('')
  const [error, setError] = useState(null)
  const [loading, setLoading] = useState(false)
  const navigate = useNavigate()

  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session } }) => setSignedIn(Boolean(session)))
  }, [])

  const handleSubmit = async (e) => {
    e.preventDefault()
    setLoading(true)
    setError(null)
    const { error } = await supabase.auth.updateUser({ password })
    if (error) { setError(error.message); setLoading(false); return }
    navigate('/')
  }

  if (signedIn === undefined) return <p className="text-[#999]">Loading…</p>

  return (
    <div className="max-w-sm mx-auto pt-12">
      <h1 className="text-3xl font-black uppercase tracking-tight mb-6" style={{ fontFamily: 'Impact, Arial Black, sans-serif' }}>
        New <span className="text-[#cc0000]">Password</span>
      </h1>
      {signedIn ? (
        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label htmlFor="password" className="block text-sm text-[#999] mb-1">New password (at least 8 characters)</label>
            <input id="password" type="password" required minLength={8} autoComplete="new-password" value={password} onChange={e => setPassword(e.target.value)}
              className="w-full bg-[#1c1c1c] border border-[#333] rounded px-3 py-2 text-white focus:border-[#cc0000] focus:outline-none" />
          </div>
          {error && <p role="alert" className="text-[#ff5555] text-sm">{error}</p>}
          <button type="submit" disabled={loading}
            className="w-full bg-[#cc0000] hover:bg-red-700 disabled:opacity-50 text-white font-bold py-2 rounded uppercase tracking-wide transition-colors">
            {loading ? 'Saving…' : 'Save password'}
          </button>
        </form>
      ) : (
        <p className="text-[#999]">
          This link has expired or was already used. <Link to="/forgot-password" className="text-[#cc0000] hover:underline">Get a new one</Link>.
        </p>
      )}
    </div>
  )
}
