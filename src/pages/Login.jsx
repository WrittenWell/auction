import { useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { supabase } from '../lib/supabase'

export default function Login() {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState(null)
  const [loading, setLoading] = useState(false)
  const navigate = useNavigate()
  const location = useLocation()

  const handleSubmit = async (e) => {
    e.preventDefault()
    setLoading(true)
    setError(null)
    const { error } = await supabase.auth.signInWithPassword({ email, password })
    if (error) { setError(error.message); setLoading(false); return }
    navigate(location.state?.from ?? '/')
  }

  return (
    <div className="max-w-sm mx-auto pt-12">
      <h1 className="text-3xl font-black uppercase tracking-tight mb-6" style={{ fontFamily: 'Impact, Arial Black, sans-serif' }}>
        Sign <span className="text-[#cc0000]">In</span>
      </h1>
      <form onSubmit={handleSubmit} className="space-y-4">
        <div>
          <label className="block text-sm text-[#999] mb-1">Email</label>
          <input type="email" required value={email} onChange={e => setEmail(e.target.value)}
            className="w-full bg-[#1c1c1c] border border-[#333] rounded px-3 py-2 text-white focus:border-[#cc0000] focus:outline-none" />
        </div>
        <div>
          <label className="block text-sm text-[#999] mb-1">Password</label>
          <input type="password" required value={password} onChange={e => setPassword(e.target.value)}
            className="w-full bg-[#1c1c1c] border border-[#333] rounded px-3 py-2 text-white focus:border-[#cc0000] focus:outline-none" />
        </div>
        <p className="text-right text-sm"><Link to="/forgot-password" className="text-[#cc0000] hover:underline">Forgot password?</Link></p>
        {error && <p className="text-[#cc0000] text-sm">{error}</p>}
        <button type="submit" disabled={loading}
          className="w-full bg-[#cc0000] hover:bg-red-700 disabled:opacity-50 text-white font-bold py-2 rounded uppercase tracking-wide transition-colors">
          {loading ? 'Signing in…' : 'Sign In'}
        </button>
      </form>
      <p className="text-[#666] text-sm mt-4 text-center">
        No account? <Link to="/register" className="text-[#cc0000] hover:underline">Join the market</Link>
      </p>
    </div>
  )
}
