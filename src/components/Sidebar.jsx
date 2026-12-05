import { useEffect, useState, useCallback } from 'react'
import { roleLabel } from '../utils/auth.js'
import { useStore } from '../context/StoreContext.jsx'
import { haptic } from '../utils/haptics.js'

const NAV = [
  { id: 'pos', label: 'Caja y Facturación', icon: '🧾', matches: ['pos', 'caja'] },
  { id: 'inventario', label: 'Inventario', icon: '📦', matches: ['inventario'] },
  { id: 'historial', label: 'Ventas y Deudas', icon: '🕓', matches: ['historial', 'deudas'] },
  { id: 'reportes', label: 'Reportes y Dashboard', icon: '📊', matches: ['reportes', 'dashboard'] },
  { id: 'usuarios', label: 'Equipo y Nómina', icon: '👥', matches: ['usuarios', 'nomina'] },
  { id: 'configuracion', label: 'Configuración', icon: '⚙️', matches: ['configuracion'] },
]

export default function Sidebar({ view, setView, user, onLogout, allowed, isOpen, onClose }) {
  const { isOnline, settings, exportBackup, cloudBusinessId, syncing } = useStore()
  const [installEvt, setInstallEvt] = useState(null)

  useEffect(() => {
    const handler = (e) => {
      e.preventDefault()
      setInstallEvt(e)
    }
    window.addEventListener('beforeinstallprompt', handler)
    return () => window.removeEventListener('beforeinstallprompt', handler)
  }, [])

  const install = async () => {
    if (!installEvt) return
    installEvt.prompt()
    await installEvt.userChoice.catch(() => {})
    setInstallEvt(null)
  }

  const handleNavClick = useCallback((id) => {
    haptic()
    setView(id)
  }, [setView])

  const items = NAV.filter((item) => item.matches.some((m) => allowed.includes(m))).map((item) => {
    const targetId = allowed.includes(item.id) ? item.id : item.matches.find((m) => allowed.includes(m))
    let label = item.label
    if (item.id === 'historial' && (user?.role === 'vendedor' || !allowed.includes('deudas'))) {
      label = user?.role === 'vendedor' ? 'Mis ventas' : 'Historial de ventas'
    } else if (item.id === 'reportes' && !allowed.includes('dashboard')) {
      label = 'Reportes'
    } else if (item.id === 'reportes' && !allowed.includes('reportes')) {
      label = 'Dashboard'
    } else if (item.id === 'usuarios' && !allowed.includes('nomina')) {
      label = 'Usuarios'
    } else if (item.id === 'usuarios' && !allowed.includes('usuarios')) {
      label = 'Nómina'
    }
    return { ...item, targetId, label }
  })

  return (
    <aside className={`sidebar ${isOpen ? 'open' : ''}`}>
      <div className="sidebar-brand">
        <span className="logo">🛒</span>
        <div>
          <h1>Cajita POS</h1>
          <p>{settings?.businessName || 'Punto de venta'}</p>
        </div>
        <button className="sidebar-close" onClick={onClose} aria-label="Cerrar menú">✕</button>
      </div>

      <nav className="sidebar-nav">
        {items.map((item) => {
          const isActive = item.matches.includes(view)
          return (
            <button
              key={item.id}
              className={`nav-item ${isActive ? 'active' : ''}`}
              onClick={() => handleNavClick(item.targetId)}
            >
              <span className="nav-ico">{item.icon}</span>
              <span>{item.label}</span>
            </button>
          )
        })}
      </nav>

      <div className="sidebar-foot">
        <div className="conn-bar">
          <div className="conn-status">
            <span className={`conn-dot ${isOnline ? 'on' : 'off'}`} />
            <div className="conn-text">
              <strong>{isOnline ? (syncing ? 'Sincronizando…' : 'En línea') : 'Sin conexión'}</strong>
              <small>{cloudBusinessId ? 'Sincronizado con Supabase' : 'Datos guardados en este navegador'}</small>
            </div>
          </div>
          <button className="btn-ghost btn-sm" onClick={exportBackup} title="Descargar respaldo JSON">
            💾 Respaldo
          </button>
        </div>

        {installEvt && (
          <button className="btn-ghost btn-sm install-btn" onClick={install}>
            📲 Instalar app
          </button>
        )}

        <div className="user-bar">
          <span className="avatar">{user?.name?.charAt(0).toUpperCase()}</span>
          <div className="user-info">
            <strong>{user?.name}</strong>
            <small>{roleLabel(user?.role)}</small>
          </div>
          <button className="btn-icon logout" onClick={onLogout} title="Cerrar sesión">⏻</button>
        </div>
      </div>
    </aside>
  )
}
