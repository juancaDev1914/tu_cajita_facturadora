import { useEffect, useState, lazy, Suspense } from 'react'
import { StoreProvider, useStore } from './context/StoreContext.jsx'
import Sidebar from './components/Sidebar.jsx'
import MobileTopbar from './components/MobileTopbar.jsx'
import BottomNav from './components/BottomNav.jsx'
import Toast from './components/Toast.jsx'
import UpdateAlert from './components/UpdateAlert.jsx'
import ErrorBoundary from './components/ErrorBoundary.jsx'
import LoginView from './views/LoginView.jsx'
import RegisterView from './views/RegisterView.jsx'
import WelcomeView from './views/WelcomeView.jsx'
import LegalView from './views/LegalView.jsx'
import NotFoundView from './views/NotFoundView.jsx'
import CookieBanner from './components/CookieBanner.jsx'
import useBackGuard from './hooks/useBackGuard.js'

// Lazy loading de vistas para reducir el bundle inicial
const POSView = lazy(() => import('./views/POSView.jsx'))
const CashView = lazy(() => import('./views/CashView.jsx'))
const InventoryView = lazy(() => import('./views/InventoryView.jsx'))
const SalesView = lazy(() => import('./views/SalesView.jsx'))
const ReportsView = lazy(() => import('./views/ReportsView.jsx'))
const DashboardView = lazy(() => import('./views/DashboardView.jsx'))
const DebtView = lazy(() => import('./views/DebtView.jsx'))
const PayrollView = lazy(() => import('./views/PayrollView.jsx'))
const UsersView = lazy(() => import('./views/UsersView.jsx'))
const SettingsView = lazy(() => import('./views/SettingsView.jsx'))

const VIEW_TITLES = {
  registro: 'Crear cuenta',
  pos: 'Caja / Facturación',
  caja: 'Apertura y cierre de caja',
  inventario: 'Inventario',
  historial: 'Historial de ventas',
  reportes: 'Reportes',
  dashboard: 'Dashboard',
  deudas: 'Deudas',
  nomina: 'Nómina',
  usuarios: 'Usuarios',
  configuracion: 'Configuración',
}

const ALL_ADMIN_VIEWS = ['pos', 'caja', 'inventario', 'historial', 'reportes', 'dashboard', 'deudas', 'nomina', 'usuarios', 'configuracion']
const VENDOR_BASE_VIEWS = ['pos', 'historial']
const LEGAL_PATHS = {
  '/privacidad': 'privacidad',
  '/terminos': 'terminos',
  '/cookies': 'cookies',
}
const KNOWN_PATHS = new Set(['/', '/index.html', '/registro', '/privacidad', '/terminos', '/cookies'])

function LoadingScreen() {
  const { settings } = useStore()
  return (
    <div className="loading-screen">
      <span className="logo">🛒</span>
      <h1>{settings?.businessName || 'Tu Cajita Facturadora'}</h1>
      <p>Cargando…</p>
      <div className="spinner" />
    </div>
  )
}

const UNIFIED_GROUPS = [
  {
    tabs: [
      { id: 'pos', label: 'Facturación', icon: '🧾' },
      { id: 'caja', label: 'Apertura y cierre', icon: '💰' },
    ],
  },
  {
    tabs: [
      { id: 'historial', label: 'Historial de ventas', icon: '🕓' },
      { id: 'deudas', label: 'Deudas / Fiados', icon: '💳' },
    ],
  },
  {
    tabs: [
      { id: 'reportes', label: 'Reportes', icon: '📊' },
      { id: 'dashboard', label: 'Dashboard', icon: '📈' },
    ],
  },
  {
    tabs: [
      { id: 'usuarios', label: 'Usuarios', icon: '🔐' },
      { id: 'nomina', label: 'Nómina', icon: '👥' },
    ],
  },
]

function SectionTabs({ current, allowed, onSelect }) {
  const group = UNIFIED_GROUPS.find((g) => g.tabs.some((t) => t.id === current))
  if (!group) return null
  const visibleTabs = group.tabs.filter((t) => allowed.includes(t.id))
  if (visibleTabs.length < 2) return null
  return (
    <div className="section-tabs" role="tablist">
      {visibleTabs.map((t) => (
        <button
          key={t.id}
          type="button"
          role="tab"
          aria-selected={current === t.id}
          className={`section-tab ${current === t.id ? 'active' : ''}`}
          onClick={() => onSelect(t.id)}
        >
          <span>{t.icon}</span>
          <span>{t.label}</span>
        </button>
      ))}
    </div>
  )
}

function ViewLoader() {
  return (
    <div className="view-loader">
      <div className="spinner" />
    </div>
  )
}

