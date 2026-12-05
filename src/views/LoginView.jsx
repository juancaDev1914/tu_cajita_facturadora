import { useState } from 'react'
import { useStore } from '../context/StoreContext.jsx'

export default function LoginView({ onOpenLegal }) {
  const { login, loginCloud, cloudConfigured, settings } = useStore()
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
    const isEmail = username.includes('@')
    if (isEmail && cloudConfigured) {
      const cloudRes = await loginCloud(username, password)
      setLoading(false)
      if (!cloudRes.ok) setError(cloudRes.error)
      return
    }
    setTimeout(() => {
      const res = login(username, password)
      setLoading(false)
      if (!res.ok) setError(res.error)
    }, 250)
  }

  const handleDemo = (user, pass) => {
    setUsername(user)
    setPassword(pass)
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
          <span className="logo">🛒</span>
          <div>
            <h1>{settings?.businessName || 'Cajita POS'}</h1>
            <p>Inicia sesión en tu negocio</p>
          </div>
        </div>

        {error && <div className="login-error">⚠️ {error}</div>}

        <label className="login-field">
          Usuario
          <input
            className="input"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            placeholder="admin"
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
              {showPass ? '🙈' : '👁️'}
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

        <button className="btn-primary btn-big" type="submit" disabled={loading}>
          {loading ? 'Ingresando…' : '🔑 Iniciar sesión'}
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
