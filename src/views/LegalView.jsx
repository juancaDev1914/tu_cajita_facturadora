import { useState } from 'react'

const TABS = [
  { id: 'privacidad', label: '🔒 Privacidad y Habeas Data' },
  { id: 'terminos', label: '📜 Términos y Condiciones' },
  { id: 'cookies', label: '🍪 Cookies y Almacenamiento' },
]

export default function LegalView({ initialTab = 'privacidad', onBack }) {
  const [tab, setTab] = useState(TABS.some((t) => t.id === initialTab) ? initialTab : 'privacidad')

  const goBack = () => {
    if (onBack) {
      onBack()
      return
    }
    window.history.pushState({}, '', '/')
    window.location.reload()
  }

  return (
    <div className="login-screen" style={{ alignItems: 'flex-start', paddingTop: 28, paddingBottom: 48 }}>
      <div className="login-card" style={{ maxWidth: 820, width: '100%' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap', marginBottom: 14 }}>
          <div>
            <h1 style={{ margin: 0, fontSize: '1.35rem' }}>Marco Legal — República de Colombia</h1>
            <p className="muted tiny" style={{ margin: '4px 0 0' }}>
              Tu Cajita Facturadora · Última actualización: diciembre de 2026
            </p>
          </div>
          <button type="button" className="btn-ghost btn-sm" onClick={goBack}>
            ← Volver
          </button>
        </div>

        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 18 }}>
          {TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              className={tab === t.id ? 'btn-primary btn-sm' : 'btn-ghost btn-sm'}
              onClick={() => setTab(t.id)}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div style={{ fontSize: '0.92rem', lineHeight: 1.6, color: '#1e293b', maxHeight: '65vh', overflowY: 'auto', paddingRight: 6 }}>
          {tab === 'privacidad' && (
            <section>
              <h2>Política de Tratamiento de Datos Personales (Habeas Data)</h2>
              <p>
                En cumplimiento de la <strong>Ley Estatutaria 1581 de 2012</strong>, el{' '}
                <strong>Decreto Reglamentario 1377 de 2013</strong>, el{' '}
                <strong>Decreto Único Reglamentario 1074 de 2015</strong> y las directrices de la{' '}
                <strong>Superintendencia de Industria y Comercio (SIC)</strong> de Colombia, se
                informa a los usuarios y titulares de datos personales lo siguiente:
              </p>

              <h3>1. Responsable del Tratamiento</h3>
              <p>
                <strong>Tu Cajita Facturadora</strong> actúa como plataforma tecnológica de punto de
                venta (POS) y gestión administrativa. Cuando un comercio o persona natural registra
                su negocio en la plataforma, dicho comercio actúa como{' '}
                <strong>Responsable del Tratamiento</strong> respecto de los datos de sus clientes,
                proveedores y empleados, y la plataforma actúa como{' '}
                <strong>Encargada del Tratamiento</strong> en la infraestructura en la nube.
              </p>

              <h3>2. Datos Personales Recopilados</h3>
              <ul>
                <li>Datos de registro y autenticación: nombre completo, correo electrónico y credenciales cifradas.</li>
                <li>Datos del negocio: razón social, NIT o documento tributario, dirección, teléfono y configuración comercial.</li>
                <li>Datos operativos: productos, ventas, arqueos de caja, cuentas por cobrar/pagar y nómina interna.</li>
              </ul>

              <h3>3. Finalidades del Tratamiento</h3>
              <ul>
                <li>Permitir la creación, administración y aislamiento seguro de cada negocio (multi-tenant).</li>
                <li>Emitir comprobantes de venta, reportes contables internos, control de inventario y arqueos de caja.</li>
                <li>Garantizar la continuidad del servicio (sincronización en la nube y respaldo local offline-first).</li>
                <li>Atender soporte técnico, requerimientos de seguridad y obligaciones legales vigentes en Colombia.</li>
              </ul>

              <h3>4. Derechos de los Titulares (Derechos ARCO)</h3>
              <p>
                De acuerdo con el artículo 8 de la Ley 1581 de 2012, todo titular tiene derecho a:
              </p>
              <ul>
                <li><strong>Conocer, actualizar y rectificar</strong> sus datos personales frente al Responsable.</li>
                <li><strong>Solicitar prueba de la autorización</strong> otorgada para el tratamiento.</li>
                <li><strong>Ser informado</strong> respecto del uso que se ha dado a sus datos personales.</li>
                <li><strong>Presentar quejas ante la SIC</strong> por infracciones a la ley, previo agotamiento del trámite de consulta o reclamo.</li>
                <li><strong>Revocar la autorización y/o solicitar la supresión</strong> del dato cuando no exista deber legal o contractual de conservarlo.</li>
                <li><strong>Acceder en forma gratuita</strong> a sus datos personales objeto de tratamiento.</li>
              </ul>

              <h3>5. Transferencia Internacional, Seguridad y Plazos de Atención</h3>
              <p>
                Los datos sincronizados en la nube se almacenan en infraestructura con cifrado en
                tránsito (TLS/HTTPS), aislamiento por negocio mediante Row Level Security (RLS) y
                controles de acceso. Conforme a los artículos 14 y 15 de la Ley 1581 de 2012, las
                <strong> consultas</strong> se atenderán en un término máximo de{' '}
                <strong>diez (10) días hábiles</strong> y los <strong>reclamos</strong> en un
                término máximo de <strong>quince (15) días hábiles</strong>. El titular puede
                ejercer sus derechos desde Configuración o contactando al administrador del negocio
                respectivo.
              </p>
              <p>
                <strong>Aviso tributario (DIAN):</strong> Los comprobantes generados localmente por
                la aplicación son documentos internos de control de ventas y <strong>no sustituyen
                una Factura Electrónica de Venta validada por la DIAN</strong> (Resolución 000165 de
                2023).
              </p>
            </section>
          )}

          {tab === 'terminos' && (
            <section>
              <h2>Términos y Condiciones de Uso</h2>
              <p>
                El acceso y uso de <strong>Tu Cajita Facturadora</strong> se rige por las leyes de la
                República de Colombia, incluyendo el <strong>Código de Comercio</strong>, la{' '}
                <strong>Ley 527 de 1999</strong> (comercio electrónico y mensajes de datos) y la{' '}
                <strong>Ley 1480 de 2011</strong> (Estatuto del Consumidor).
              </p>

              <h3>1. Objeto del Servicio</h3>
              <p>
                La aplicación provee herramientas de facturación interna en punto de venta (POS),
                control de inventario, apertura y cierre de caja, cuentas por cobrar/pagar y cálculo
                informativo de nómina para comercios y emprendimientos.
              </p>

              <h3>2. Aclaración Fiscal sobre Facturación Electrónica (DIAN)</h3>
              <p>
                Conforme a la normativa tributaria colombiana (incluyendo el Estatuto Tributario y la{' '}
                <strong>Resolución DIAN 000165 de 2023</strong> sobre Documento Equivalente
                Electrónico POS y Factura Electrónica de Venta), el módulo de comprobantes de esta
                aplicación genera registros internos y códigos de referencia locales mientras no se
                encuentre integrado con un Proveedor Tecnológico autorizado o software propio
                habilitado ante la DIAN. Cada comercio es responsable de cumplir sus obligaciones
                tributarias y de facturación electrónica ante la DIAN.
              </p>

              <h3>3. Cuentas, Multi-Negocio y Responsabilidad del Usuario</h3>
              <ul>
                <li>Cada usuario es responsable de la confidencialidad de su contraseña y de los roles que asigne a sus vendedores o cajeros.</li>
                <li>Queda prohibido usar la plataforma para actividades ilícitas, suplantación de identidad o evasión fiscal.</li>
                <li>El usuario puede exportar sus respaldos en formato JSON o CSV en cualquier momento.</li>
              </ul>

              <h3>4. Disponibilidad y Limitación de Responsabilidad</h3>
              <p>
                La aplicación opera bajo un esquema híbrido con soporte offline-first en el navegador y
                sincronización en la nube cuando está conectada a Supabase. No nos hacemos
                responsables por pérdida de datos causada por borrado manual del almacenamiento del
                navegador cuando no se haya sincronizado ni descargado copia de seguridad.
              </p>
            </section>
          )}

          {tab === 'cookies' && (
            <section>
              <h2>Política de Cookies y Almacenamiento Local</h2>
              <p>
                En cumplimiento de la <strong>Ley 1581 de 2012</strong> y la{' '}
                <strong>Guía de la SIC sobre uso de cookies y tecnologías similares</strong>,
                informamos qué tecnologías utiliza esta aplicación en tu navegador:
              </p>

              <h3>1. Almacenamiento Estrictamente Necesario (No desactivable)</h3>
              <ul>
                <li>
                  <strong>IndexedDB (<code>cajita-pos-db</code>) y <code>localStorage</code>:</strong>{' '}
                  almacenan el catálogo, ventas, caja y respaldos de seguridad para que el punto de
                  venta funcione sin interrupciones incluso sin conexión a internet.
                </li>
                <li>
                  <strong>Tokens de Sesión (Supabase Auth / <code>sessionStorage</code>):</strong>{' '}
                  mantienen la sesión autenticada del usuario de forma segura.
                </li>
                <li>
                  <strong>Service Worker (<code>sw.js</code>):</strong> almacena en caché los archivos
                  de la interfaz para carga rápida y modo offline.
                </li>
                <li>
                  <strong>Preferencia de consentimiento (<code>cajita_cookie_consent_v1</code>):</strong>{' '}
                  recuerda tu elección sobre este aviso de cookies.
                </li>
              </ul>

              <h3>2. Analítica y Medición (Opcional)</h3>
              <p>
                Actualmente la aplicación <strong>no utiliza cookies publicitarias ni rastreadores de
                terceros con fines de marketing</strong>. Si en el futuro se habilitan métricas de
                rendimiento o analítica anónima, solo se activarán si otorgas tu consentimiento
                expreso.
              </p>

              <h3>3. Gestión desde el Navegador</h3>
              <p>
                Puedes borrar o bloquear cookies y datos del sitio desde la configuración de tu
                navegador (Chrome, Edge, Safari, Firefox). Ten en cuenta que eliminar los datos del
                sitio borrará la información almacenada únicamente de forma local si no ha sido
                sincronizada o exportada previamente.
              </p>
            </section>
          )}
        </div>
      </div>
    </div>
  )
}
