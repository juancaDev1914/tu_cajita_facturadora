import { useState } from 'react'
import { useStore } from '../context/StoreContext.jsx'
import { BUSINESS_PRESETS } from '../data/businessPresets.js'
import { isValidEmail } from '../utils/auth.js'
import { StoreIcon, AlertIcon } from '../components/Icons.jsx'

const PRESET_IDS = ['tienda', 'restaurante', 'cafeteria', 'bar', 'farmacia', 'ropa', 'personalizado']

export default function RegisterView({ onOpenLegal }) {
  const { completeSetup, registerCloud, cloudConfigured } = useStore()
  const [step, setStep] = useState(1)
  const [acceptedLegal, setAcceptedLegal] = useState(false)
  const [formData, setFormData] = useState({
    businessName: '',
    businessType: 'tienda',
    address: '',
    phone: '',
    taxId: '',
    adminName: '',
    adminUser: 'admin',
    adminEmail: '',
    adminPass: '',
    confirmPass: '',
  })
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)

  const handleChange = (e) => {
    const { name, value } = e.target
    setFormData((prev) => ({ ...prev, [name]: value }))
  }

  const validate = () => {
    const { businessName, adminUser, adminPass, confirmPass, adminEmail } = formData
    if (!businessName.trim()) { setError('Escribe el nombre de tu negocio'); return false }
    if (!adminUser.trim() || adminUser.length < 3) { setError('El usuario debe tener al menos 3 caracteres'); return false }
    if (!adminPass || adminPass.length < 4) { setError('La contraseña debe tener al menos 4 caracteres'); return false }
    if (cloudConfigured && adminEmail.trim() && adminPass.length < 6) {
      setError('Para sincronizar en la nube con tu correo, la contraseña debe tener al menos 6 caracteres')
      return false
    }
    if (adminPass !== confirmPass) { setError('Las contraseñas no coinciden'); return false }
    if (adminEmail.trim() && !isValidEmail(adminEmail)) { setError('Escribe un correo válido'); return false }
    if (!acceptedLegal) { setError('Debes aceptar la Política de Privacidad (Ley 1581 de 2012) y los Términos y Condiciones'); return false }
    setError('')
    return true
  }

  const handleSubmit = async (e) => {
    e.preventDefault()
    if (!validate()) return
    setLoading(true)
    const res = completeSetup({
      businessName: formData.businessName,
      businessType: formData.businessType,
      address: formData.address,
      phone: formData.phone,
      adminName: formData.adminName,
      adminUser: formData.adminUser,
      adminPass: formData.adminPass,
      adminEmail: formData.adminEmail,
      legalAcceptedAt: new Date().toISOString(),
    })
    if (!res.ok) {
      setLoading(false)
      setError('No se pudo crear la tienda. Revisa los datos.')
      return
    }
    if (cloudConfigured && formData.adminEmail.trim() && formData.adminPass.length >= 6) {
      const cloudRes = await registerCloud({
        email: formData.adminEmail.trim(),
        password: formData.adminPass,
        businessName: formData.businessName,
        businessType: formData.businessType,
        taxId: formData.taxId,
        address: formData.address,
        phone: formData.phone,
        adminName: formData.adminName || 'Administrador',
      })
      if (!cloudRes?.ok) {
        setLoading(false)
        setError(cloudRes?.error || 'No se pudo sincronizar con Supabase. Revisa tu correo y contraseña.')
        return
      }
    }
    setLoading(false)
    goToLogin()
  }

  const goToLogin = () => {
    const params = new URLSearchParams(window.location.search)
    params.delete('view')
    window.location.search = params.toString()
  }

  return (
    <div className="register-screen">
      <form className="register-card" onSubmit={handleSubmit}>
        <div className="register-brand">
          <span className="brand-emblem"><StoreIcon size={24} /></span>
          <div>
            <h1>Crear mi tienda</h1>
            <p>Configura tu negocio y tu cuenta de administrador</p>
          </div>
        </div>

        {error && (
          <div className="login-error">
            <AlertIcon size={16} />
            <span>{error}</span>
          </div>
        )}

        {step === 1 && (
          <>
            <label className="login-field">
              Nombre del negocio / Razón Social *
              <input className="input" name="businessName" value={formData.businessName} onChange={handleChange} placeholder="Ej. Tienda La Esquina" autoFocus required />
            </label>
            <label className="login-field">
              NIT / Identificación tributaria
              <input className="input" name="taxId" value={formData.taxId} onChange={handleChange} placeholder="Ej. 900.123.456-1" />
            </label>
            <label className="login-field">
              Dirección
              <input className="input" name="address" value={formData.address} onChange={handleChange} placeholder="Cra 10 # 20-30" />
            </label>
            <label className="login-field">
              Teléfono / WhatsApp
              <input className="input" name="phone" value={formData.phone} onChange={handleChange} placeholder="300 000 0000" />
            </label>
            <p className="muted tiny" style={{ marginTop: -6, marginBottom: 12 }}>
              Estos datos aparecen en las facturas y tickets de tu negocio.
            </p>
          </>
        )}

        {step === 2 && (
          <>
            <p className="muted" style={{ marginBottom: 12 }}>¿Qué tipo de negocio es?</p>
            <div className="preset-grid">
              {PRESET_IDS.map((id) => {
                const p = BUSINESS_PRESETS[id]
                return (
                  <button
                    type="button"
                    key={id}
                    className={`preset-card ${formData.businessType === id ? 'active' : ''}`}
                    onClick={() => setFormData((prev) => ({ ...prev, businessType: id }))}
                  >
                    <strong>{p.label}</strong>
                    <small>{p.description}</small>
                    <small className="tiny muted">{p.categories.length ? `${p.categories.length} categorías sugeridas` : 'Empieza vacío'}</small>
                  </button>
                )
              })}
            </div>
          </>
        )}

        {step === 3 && (
          <>
            <label className="login-field">
              Tu nombre *
              <input className="input" name="adminName" value={formData.adminName} onChange={handleChange} placeholder="Ej. Juan Pérez" required />
            </label>
            <label className="login-field">
              Usuario de administrador *
              <input className="input" name="adminUser" value={formData.adminUser} onChange={handleChange} placeholder="admin" required />
            </label>
            <label className="login-field">
              Correo electrónico
              <input className="input" type="email" name="adminEmail" value={formData.adminEmail} onChange={handleChange} placeholder="tucorreo@empresa.com" />
            </label>
            <label className="login-field">
              Contraseña *
              <input className="input" type="password" name="adminPass" value={formData.adminPass} onChange={handleChange} placeholder="Mínimo 4 caracteres" required />
            </label>
            <label className="login-field">
              Confirmar contraseña *
              <input className="input" type="password" name="confirmPass" value={formData.confirmPass} onChange={handleChange} placeholder="Repite tu contraseña" required />
            </label>
            <p className="muted tiny" style={{ marginTop: -6, marginBottom: 12 }}>
              El correo es solo un dato de contacto: la cuenta no se confirma ni se bloquea por correo.
            </p>
            <label className="check-row" style={{ marginBottom: 12, fontSize: '0.82rem', alignItems: 'flex-start' }}>
              <input
                type="checkbox"
                checked={acceptedLegal}
                onChange={(e) => setAcceptedLegal(e.target.checked)}
                style={{ marginTop: 2 }}
              />
              <span>
                Autorizo el tratamiento de datos personales conforme a la{' '}
                <button type="button" className="btn-link" onClick={() => onOpenLegal?.('privacidad')}>
                  Política de Privacidad (Ley 1581 de 2012)
                </button>{' '}
                y acepto los{' '}
                <button type="button" className="btn-link" onClick={() => onOpenLegal?.('terminos')}>
                  Términos y Condiciones
                </button>.
              </span>
            </label>
          </>
        )}

        <div className="register-actions">
          {step > 1 && <button type="button" className="btn-ghost" onClick={() => setStep((s) => s - 1)}>← Atrás</button>}
          {step < 3 && <button type="button" className="btn-primary" onClick={() => setStep((s) => s + 1)}>Siguiente →</button>}
          {step === 3 && <button type="submit" className="btn-primary btn-big" disabled={loading}>{loading ? 'Creando…' : '✅ Crear mi negocio'}</button>}
        </div>

        <div className="register-footer">
          ¿Ya tienes cuenta?{' '}
          <button type="button" className="btn-link" onClick={goToLogin}>Iniciar sesión</button>
        </div>
      </form>
    </div>
  )
}
