import { StoreIcon, SparklePlusIcon, LogInIcon, ArrowRightIcon } from '../components/Icons.jsx'

export default function WelcomeView({ onCreateNew, onSignIn, onOpenLegal }) {
  return (
    <div className="welcome-screen">
      <div className="welcome-shell">
        <div className="welcome-hero">
          <div className="welcome-badge">POS + Inventario · Sincronizado en la nube</div>
          <div className="welcome-logo-row">
            <span className="brand-emblem brand-emblem-lg"><StoreIcon size={28} /></span>
            <h1>Tu Cajita Facturadora</h1>
          </div>
          <p className="welcome-subtitle">
            Controla tus ventas, caja, inventario, fiados y nómina desde cualquier dispositivo.
            ¿Cómo quieres empezar hoy?
          </p>
        </div>

        <div className="welcome-options">
          <button type="button" className="welcome-option welcome-option-primary" onClick={onCreateNew}>
            <span className="welcome-option-icon"><SparklePlusIcon size={24} /></span>
            <div className="welcome-option-body">
              <span className="welcome-option-tag">Nuevo aquí</span>
              <h2>Crear mi negocio desde cero</h2>
              <p>Configura tu tienda, tipo de negocio y cuenta de administrador en menos de 1 minuto.</p>
            </div>
            <span className="welcome-option-arrow"><ArrowRightIcon size={20} /></span>
          </button>

          <button type="button" className="welcome-option" onClick={onSignIn}>
            <span className="welcome-option-icon"><LogInIcon size={22} /></span>
            <div className="welcome-option-body">
              <span className="welcome-option-tag">Ya tengo cuenta</span>
              <h2>Iniciar sesión</h2>
              <p>Accede con tu correo y contraseña para recuperar tus productos, ventas y caja desde la nube.</p>
            </div>
            <span className="welcome-option-arrow"><ArrowRightIcon size={20} /></span>
          </button>
        </div>

        <div className="welcome-footer">
          <button type="button" className="btn-link" onClick={() => onOpenLegal?.('privacidad')}>
            Privacidad (Ley 1581)
          </button>
          <span aria-hidden="true">·</span>
          <button type="button" className="btn-link" onClick={() => onOpenLegal?.('terminos')}>
            Términos
          </button>
          <span aria-hidden="true">·</span>
          <button type="button" className="btn-link" onClick={() => onOpenLegal?.('cookies')}>
            Cookies
          </button>
        </div>
      </div>
    </div>
  )
}
