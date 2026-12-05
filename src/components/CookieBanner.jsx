import { useState } from 'react'

const CONSENT_KEY = 'cajita_cookie_consent_v1'

function readConsent() {
  try {
    const raw = localStorage.getItem(CONSENT_KEY)
    return raw ? JSON.parse(raw) : null
  } catch {
    return null
  }
}

export default function CookieBanner({ onOpenLegal }) {
  const [consent, setConsent] = useState(() => readConsent())

  if (consent) return null

  const save = (analytics) => {
    const record = {
      necessary: true,
      analytics: Boolean(analytics),
      acceptedAt: new Date().toISOString(),
      law: 'Ley 1581 de 2012 (CO)',
    }
    try {
      localStorage.setItem(CONSENT_KEY, JSON.stringify(record))
    } catch {
      /* ignore */
    }
    setConsent(record)
  }

  return (
    <div
      role="dialog"
      aria-live="polite"
      aria-label="Aviso de cookies y almacenamiento local"
      style={{
        position: 'fixed',
        bottom: 16,
        left: 16,
        right: 16,
        zIndex: 9999,
        maxWidth: 680,
        margin: '0 auto',
        background: '#0f172a',
        color: '#f8fafc',
        borderRadius: 14,
        padding: '14px 18px',
        boxShadow: '0 12px 32px rgba(15, 23, 42, 0.35)',
        display: 'flex',
        flexDirection: 'column',
        gap: 10,
      }}
    >
      <div style={{ fontSize: '0.86rem', lineHeight: 1.45 }}>
        <strong>🍪 Cookies y Privacidad (Colombia · Ley 1581 de 2012):</strong> Usamos
        almacenamiento local (<code>IndexedDB</code> / <code>localStorage</code>) y cookies técnicas
        estrictamente necesarias para tu sesión y funcionamiento offline del POS.{' '}
        <button
          type="button"
          onClick={() => onOpenLegal?.('cookies')}
          style={{
            background: 'none',
            border: 'none',
            color: '#38bdf8',
            textDecoration: 'underline',
            cursor: 'pointer',
            padding: 0,
            fontSize: 'inherit',
          }}
        >
          Ver política de cookies y datos
        </button>
        .
      </div>
      <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', flexWrap: 'wrap' }}>
        <button
          type="button"
          className="btn-ghost btn-sm"
          style={{ color: '#e2e8f0', borderColor: '#334155' }}
          onClick={() => save(false)}
        >
          Solo necesarias
        </button>
        <button type="button" className="btn-primary btn-sm" onClick={() => save(true)}>
          Aceptar todo
        </button>
      </div>
    </div>
  )
}
