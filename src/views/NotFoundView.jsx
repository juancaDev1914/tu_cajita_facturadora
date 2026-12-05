export default function NotFoundView({ onGoHome }) {
  const handleBack = () => {
    if (onGoHome) {
      onGoHome()
      return
    }
    window.history.pushState({}, '', '/')
    window.location.href = '/'
  }

  return (
    <div className="login-screen">
      <div className="login-card" style={{ textAlign: 'center', maxWidth: 440 }}>
        <div style={{ fontSize: '3.25rem', lineHeight: 1, marginBottom: 12 }}>🧾</div>
        <div
          style={{
            display: 'inline-block',
            padding: '4px 12px',
            borderRadius: 999,
            background: '#fef2f2',
            color: '#b91c1c',
            fontWeight: 700,
            fontSize: '0.8rem',
            marginBottom: 10,
          }}
        >
          Error 404
        </div>
        <h1 style={{ margin: '0 0 8px', fontSize: '1.5rem' }}>Página no encontrada</h1>
        <p className="muted" style={{ margin: '0 0 20px', lineHeight: 1.5 }}>
          La ruta que intentas abrir no existe o fue movida. Tus ventas, inventario y
          datos siguen a salvo.
        </p>
        <div style={{ display: 'flex', gap: 10, justifyContent: 'center', flexWrap: 'wrap' }}>
          <button type="button" className="btn-primary btn-big" onClick={handleBack}>
            ← Volver al inicio
          </button>
        </div>
      </div>
    </div>
  )
}
