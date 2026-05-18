import { useAuth } from '@clerk/clerk-react'
import { useEffect } from 'react'
import { setAuthToken } from '../api/client'

export function AuthSync() {
  const { getToken, isSignedIn } = useAuth()

  useEffect(() => {
    if (!isSignedIn) {
      setAuthToken(null)
      return
    }
    const refresh = async () => setAuthToken(await getToken())
    refresh()
    const id = setInterval(refresh, 50_000)
    return () => clearInterval(id)
  }, [isSignedIn, getToken])

  return null
}
