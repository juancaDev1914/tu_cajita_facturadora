import { haptic } from '../utils/haptics.js'

// Barra inferior tipo app nativa de Android (visible solo en teléfono/tablet).
// Da acceso directo a los módulos principales; el resto queda en "Más" (menú lateral).
const TABS = [
  { id: 'pos', label: 'Caja', icon: '🧾', matches: ['pos', 'caja'] },
  { id: 'inventario', label: 'Inventario', icon: '📦', matches: ['inventario'] },
  { id: 'historial', label: 'Ventas', icon: '🕓', matches: ['historial', 'deudas'] },
  { id: 'reportes', label: 'Reportes', icon: '📊', matches: ['reportes', 'dashboard'] },
]

export default function BottomNav({ view, setView, allowed, onMore, user }) {
  const tabs = TABS.filter((t) => t.matches.some((m) => allowed.includes(m))).map((t) => ({
    ...t,
    targetId: allowed.includes(t.id) ? t.id : t.matches.find((m) => allowed.includes(m)),
    label: t.id === 'historial' && user?.role === 'vendedor' ? 'Mis ventas' : t.label,
  }))

  // "Más" queda activo cuando la vista actual no es una pestaña (usuarios, nómina, configuración)
  const moreActive = !tabs.some((t) => t.matches.includes(view))

  const go = (id) => {
    haptic()
    setView(id)
  }

  return (
    <nav className="bottom-nav" aria-label="Navegación principal">
      {tabs.map((t) => {
        const isActive = t.matches.includes(view)
        return (
          <button
            key={t.id}
            className={`bn-item ${isActive ? 'active' : ''}`}
            onClick={() => go(t.targetId)}
            aria-current={isActive ? 'page' : undefined}
          >
            <span className="bn-ico" aria-hidden="true">
              {t.icon}
            </span>
            <span>{t.label}</span>
          </button>
        )
      })}
      <button
        className={`bn-item ${moreActive ? 'active' : ''}`}
        onClick={() => {
          haptic()
          onMore()
        }}
        aria-label="Más opciones"
      >
        <span className="bn-ico" aria-hidden="true">
          ☰
        </span>
        <span>Más</span>
      </button>
    </nav>
  )
}
