import { haptic } from '../utils/haptics.js'
import { ReceiptIcon, PackageIcon, ClockIcon, BarChartIcon, MenuIcon } from './Icons.jsx'

// Barra inferior tipo app nativa de Android (visible solo en teléfono/tablet).
// Da acceso directo a los módulos principales; el resto queda en "Más" (menú lateral).
const TABS = [
  { id: 'pos', label: 'Caja', Icon: ReceiptIcon, matches: ['pos', 'caja'] },
  { id: 'inventario', label: 'Inventario', Icon: PackageIcon, matches: ['inventario'] },
  { id: 'historial', label: 'Ventas', Icon: ClockIcon, matches: ['historial', 'deudas'] },
  { id: 'reportes', label: 'Reportes', Icon: BarChartIcon, matches: ['reportes', 'dashboard'] },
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
              <t.Icon size={20} />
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
          <MenuIcon size={20} />
        </span>
        <span>Más</span>
      </button>
    </nav>
  )
}
