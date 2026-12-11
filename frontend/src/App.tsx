import { useState, useEffect, lazy, Suspense } from 'react';
import { BrowserRouter, Routes, Route, Navigate, useLocation, useNavigate } from 'react-router-dom';
import Box from '@mui/material/Box';
import CircularProgress from '@mui/material/CircularProgress';
import PrivacyPage from './components/PrivacyPage';

import LoginScreen from './components/LoginScreen';
import MainLayout from './layouts/MainLayout';

import { apiService } from './services/api';
import { ThemeSettingsProvider } from './theme/ThemeSettingsContext';
import { SetupWizardModal } from './theme/SetupWizardModal';

// Admin pages and the mobile home screen are split into separate chunks
// to keep the entry bundle small.
const HomeScreen = lazy(() => import('./components/HomeScreen'));
const AdminDashboard = lazy(() => import('./pages/admin/Dashboard'));
const AdminAnalytics = lazy(() => import('./pages/admin/Analytics'));
const AdminWarehouse = lazy(() => import('./pages/admin/Warehouse'));
const AdminUsersManagement = lazy(() => import('./pages/admin/UsersManagement'));

interface TelegramWebAppUser {
  id: number;
  username?: string;
  first_name: string;
  last_name?: string;
  photo_url?: string;
}

interface TelegramWebApp {
  initData: string;
  initDataUnsafe?: { user?: TelegramWebAppUser };
  ready(): void;
  expand(): void;
}

declare global {
  interface Window {
    Telegram?: { WebApp?: TelegramWebApp };
  }
}

const RequireAuth = ({ children, requireAdmin = false }: { children: React.ReactNode, requireAdmin?: boolean }) => {
  const [loading, setLoading] = useState(true);
  const [isAuth, setIsAuth] = useState(false);
  const [isAdmin, setIsAdmin] = useState(false);
  const location = useLocation();

  useEffect(() => {
    const checkAuth = async () => {
      try {
        const me = await apiService.getUserMe();
        if (me && me.id) {
          setIsAuth(true);
          setIsAdmin(Boolean(
            me.role === 'MAIN_ADMIN' ||
            (location.pathname === '/warehouse' && me.can_manage_warehouse) ||
            (location.pathname === '/users' && (me.is_staff || me.is_superuser))
          ));
        }
      } catch (err) {
        // 401 — no valid session cookie; the user stays unauthenticated.
        console.error(err);
      } finally {
        setLoading(false);
      }
    };
    checkAuth();
  }, [location.pathname]);

  if (loading) {
    return (
      <Box sx={{ display: 'flex', justifyContent: 'center', alignItems: 'center', height: '100vh' }}>
        <CircularProgress />
      </Box>
    );
  }

  if (!isAuth) {
    return <Navigate to={{ pathname: "/login", hash: location.hash }} state={{ from: location.pathname }} replace />;
  }

  if (requireAdmin && !isAdmin) {
    return <Navigate to="/" replace />;
  }

  return children;
};

const IndexPage = () => {
  const [loading, setLoading] = useState(true);
  const [isAdmin, setIsAdmin] = useState(false);

  useEffect(() => {
    const fetchRole = async () => {
      try {
        const me = await apiService.getUserMe();
        if (me && me.id) {
          setIsAdmin(Boolean(
            me.role === 'MAIN_ADMIN' || me.is_staff || me.is_superuser ||
            me.can_approve_events || me.can_manage_warehouse || me.can_view_all_events
          ));
        }
      } catch (err) {
        console.error(err);
      } finally {
        setLoading(false);
      }
    };
    fetchRole();
  }, []);

  if (loading) {
    return (
      <Box sx={{ display: 'flex', justifyContent: 'center', alignItems: 'center', height: '100%' }}>
        <CircularProgress />
      </Box>
    );
  }

  return isAdmin ? <AdminDashboard /> : <HomeScreen />;
};

function LoginRoute() {
  const navigate = useNavigate();
  return <LoginScreen onLoginSuccess={() => navigate('/', { replace: true })} />;
}

function AppContent() {
  // Keep the information page public, including on first visit before setup.
  if (window.location.pathname === '/privacy') return <PrivacyPage />;

  return (
    <BrowserRouter>
      <SetupWizardModal />
      <Suspense
        fallback={
          <Box sx={{ display: 'flex', justifyContent: 'center', alignItems: 'center', height: '100vh' }}>
            <CircularProgress />
          </Box>
        }
      >
        <Routes>
        <Route path="/login" element={<LoginRoute />} />
        
        <Route path="/" element={<RequireAuth><MainLayout /></RequireAuth>}>
          {/* Dynamic dashboard for all */}
          <Route index element={<IndexPage />} />
          
          {/* Admin routes */}
          <Route path="analytics" element={<RequireAuth requireAdmin><AdminAnalytics /></RequireAuth>} />
          <Route path="warehouse" element={<RequireAuth requireAdmin><AdminWarehouse /></RequireAuth>} />
          <Route path="users" element={<RequireAuth requireAdmin><AdminUsersManagement /></RequireAuth>} />
        </Route>
        
        <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </Suspense>
    </BrowserRouter>
  );
}

function App() {
  return (
    <ThemeSettingsProvider>
      <AppContent />
    </ThemeSettingsProvider>
  );
}

export default App;
