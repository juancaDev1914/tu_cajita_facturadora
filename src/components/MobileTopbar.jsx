import { StoreIcon } from './Icons.jsx'

// Barra superior visible solo en pantallas pequeñas: marca, título y estado de conexión.
// El botón de menú (hamburguesa) vive únicamente en BottomNav ("Más") para evitar duplicados.
export default function MobileTopbar({ title, isOnline }) {
  return (
    <header className="mobile-topbar">
      <span className="brand-emblem" style={{ width: 34, height: 34, borderRadius: 10 }}>
        <StoreIcon size={18} />
      </span>
      <div className="mt-title">
        <strong>{title}</strong>
        <span className={`mt-status ${isOnline ? 'on' : 'off'}`}>
          {isOnline ? 'En línea' : 'Sin conexión'}
        </span>
      </div>
    </header>
  )
}
