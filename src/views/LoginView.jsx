import { useState } from 'react'
import { useStore } from '../context/StoreContext.jsx'
import { StoreIcon, LogInIcon, EyeIcon, EyeOffIcon, AlertIcon } from '../components/Icons.jsx'

export default function LoginView({ onOpenLegal }) {
  const { login, loginCloud, cloudConfigured, settings, users, loadDevDemoData } = useStore()
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [showPass, setShowPass] = useState(false)
  const [loading, setLoading] = useState(false)
  const [remember, setRemember] = useState(true)

  const submit = async (e) => {
    e.preventDefault()
    setError('')
    if (!username.trim() || !password) {
      setError('Ingresa el usuario o correo y la contraseña')
      return
    }
    setLoading(true)
    const input = username.trim()
    const isEmail = input.includes('@')

    if (isEmail && cloudConfigured) {
      const cloudRes = await loginCloud(input, password)
      if (cloudRes.ok) {
        setLoading(false)
        return
      }
      // Respaldo local (por si cambió la clave en local o está sin conexión)
      const localRes = login(input, password)
      setLoading(false)
      if (!localRes.ok) setError(cloudRes.error || localRes.error)
      return
    }

    // Inicio por nombre de usuario: si tiene correo vinculado y Supabase está configurado,
    // priorizamos loginCloud para mantener la sincronización en tiempo real entre dispositivos.
    if (cloudConfigured) {
      const matched = (users || []).find(
        (u) => u.active && u.username?.toLowerCase() === input.toLowerCase() && u.email?.includes('@'),
      )
      if (matched) {
        const cloudRes = await loginCloud(matched.email, password)
        if (cloudRes.ok) {
          setLoading(false)
          return
        }
        const localFallback = login(input, password)
        setLoading(false)
        if (!localFallback.ok) setError(cloudRes.error || localFallback.error)
        return
      }
    }
    const localRes = login(input, password)
    setLoading(false)
    if (!localRes.ok) {
      if (cloudConfigured && !(users || []).length && !isEmail) {
        setError('En un dispositivo nuevo inicia sesión con tu correo electrónico (ej. tucorreo@ejemplo.com) y contraseña')
      } else {
        setError(localRes.error)
      }
    }
  }

  const handleDemo = async (user, pass) => {
    if (loadDevDemoData) await loadDevDemoData({ replace: true })
    setUsername(user)
    setPassword(pass)
    setError('')
  }

  const goToRegister = () => {
    const params = new URLSearchParams(window.location.search)
    params.set('view', 'registro')
    window.location.search = params.toString()
  }

  return (
    <div className="login-screen">
      <form className="login-card" onSubmit={submit}>
        <div className="login-brand">
          <span className="brand-emblem"><StoreIcon size={24} /></span>
          <div>
            <h1>{settings?.businessName || 'Cajita POS'}</h1>
            <p>Inicia sesión en tu negocio</p>
          </div>
        </div>

        {error && (
          <div className="login-error">
            <AlertIcon size={16} />
            <span>{error}</span>
          </div>
        )}

        <label className="login-field">
          Correo o usuario
          <input
            className="input"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            placeholder="correo@ejemplo.com o admin"
            autoFocus
            autoComplete="username"
          />
        </label>
        <label className="login-field">
          Contraseña
          <div className="pw-wrap">
            <input
              className="input"
              type={showPass ? 'text' : 'password'}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••"
              autoComplete="current-password"
            />
            <button type="button" className="btn-icon" onClick={() => setShowPass((v) => !v)} aria-label="Mostrar contraseña">
              {showPass ? <EyeOffIcon size={18} /> : <EyeIcon size={18} />}
            </button>
          </div>
        </label>

        <label className="login-remember">
          <input
            type="checkbox"
            checked={remember}
            onChange={(e) => setRemember(e.target.checked)}
          />
          <span>Recordarme en este dispositivo</span>
        </label>

        <button className="btn-primary btn-big btn-with-icon" type="submit" disabled={loading}>
          {!loading && <LogInIcon size={18} />}
          <span>{loading ? 'Ingresando…' : 'Iniciar sesión'}</span>
        </button>

        <div className="login-hint">
          <strong>¿Aún no tienes una tienda?</strong>
          <button type="button" className="btn-link" style={{ marginTop: 8 }} onClick={goToRegister}>
            Crear mi negocio →
          </button>
        </div>

        {/* Credenciales de prueba solo en desarrollo */}
        {import.meta.env.DEV && (
          <div className="login-quick" onClick={() => handleDemo('admin', 'admin123')}>
            <span>💡</span>
            <span>Usuario de prueba: <code>admin</code> / <code>admin123</code></span>
          </div>
        )}

        <div style={{ marginTop: 14, paddingTop: 12, borderTop: '1px solid #e2e8f0', display: 'flex', justifyContent: 'center', gap: 12, flexWrap: 'wrap', fontSize: '0.78rem' }}>
          <button type="button" className="btn-link" onClick={() => onOpenLegal?.('privacidad')}>Privacidad (Ley 1581)</button>
          <span className="muted">·</span>
          <button type="button" className="btn-link" onClick={() => onOpenLegal?.('terminos')}>Términos</button>
          <span className="muted">·</span>
          <button type="button" className="btn-link" onClick={() => onOpenLegal?.('cookies')}>Cookies</button>
        </div>
      </form>
    </div>
  )
}
