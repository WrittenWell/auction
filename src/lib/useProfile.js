import { useEffect, useState } from 'react'
import { supabase } from './supabase'

// The signed-in user's profile: undefined while loading, null if signed out.
export function useProfile() {
  const [profile, setProfile] = useState(undefined)
  const [error, setError] = useState(false)

  useEffect(() => {
    let stale = false

    const load = async () => {
      const { data: { session } } = await supabase.auth.getSession()
      if (!session) {
        if (!stale) setProfile(null)
        return
      }
      const { data, error } = await supabase
        .from('profiles')
        .select('id, display_name, role')
        .eq('id', session.user.id)
        .single()
      if (stale) return
      if (error) {
        console.error('Could not load profile:', error)
        setError(true)
      } else {
        setProfile(data)
      }
    }

    load()
    return () => { stale = true }
  }, [])

  return { profile, error }
}