// Al tocar cualquier campo de escritura, su contenido queda seleccionado: se
// borra y se escribe de una, sin tener que seleccionar a mano. Se ignoran los
// selectores de fecha/color, donde seleccionar el texto no aporta nada.
const SELECT_ALL_TYPES = new Set(['text', 'number', 'search', 'tel', 'password', 'email', 'url'])

function useSelectAllOnFocus() {
  useEffect(() => {
    const onFocusIn = (e) => {
      const el = e.target
      if (!el || el.tagName !== 'INPUT' || !SELECT_ALL_TYPES.has(el.type)) return
      // requestAnimationFrame: el input ya tiene el valor final cuando se selecciona
      requestAnimationFrame(() => {
        try {
          el.select()
        } catch {
          /* algunos tipos de input no admiten select() */
        }
      })
    }
    document.addEventListener('focusin', onFocusIn)
    return () => document.removeEventListener('focusin', onFocusIn)
  }, [])
}

function Shell() {
  const { currentUser, ready, needsSetup, settings, cash, isOnline, toast, dismissToast, logout, safety } = useStore()
  const [pathname, setPathname] = useState(() => window.location.pathname || '/')
  const [legalTab, setLegalTab] = useState(() => {
    const p = window.location.pathname
    if (LEGAL_PATHS[p]) return LEGAL_PATHS[p]
    const v = new URLSearchParams(window.location.search).get('legal')
    return v && ['privacidad', 'terminos', 'cookies'].includes(v) ? v : null
  })
  const [isNotFound, setIsNotFound] = useState(() => {
    const p = window.location.pathname || '/'
    if (!KNOWN_PATHS.has(p)) return true
    const fromUrl = new URLSearchParams(window.location.search).get('view')
    return Boolean(fromUrl && !VIEW_TITLES[fromUrl])
  })
  const [view, setView] = useState(() => {
    if (window.location.pathname === '/registro') return 'registro'
    const fromUrl = new URLSearchParams(window.location.search).get('view')
    return fromUrl && VIEW_TITLES[fromUrl] ? fromUrl : 'pos'
  })
  const [sidebarOpen, setSidebarOpen] = useState(false)

  const openLegal = (tab = 'privacidad') => setLegalTab(tab)
  const closeLegal = () => {
    setLegalTab(null)
    if (LEGAL_PATHS[pathname]) {
      window.history.pushState({}, '', '/')
      setPathname('/')
    }
  }
  const goHome = () => {
    window.history.pushState({}, '', '/')
    setPathname('/')
    setIsNotFound(false)
    setLegalTab(null)
    setView('pos')
  }

  // Los campos de escritura se seleccionan solos al enfocarlos
  useSelectAllOnFocus()

  // Vistas permitidas = rol × módulos activos en configuración
  const modules = settings?.modules || ALL_ADMIN_VIEWS
  const adminAllowed = ALL_ADMIN_VIEWS.filter((v) => v === 'configuracion' || modules.includes(v))
  // El vendedor accede a la caja solo si el módulo "Apertura y cierre" está activo
  const vendorAllowed = modules.includes('caja')
    ? [VENDOR_BASE_VIEWS[0], 'caja', ...VENDOR_BASE_VIEWS.slice(1)]
    : VENDOR_BASE_VIEWS
  // La caja solo merece lugar en la navegación si algo hay dentro: caja abierta o cierres guardados.
  // (Se sigue pudiendo abrir/cerrar desde el POS; la entrada aparece en cuanto hay movimiento.)
  const hasCashActivity = !!(cash?.open) || (cash?.history?.length || 0) > 0 || view === 'caja'
  const allowed = (currentUser?.role === 'admin' ? adminAllowed : vendorAllowed)
    .filter((v) => v !== 'caja' || hasCashActivity)

  useBackGuard(sidebarOpen, () => setSidebarOpen(false))

  useEffect(() => {
    const saved = (() => {
      try { return localStorage.getItem('cajita_theme') } catch { return null }
    })()
    const theme = settings?.theme || saved || 'light'
    document.documentElement.setAttribute('data-theme', theme)
    try { localStorage.setItem('cajita_theme', theme) } catch { /* ignore */ }
    const meta = document.querySelector('meta[name="theme-color"]')
    if (meta) {
      meta.setAttribute('content', !currentUser || theme === 'dark' ? '#0f172a' : '#ffffff')
    }
  }, [currentUser, settings?.theme])

  // La vista no permitida se resuelve en el render (ver `current` abajo), sin effect
  const handleViewChange = (newView) => {
    setView(newView)
    setSidebarOpen(false)
  }

  if (isNotFound) {
    return (
      <>
        <NotFoundView onGoHome={goHome} />
        <CookieBanner onOpenLegal={openLegal} />
        <Toast toast={toast} onClose={dismissToast} />
      </>
    )
  }

  if (legalTab) {
    return (
      <>
        <LegalView initialTab={legalTab} onBack={closeLegal} />
        <CookieBanner onOpenLegal={openLegal} />
        <Toast toast={toast} onClose={dismissToast} />
      </>
    )
  }

  if (!ready) return <LoadingScreen />

  // 1) Datos de una versión MÁS nueva → se bloquea la app con la alerta.
  // No se monta NADA más: así nada puede guardar o sobrescribir esos datos.
  if (safety.status === 'new-schema') {
    return (
      <>
        <UpdateAlert />
        <Toast toast={toast} onClose={dismissToast} />
      </>
    )
  }

  // 2) Sin configuración inicial → bienvenida (elegir crear negocio o iniciar sesión)
  if (needsSetup) {
    if (view === 'registro') {
      return (
        <>
          <RegisterView onOpenLegal={openLegal} />
          <CookieBanner onOpenLegal={openLegal} />
          <Toast toast={toast} onClose={dismissToast} />
        </>
      )
    }
    if (view === 'login') {
      return (
        <>
          <LoginView onOpenLegal={openLegal} />
          <CookieBanner onOpenLegal={openLegal} />
          <Toast toast={toast} onClose={dismissToast} />
          <UpdateAlert />
        </>
      )
    }
    return (
      <>
        <WelcomeView
          onCreateNew={() => setView('registro')}
          onSignIn={() => setView('login')}
          onOpenLegal={openLegal}
        />
        <CookieBanner onOpenLegal={openLegal} />
        <Toast toast={toast} onClose={dismissToast} />
      </>
    )
  }

  // 3) Sin sesión → login
  if (!currentUser && view !== 'registro') {
    return (
      <>
        <LoginView onOpenLegal={openLegal} />
        <CookieBanner onOpenLegal={openLegal} />
        <Toast toast={toast} onClose={dismissToast} />
        <UpdateAlert />
      </>
    );
  }
  if (!currentUser && view === 'registro') {
    return (
      <>
        <RegisterView onOpenLegal={openLegal} />
        <CookieBanner onOpenLegal={openLegal} />
        <Toast toast={toast} onClose={dismissToast} />
        <UpdateAlert />
      </>
    );
  }


  const current = allowed.includes(view) ? view : 'pos'

  return (
    <div className="app has-bottom-nav">
      {sidebarOpen && (
        <div className="sidebar-overlay" onClick={() => setSidebarOpen(false)} />
      )}

      <Sidebar
        view={current}
        setView={handleViewChange}
        user={currentUser}
        onLogout={logout}
        allowed={allowed}
        isOpen={sidebarOpen}
        onClose={() => setSidebarOpen(false)}
      />

      <div className="main-wrapper">
        <MobileTopbar
          onMenu={() => setSidebarOpen(true)}
          title={VIEW_TITLES[current]}
          isOnline={isOnline}
        />
        <main className="main" key={current}>
          {!isOnline && (
            <div className="offline-banner">
              ⚠️ Sin conexión — todo sigue funcionando, los datos están en este navegador
            </div>
          )}
          <SectionTabs current={current} allowed={allowed} onSelect={handleViewChange} />
          <Suspense fallback={<ViewLoader />}>
            <ErrorBoundary key={current}>
              {current === 'pos' && <POSView user={currentUser} />}
              {current === 'caja' && <CashView />}
              {current === 'inventario' && <InventoryView />}
              {current === 'historial' && (
                <SalesView
                  owner={currentUser.role === 'vendedor' ? currentUser.name : null}
                  canVoid={currentUser.role === 'admin'}
                />
              )}
              {current === 'reportes' && <ReportsView />}
              {current === 'dashboard' && <DashboardView />}
              {current === 'deudas' && <DebtView />}
              {current === 'nomina' && <PayrollView />}
              {current === 'usuarios' && <UsersView />}
              {current === 'configuracion' && <SettingsView onOpenLegal={openLegal} />}
            </ErrorBoundary>
          </Suspense>
        </main>
      </div>

      <BottomNav
        view={current}
        setView={handleViewChange}
        allowed={allowed}
        onMore={() => setSidebarOpen(true)}
        user={currentUser}
      />

      <Toast toast={toast} onClose={dismissToast} />
      <CookieBanner onOpenLegal={openLegal} />

      {/* Aviso de actualización: los datos siguen intactos tras un despliegue */}
      <UpdateAlert />
    </div>
  )
}

export default function App() {
  return (
    <StoreProvider>
      <Shell />
    </StoreProvider>
  )
}
